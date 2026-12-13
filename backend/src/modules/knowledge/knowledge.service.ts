import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type {
  CreateKnowledgeArticleInput,
  KnowledgeArticle,
  KnowledgeCategory,
  KnowledgeHit,
  ReindexResult,
  UpdateKnowledgeArticleInput,
} from '@stayreco/shared';
import type { RequestMeta } from '../../common/decorators/request-meta.decorator';
import { ErrorCode } from '../../common/errors/error-code';
import { isUuid } from '../../common/hotel-access/hotel-access.service';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditAction, AuditService } from '../audit/audit.service';
import { AiService } from '../marketing/ai.service';

export type SourceType = 'ARTICLE' | 'HOTEL' | 'ROOM_TYPE';

/** A chunk is about a paragraph or two: long enough to answer from, short enough to match one question. */
const CHUNK_CHARS = 800;
/** Texts sent to the embedding model per call. */
const EMBED_BATCH = 50;
/** Sources the periodic sweep indexes per run, so a new database fills in over a few minutes, not one long call. */
const SWEEP_SOURCES = 40;

const articleNotFound = () =>
  new NotFoundException({
    code: ErrorCode.KNOWLEDGE_ARTICLE_NOT_FOUND,
    message: 'Knowledge article not found',
  });

/** A source ready to index: its title, its text, when it last changed and whether it should be found at all. */
interface SourceDocument {
  title: string;
  text: string;
  updatedAt: Date;
  hotelId: string | null;
  live: boolean;
}

