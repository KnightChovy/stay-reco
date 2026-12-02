import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  BlogListQuery,
  BlogPost,
  BlogPostSummary,
} from '@stayreco/shared';
import { ErrorCode } from '../../common/errors/error-code';
import { Paginated } from '../../common/http/api-response';
import { toNumber } from '../../common/http/decimal';
import { isUuid } from '../../common/hotel-access/hotel-access.service';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { basePriceWhere } from '../rooms/room.mapper';
import { bookableHotel, sellableRoomType } from '../stays/bookable';

const notFound = () =>
  new NotFoundException({
    code: ErrorCode.CONTENT_NOT_FOUND,
    message: 'Article not found',
  });

/** What the blog shows: BLOG pieces put on it, of hotels on sale. Anything else does not exist for a reader. */
const onBlog = {
  contentType: 'BLOG',
  status: 'PUBLISHED',
  blogPublishedAt: { not: null },
  hotel: bookableHotel,
} satisfies Prisma.MarketingContentWhereInput;

const summarySelect = {
  marketingContentId: true,
  slug: true,
  title: true,
  body: true,
  mediaUrl: true,
  blogPublishedAt: true,
  hotel: {
    select: {
      hotelId: true,
      name: true,
      city: true,
      starRating: true,
      hotelImages: {
        where: { isCover: true },
        take: 1,
        select: { imageUrl: true },
      },
    },
  },
} satisfies Prisma.MarketingContentSelect;

type SummaryRow = Prisma.MarketingContentGetPayload<{
  select: typeof summarySelect;
}>;

/** The text as a reader sees it: no markdown marks, links kept as their words, one space between words. */
export function plainText(body: string): string {
  return body
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#*_>`~|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** At most `max` characters, cut at a word, with "…" when cut. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const at = text.lastIndexOf(' ', max);
  return `${text.slice(0, at > max / 2 ? at : max).trimEnd()}…`;
}

const toSummary = (row: SummaryRow): BlogPostSummary => {
  const text = plainText(row.body);
  const words = text ? text.split(' ').length : 0;
  return {
    id: row.marketingContentId,
    slug: row.slug ?? row.marketingContentId,
    title: row.title?.trim() || cut(text.split(/(?<=[.!?])\s/)[0] ?? text, 120),
    excerpt: cut(text, 200),
    coverImageUrl: row.mediaUrl,
    publishedAt: row.blogPublishedAt!.toISOString(),
    readingMinutes: Math.max(1, Math.ceil(words / 200)),
    hotel: {
      id: row.hotel.hotelId,
      name: row.hotel.name,
      city: row.hotel.city,
      starRating: row.hotel.starRating,
      coverImageUrl: row.hotel.hotelImages[0]?.imageUrl ?? null,
    },
  };
};

/**
 * The StayReco blog, read by anyone: articles hotels wrote with the marketing tools, the owner approved and staff put
 * on the blog (`POST /marketing-content/:id/publish-blog`). Read-only, and nothing of the hotel's own workflow leaves.
 */
@Injectable()
export class BlogService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: BlogListQuery) {
    const search = query.search;
    const where: Prisma.MarketingContentWhereInput = {
      ...onBlog,
      ...(query.hotelId && { hotelId: query.hotelId }),
      ...(search && {
        OR: [
          { title: { contains: search, mode: 'insensitive' } },
          { body: { contains: search, mode: 'insensitive' } },
          { hotel: { name: { contains: search, mode: 'insensitive' } } },
        ],
      }),
    };
    const inCity: Prisma.MarketingContentWhereInput = query.city
      ? {
          AND: [
            where,
            {
              hotel: { city: { equals: query.city, mode: 'insensitive' } },
            },
          ],
        }
      : where;
    const [rows, total, byCity] = await Promise.all([
      this.prisma.marketingContent.findMany({
        where: inCity,
        select: summarySelect,
        orderBy: [{ blogPublishedAt: 'desc' }, { marketingContentId: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.marketingContent.count({ where: inCity }),
      // The cities with articles, for the tabs: counted without the city filter, so every tab stays.
      this.prisma.marketingContent.findMany({
        where,
        select: { hotel: { select: { city: true } } },
      }),
    ]);
    const counts = new Map<string, number>();
    for (const r of byCity) {
      counts.set(r.hotel.city, (counts.get(r.hotel.city) ?? 0) + 1);
    }
    const page = Paginated.of(rows.map(toSummary), { ...query, total });
    return new Paginated(
      page.items,
      Object.assign(page.meta, {
        cities: [...counts]
          .map(([city, count]) => ({ city, count }))
          .sort((a, b) => b.count - a.count || a.city.localeCompare(b.city)),
      }),
    );
  }

  /** One article by its slug or its id; anything not on the blog is not found, without saying whether it exists. */
  async findOne(slugOrId: string): Promise<BlogPost> {
    const row = await this.prisma.marketingContent.findFirst({
      where: {
        ...onBlog,
        OR: [
          { slug: slugOrId },
          ...(isUuid(slugOrId) ? [{ marketingContentId: slugOrId }] : []),
        ],
      },
      select: {
        ...summarySelect,
        hotelId: true,
        hotelStaff: {
          select: { userAccount: { select: { fullName: true } } },
        },
      },
    });
    if (!row) throw notFound();

    const [rating, prices, related] = await Promise.all([
      this.prisma.review.aggregate({
        where: { hotelId: row.hotelId, isVisible: true },
        _avg: { overallRating: true },
        _count: { _all: true },
      }),
      this.prisma.price.findMany({
        where: {
          ...basePriceWhere,
          roomType: { ...sellableRoomType, hotelId: row.hotelId },
        },
        select: { pricePerNight: true },
      }),
      this.prisma.marketingContent.findMany({
        where: {
          ...onBlog,
          marketingContentId: { not: row.marketingContentId },
          hotel: {
            ...bookableHotel,
            city: { equals: row.hotel.city, mode: 'insensitive' },
          },
        },
        select: summarySelect,
        orderBy: [{ blogPublishedAt: 'desc' }, { marketingContentId: 'asc' }],
        take: 3,
      }),
    ]);
    const avg = toNumber(rating._avg.overallRating ?? null);
    const amounts = prices.flatMap((p) => {
      const value = toNumber(p.pricePerNight);
      return value === null ? [] : [value];
    });
    const summary = toSummary(row);
    return {
      ...summary,
      body: row.body,
      authorName: row.hotelStaff?.userAccount.fullName ?? null,
      hotel: {
        ...summary.hotel,
        rating: avg === null ? null : Math.round(avg * 10) / 10,
        reviewCount: rating._count._all,
        fromPricePerNight: amounts.length ? Math.min(...amounts) : null,
      },
      related: related.map(toSummary),
    };
  }
}