/** Lower case without Vietnamese accents, the form both the keyword search and its SQL compare. */
export function fold(text: string) {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

/** Words that say nothing about the topic, left out of a keyword search. */
const STOP_WORDS = new Set(
  'toi ban minh la va cua co khong cho voi thi duoc nhu the nao gi nhe a o oi em anh chi neu khi bao nhieu sao vay roi nay do mot cac nhung hay ve tu den tai trong'.split(
    ' ',
  ),
);

/**
 * Splits a text into chunks of whole paragraphs (a paragraph longer than a chunk is cut at sentence ends), so a
 * passage found is something a person would quote.
 */
export function chunkText(text: string, size = CHUNK_CHARS): string[] {
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .flatMap((p) => {
      if (p.length <= size) return [p];
      const pieces: string[] = [];
      let current = '';
      for (const sentence of p.split(/(?<=[.!?])\s+/)) {
        if (current && current.length + sentence.length + 1 > size) {
          pieces.push(current);
          current = '';
        }
        current = current ? `${current} ${sentence}` : sentence;
      }
      if (current) pieces.push(current);
      return pieces;
    });
  const chunks: string[] = [];
  let current = '';
  for (const p of paragraphs) {
    if (current && current.length + p.length + 2 > size) {
      chunks.push(current);
      current = '';
    }
    current = current ? `${current}\n\n${p}` : p;
  }
  if (current) chunks.push(current);
  return chunks;
}

const timeOf = (t: Date | null) => (t ? t.toISOString().slice(11, 16) : null);

/**
 * The embedding pipeline and the knowledge the assistant answers from (SRS 3.4.5).
 *
 * Three kinds of source are indexed: the platform's knowledge articles (policies, payment, StayMiles…), and each
 * active hotel and room type (description, amenities, times). A source is split into chunks, each stored in
 * `content_embedding` with its vector (Gemini, 768 numbers) and a link to the source. A changed source has its chunks
 * replaced; a removed, unpublished or no longer active one loses them (the foreign keys cascade on delete).
 *
 * Articles are indexed the moment they are saved. Hotels and room types change through many screens, so a sweep
 * (KnowledgeIndexJob, every minute) finds the ones whose `updated_at` is newer than their chunks and indexes them.
 *
 * Without a Gemini key the chunks are still written, without vectors, and the search falls back to words; the sweep
 * adds the vectors once a key is set.
 */
@Injectable()
export class KnowledgeService {
  private readonly logger = new Logger(KnowledgeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiService,
    private readonly audit: AuditService,
  ) {}

  // ── Indexing ──────────────────────────────────────────────

  private async documentOf(
    type: SourceType,
    id: string,
  ): Promise<SourceDocument | null> {
    if (type === 'ARTICLE') {
      const a = await this.prisma.knowledgeArticle.findUnique({
        where: { knowledgeArticleId: id },
        include: { knowledgeCategory: { select: { name: true } } },
      });
      if (!a) return null;
      return {
        title: a.title ?? a.knowledgeCategory.name,
        text: a.content,
        updatedAt: a.updatedAt,
        hotelId: a.hotelId,
        live: a.isPublished,
      };
    }
    if (type === 'HOTEL') {
      const h = await this.prisma.hotel.findUnique({
        where: { hotelId: id },
        include: {
          hotelAmenities: { select: { amenity: { select: { name: true } } } },
        },
      });
      if (!h) return null;
      const lines = [
        `${h.name}${h.starRating ? `, khách sạn ${h.starRating} sao` : ''} tại ${h.address}, ${h.city}.`,
        h.description,
        h.hotelAmenities.length
          ? `Tiện nghi: ${h.hotelAmenities.map((a) => a.amenity.name).join(', ')}.`
          : null,
        timeOf(h.checkInTime) &&
          `Giờ nhận phòng từ ${timeOf(h.checkInTime)}${timeOf(h.checkOutTime) ? `, trả phòng trước ${timeOf(h.checkOutTime)}` : ''}.`,
        h.phone ? `Điện thoại: ${h.phone}.` : null,
      ].filter(Boolean);
      return {
        title: h.name,
        text: lines.join('\n\n'),
        updatedAt: h.updatedAt,
        hotelId: h.hotelId,
        // Found by customers only while on sale (2026-12-13), as the search shows it.
        live: h.status === 'ACTIVE' && h.isPublished,
      };
    }
    const r = await this.prisma.roomType.findUnique({
      where: { roomTypeId: id },
      include: {
        hotel: { select: { name: true, status: true, isPublished: true } },
        roomTypeAmenities: { select: { amenity: { select: { name: true } } } },
        roomTypeBeds: {
          select: { quantity: true, bedType: { select: { name: true } } },
        },
      },
    });
    if (!r) return null;
    const lines = [
      `Phòng ${r.name} của ${r.hotel.name}: tối đa ${r.maxOccupancy} khách, diện tích ${r.baseAreaSqm.toNumber()} m².`,
      r.roomTypeBeds.length
        ? `Giường: ${r.roomTypeBeds.map((b) => `${b.quantity} ${b.bedType.name}`).join(', ')}.`
        : null,
      r.description,
      r.roomTypeAmenities.length
        ? `Tiện nghi trong phòng: ${r.roomTypeAmenities.map((a) => a.amenity.name).join(', ')}.`
        : null,
    ].filter(Boolean);
    return {
      title: `${r.name} - ${r.hotel.name}`,
      text: lines.join('\n\n'),
      updatedAt: r.updatedAt,
      hotelId: r.hotelId,
      live: r.hotel.status === 'ACTIVE' && r.hotel.isPublished,
    };
  }

  private sourceWhere(
    type: SourceType,
    id: string,
  ): Prisma.ContentEmbeddingWhereInput {
    return type === 'ARTICLE'
      ? { sourceType: 'ARTICLE', knowledgeArticleId: id }
      : type === 'HOTEL'
        ? { sourceType: 'HOTEL', hotelId: id }
        : { sourceType: 'ROOM_TYPE', roomTypeId: id };
  }

  /**
   * Writes the chunks of one source again (3.4.5): the old ones are replaced, a source that should not be found has
   * none. Vectors are added when the model is reachable; a failure there keeps the chunks, found by words until the
   * sweep tries again. Resolves to the chunks written and how many have a vector.
   */
  async indexSource(
    type: SourceType,
    id: string,
  ): Promise<{ chunks: number; embedded: number }> {
    const doc = await this.documentOf(type, id);
    if (!doc || !doc.live || !doc.text.trim()) {
      await this.prisma.contentEmbedding.deleteMany({
        where: this.sourceWhere(type, id),
      });
      return { chunks: 0, embedded: 0 };
    }
    const chunks = chunkText(doc.text);
    let vectors: (number[] | null)[] = chunks.map(() => null);
    if (await this.ai.canEmbed()) {
      try {
        vectors = await this.embedAll(
          chunks.map((c) => `${doc.title}\n\n${c}`),
        );
      } catch (err) {
        this.logger.warn(
          `Indexing ${type} ${id} without vectors: ${String(err)}`,
        );
      }
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.contentEmbedding.deleteMany({
        where: this.sourceWhere(type, id),
      });
      for (const [i, text] of chunks.entries()) {
        const vector = vectors[i];
        await tx.$executeRaw`
          INSERT INTO content_embedding
            (source_type, knowledge_article_id, hotel_id, room_type_id, source_updated_at, title, chunk_index, chunk_text, embedding)
          VALUES (
            ${type},
            ${type === 'ARTICLE' ? id : null}::uuid,
            ${type === 'ARTICLE' ? doc.hotelId : doc.hotelId}::uuid,
            ${type === 'ROOM_TYPE' ? id : null}::uuid,
            ${doc.updatedAt},
            ${doc.title.slice(0, 255)},
            ${i},
            ${text},
            ${vector ? `[${vector.join(',')}]` : null}::vector
          )`;
      }
    });
    return {
      chunks: chunks.length,
      embedded: vectors.filter(Boolean).length,
    };
  }

  private async embedAll(texts: string[]): Promise<number[][]> {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += EMBED_BATCH) {
      out.push(
        ...(await this.ai.embed(
          texts.slice(i, i + EMBED_BATCH),
          'RETRIEVAL_DOCUMENT',
        )),
      );
    }
    return out;
  }

  /**
   * The sources whose chunks are missing or older than the source, those that lost their vectors' chance (written
   * while the model was off), and the chunks of sources no longer to be found. At most `limit` sources indexed.
   */
  async sweep(limit = SWEEP_SOURCES): Promise<ReindexResult> {
    // Chunks of sources that should no longer be found.
    await this.prisma.$executeRaw`
      DELETE FROM content_embedding e USING knowledge_article a
      WHERE e.knowledge_article_id = a.knowledge_article_id AND NOT a.is_published`;
    await this.prisma.$executeRaw`
      DELETE FROM content_embedding e USING hotel h
      WHERE e.source_type IN ('HOTEL', 'ROOM_TYPE') AND e.hotel_id = h.hotel_id
        AND (h.status <> 'ACTIVE' OR NOT h.is_published)`;

    const embedding = await this.ai.canEmbed();
    const stale = await this.prisma.$queryRaw<
      { type: SourceType; id: string }[]
    >`
      SELECT 'ARTICLE' AS type, a.knowledge_article_id AS id FROM knowledge_article a
      WHERE a.is_published AND NOT EXISTS (
        SELECT 1 FROM content_embedding e WHERE e.knowledge_article_id = a.knowledge_article_id
          AND e.source_updated_at >= a.updated_at
          AND (${!embedding}::boolean OR e.embedding IS NOT NULL))
      UNION ALL
      SELECT 'HOTEL', h.hotel_id FROM hotel h
      WHERE h.status = 'ACTIVE' AND h.is_published AND NOT EXISTS (
        SELECT 1 FROM content_embedding e WHERE e.source_type = 'HOTEL' AND e.hotel_id = h.hotel_id
          AND e.source_updated_at >= h.updated_at
          AND (${!embedding}::boolean OR e.embedding IS NOT NULL))
      UNION ALL
      SELECT 'ROOM_TYPE', r.room_type_id FROM room_type r JOIN hotel h ON h.hotel_id = r.hotel_id
      WHERE h.status = 'ACTIVE' AND h.is_published AND NOT EXISTS (
        SELECT 1 FROM content_embedding e WHERE e.room_type_id = r.room_type_id
          AND e.source_updated_at >= r.updated_at
          AND (${!embedding}::boolean OR e.embedding IS NOT NULL))
      LIMIT ${limit}`;
    const result: ReindexResult = { sources: 0, chunks: 0, embedded: 0 };
    for (const s of stale) {
      const done = await this.indexSource(s.type, s.id);
      result.sources++;
      result.chunks += done.chunks;
      result.embedded += done.embedded;
    }
    if (result.sources) {
      this.logger.log(
        `Indexed ${result.sources} sources: ${result.chunks} chunks, ${result.embedded} with vectors`,
      );
    }
    return result;
  }

  /** `POST /admin/knowledge/reindex`: everything stale, until nothing is left. */
  async reindexAll(): Promise<ReindexResult> {
    const total: ReindexResult = { sources: 0, chunks: 0, embedded: 0 };
    for (;;) {
      const run = await this.sweep(100);
      total.sources += run.sources;
      total.chunks += run.chunks;
      total.embedded += run.embedded;
      if (run.sources < 100) return total;
    }
  }

  // ── Search ────────────────────────────────────────────────

  /**
   * The passages closest to `query` (the assistant's `search_knowledge`). Platform articles always; a hotel's own
   * description, room types and articles when `hotelId` is given. By meaning (cosine distance of the vectors) when
   * the model is reachable and chunks have vectors, else by the words they share.
   */
  async search(
    query: string,
    options: { hotelId?: string | null; limit?: number } = {},
  ): Promise<KnowledgeHit[]> {
    const limit = options.limit ?? 4;
    const hotelId =
      options.hotelId && isUuid(options.hotelId) ? options.hotelId : null;
    const scope = Prisma.sql`(
      (e.source_type = 'ARTICLE' AND e.hotel_id IS NULL)
      OR (${hotelId}::uuid IS NOT NULL AND e.hotel_id = ${hotelId}::uuid)
    )`;
    if (await this.ai.canEmbed()) {
      try {
        const [vector] = await this.ai.embed([query], 'RETRIEVAL_QUERY');
        const literal = `[${vector.join(',')}]`;
        const rows = await this.prisma.$queryRaw<HitRow[]>`
          SELECT e.source_type, e.knowledge_article_id, e.hotel_id, e.room_type_id, e.title, e.chunk_text,
                 1 - (e.embedding <=> ${literal}::vector) AS score
          FROM content_embedding e
          WHERE e.embedding IS NOT NULL AND ${scope}
          ORDER BY e.embedding <=> ${literal}::vector
          LIMIT ${limit}`;
        if (rows.length) return rows.map((r) => toHit(r, 'VECTOR'));
      } catch (err) {
        this.logger.warn(`Vector search failed, using words: ${String(err)}`);
      }
    }
    return this.searchWords(query, scope, limit);
  }

  private async searchWords(query: string, scope: Prisma.Sql, limit: number) {
    const words = [
      ...new Set(
        fold(query)
          .split(/[^a-z0-9]+/)
          .filter((w) => w.length >= 2 && !STOP_WORDS.has(w)),
      ),
    ].slice(0, 12);
    if (!words.length) return [];
    const matches = Prisma.join(
      words.map(
        (w) =>
          Prisma.sql`(CASE WHEN lower(unaccent(e.title || ' ' || e.chunk_text)) LIKE ${`%${w}%`} THEN 1 ELSE 0 END)`,
      ),
      ' + ',
    );
    const rows = await this.prisma.$queryRaw<HitRow[]>`
      SELECT * FROM (
        SELECT e.source_type, e.knowledge_article_id, e.hotel_id, e.room_type_id, e.title, e.chunk_text,
               (${matches})::float / ${words.length} AS score
        FROM content_embedding e
        WHERE ${scope}
      ) s
      WHERE s.score > 0
      ORDER BY s.score DESC
      LIMIT ${limit}`;
    return rows.map((r) => toHit(r, 'KEYWORD'));
  }

  // ── Articles (admin) ──────────────────────────────────────

  async categories(): Promise<KnowledgeCategory[]> {
    const rows = await this.prisma.knowledgeCategory.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { knowledgeArticles: true } } },
    });
    return rows.map((c) => ({
      id: c.knowledgeCategoryId,
      name: c.name,
      articles: c._count.knowledgeArticles,
    }));
  }

  async articles(): Promise<KnowledgeArticle[]> {
    const rows = await this.prisma.knowledgeArticle.findMany({
      where: { hotelId: null },
      orderBy: [{ knowledgeCategory: { sortOrder: 'asc' } }, { title: 'asc' }],
      include: { knowledgeCategory: { select: { name: true } } },
    });
    const stats = await this.prisma.$queryRaw<
      { id: string; chunks: number; embedded: number; at: Date | null }[]
    >`
      SELECT knowledge_article_id AS id, count(*)::int AS chunks, count(embedding)::int AS embedded,
             max(created_at) AS at
      FROM content_embedding WHERE knowledge_article_id IS NOT NULL GROUP BY knowledge_article_id`;
    const byId = new Map(stats.map((s) => [s.id, s]));
    return rows.map((a) => {
      const s = byId.get(a.knowledgeArticleId);
      return {
        id: a.knowledgeArticleId,
        categoryId: a.knowledgeCategoryId,
        categoryName: a.knowledgeCategory.name,
        title: a.title ?? '',
        content: a.content,
        isPublished: a.isPublished,
        chunks: s?.chunks ?? 0,
        embeddedChunks: s?.embedded ?? 0,
        indexedAt: s?.at?.toISOString() ?? null,
        updatedAt: a.updatedAt.toISOString(),
      };
    });
  }

  private async article(id: string): Promise<KnowledgeArticle> {
    const found = (await this.articles()).find((a) => a.id === id);
    if (!found) throw articleNotFound();
    return found;
  }

  private async assertCategory(categoryId: string) {
    const found = await this.prisma.knowledgeCategory.count({
      where: { knowledgeCategoryId: categoryId },
    });
    if (!found) {
      throw new NotFoundException({
        code: ErrorCode.KNOWLEDGE_ARTICLE_NOT_FOUND,
        message: 'Knowledge category not found',
      });
    }
  }

  /** Writes the article and indexes it at once (3.4.5: the index follows the content). */
  async createArticle(
    adminId: string,
    input: CreateKnowledgeArticleInput,
    meta: RequestMeta = {},
  ): Promise<KnowledgeArticle> {
    await this.assertCategory(input.categoryId);
    const row = await this.prisma.knowledgeArticle.create({
      data: {
        knowledgeCategoryId: input.categoryId,
        title: input.title,
        content: input.content,
        isPublished: input.isPublished,
      },
    });
    await this.indexSafely(row.knowledgeArticleId);
    await this.audit.log(AuditAction.KNOWLEDGE_ARTICLE_CHANGED, adminId, meta, {
      articleId: row.knowledgeArticleId,
      change: 'CREATED',
      title: input.title,
    });
    return this.article(row.knowledgeArticleId);
  }

  async updateArticle(
    adminId: string,
    id: string,
    input: UpdateKnowledgeArticleInput,
    meta: RequestMeta = {},
  ): Promise<KnowledgeArticle> {
    if (!isUuid(id)) throw articleNotFound();
    if (input.categoryId) await this.assertCategory(input.categoryId);
    const { count } = await this.prisma.knowledgeArticle.updateMany({
      where: { knowledgeArticleId: id, hotelId: null },
      data: {
        ...(input.categoryId && { knowledgeCategoryId: input.categoryId }),
        ...(input.title !== undefined && { title: input.title }),
        ...(input.content !== undefined && { content: input.content }),
        ...(input.isPublished !== undefined && {
          isPublished: input.isPublished,
        }),
      },
    });
    if (!count) throw articleNotFound();
    await this.indexSafely(id);
    await this.audit.log(AuditAction.KNOWLEDGE_ARTICLE_CHANGED, adminId, meta, {
      articleId: id,
      change: 'UPDATED',
      fields: Object.keys(input),
    });
    return this.article(id);
  }

  /** Removes the article; its chunks go with it (on delete cascade). */
  async deleteArticle(adminId: string, id: string, meta: RequestMeta = {}) {
    if (!isUuid(id)) throw articleNotFound();
    const { count } = await this.prisma.knowledgeArticle.deleteMany({
      where: { knowledgeArticleId: id, hotelId: null },
    });
    if (!count) throw articleNotFound();
    await this.audit.log(AuditAction.KNOWLEDGE_ARTICLE_CHANGED, adminId, meta, {
      articleId: id,
      change: 'DELETED',
    });
  }

  private async indexSafely(id: string) {
    try {
      await this.indexSource('ARTICLE', id);
    } catch (err) {
      this.logger.error(
        `Indexing article ${id} failed; the sweep retries`,
        err,
      );
    }
  }
}

interface HitRow {
  source_type: SourceType;
  knowledge_article_id: string | null;
  hotel_id: string | null;
  room_type_id: string | null;
  title: string | null;
  chunk_text: string;
  score: number;
}

function toHit(r: HitRow, method: 'VECTOR' | 'KEYWORD'): KnowledgeHit {
  return {
    sourceType: r.source_type,
    sourceId:
      r.source_type === 'ARTICLE'
        ? r.knowledge_article_id!
        : r.source_type === 'HOTEL'
          ? r.hotel_id!
          : r.room_type_id!,
    hotelId: r.hotel_id,
    title: r.title ?? '',
    text: r.chunk_text,
    score: Math.round(Number(r.score) * 1000) / 1000,
    method,
  };
}
