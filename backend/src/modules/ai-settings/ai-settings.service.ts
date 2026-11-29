import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  AiSafetyLevel,
  AiSettings,
  UpdateAiSettingsInput,
} from '@stayreco/shared';
import { FieldCipher } from '../../common/crypto/field-cipher';
import type { RequestMeta } from '../../common/decorators/request-meta.decorator';
import { todayInVietnam } from '../../common/http/calendar-date';
import type { Env } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditAction, AuditService } from '../audit/audit.service';
import { MODEL_PRICES, startOfMonth } from '../marketing/model-pricing';

/** The settings as stored (one JSON row, `ai_config` key `platform.ai`). */
export interface AiPlatformSettings {
  assistantEnabled: boolean;
  marketingEnabled: boolean;
  handoffEnabled: boolean;
  groundedAnswers: boolean;
  models: { assistant: string; marketing: string; image: string };
  limits: {
    assistantMessagesPerDay: number | null;
    assistantMonthlyUsd: number | null;
    marketingMonthlyUsd: number;
  };
  safety: { level: AiSafetyLevel; blockedTerms: string[] };
}

const SETTINGS_KEY = 'platform.ai';
const API_KEY_KEY = 'platform.apiKey';
/** Read again after this long, so a change on another instance reaches this one. */
const CACHE_MS = 15_000;

/** The image model's name has "image" in it; the rest are text models. */
const isImageModel = (name: string) => name.includes('image');
/** Embedding models price the knowledge index; they cannot answer, so they are not offered for a function. */
const isEmbeddingModel = (name: string) => name.includes('embedding');

/**
 * System AI settings (UC81, SRS 3.16.8): the model of each AI function, the Gemini key, the limits and the safety
 * filters, set by the admin and read by every AI call. Until the admin saves anything, the environment decides
 * (GEMINI_*, AI_*_BUDGET_USD), so a fresh install behaves as before.
 *
 * The key the admin types is stored encrypted (the same AES-GCM cipher as bank accounts and page tokens) and never
 * sent back: the screen only learns that one is set and its last four characters.
 */
@Injectable()
export class AiSettingsService {
  private readonly logger = new Logger(AiSettingsService.name);
  private readonly cipher: FieldCipher;
  private cache: {
    at: number;
    settings: AiPlatformSettings;
    apiKey: string | null;
    keySource: 'ADMIN' | 'ENVIRONMENT' | null;
    keyUpdatedAt: Date | null;
    updatedAt: Date | null;
  } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
    private readonly audit: AuditService,
  ) {
    this.cipher = new FieldCipher(
      config.get('BENEFICIARY_ENCRYPTION_KEY', { infer: true }),
    );
  }

  /** What the environment gives before the admin saves anything. */
  defaults(): AiPlatformSettings {
    return {
      assistantEnabled: true,
      marketingEnabled: true,
      handoffEnabled: true,
      groundedAnswers: true,
      models: {
        assistant: this.config.get('GEMINI_MODEL', { infer: true }),
        marketing: this.config.get('GEMINI_MODEL', { infer: true }),
        image: this.config.get('GEMINI_IMAGE_MODEL', { infer: true }),
      },
      limits: {
        assistantMessagesPerDay: null,
        assistantMonthlyUsd:
          this.config.get('AI_ASSISTANT_MONTHLY_BUDGET_USD', { infer: true }) ??
          null,
        marketingMonthlyUsd: this.config.get('AI_MONTHLY_BUDGET_USD', {
          infer: true,
        }),
      },
      safety: { level: 'BALANCED', blockedTerms: [] },
    };
  }

  /** The settings in force. Cheap: read from the database at most every 15 seconds. */
  async settings(): Promise<AiPlatformSettings> {
    return (await this.load()).settings;
  }

  /** The Gemini key in force: the admin's, else GEMINI_API_KEY; null when neither is set (the AI is off). */
  async apiKey(): Promise<string | null> {
    return (await this.load()).apiKey;
  }

  /** Forgets the cache, so the next call reads what was just saved. */
  invalidate() {
    this.cache = null;
  }

  private async load() {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache;
    const rows = await this.prisma.aiConfig.findMany({
      where: {
        hotelPartnerId: null,
        configKey: { in: [SETTINGS_KEY, API_KEY_KEY] },
        isActive: true,
      },
    });
    const stored = rows.find((r) => r.configKey === SETTINGS_KEY);
    const keyRow = rows.find((r) => r.configKey === API_KEY_KEY);
    const base = this.defaults();
    let settings = base;
    if (stored) {
      try {
        settings = merge(base, JSON.parse(stored.configValue));
      } catch {
        this.logger.error(
          'ai_config platform.ai is not valid JSON; using defaults',
        );
      }
    }
    let apiKey: string | null = null;
    let keySource: 'ADMIN' | 'ENVIRONMENT' | null = null;
    if (keyRow) {
      try {
        apiKey = this.cipher.decrypt(keyRow.configValue);
        keySource = 'ADMIN';
      } catch {
        this.logger.error(
          'The stored Gemini key cannot be decrypted; falling back to GEMINI_API_KEY',
        );
      }
    }
    if (!apiKey) {
      apiKey = this.config.get('GEMINI_API_KEY', { infer: true }) || null;
      keySource = apiKey ? 'ENVIRONMENT' : null;
    }
    this.cache = {
      at: Date.now(),
      settings,
      apiKey,
      keySource,
      keyUpdatedAt: keySource === 'ADMIN' ? (keyRow?.updatedAt ?? null) : null,
      updatedAt: stored?.updatedAt ?? null,
    };
    return this.cache;
  }

  /** `GET /admin/ai-settings`: the settings, the key (masked), this month's use and the knowledge index. */
  async view(now = new Date()): Promise<AiSettings> {
    const loaded = await this.load();
    const month = startOfMonth(now);
    const today = new Date(`${todayInVietnam(now)}T00:00:00+07:00`);
    const [usage, latency, messagesToday, disliked, liked, knowledge] =
      await Promise.all([
        this.prisma.aiUsage.aggregate({
          where: { createdAt: { gte: month } },
          _sum: { costUsd: true, inputTokens: true, outputTokens: true },
          _count: true,
        }),
        this.prisma.aiUsage.aggregate({
          where: { createdAt: { gte: month }, latencyMs: { not: null } },
          _avg: { latencyMs: true },
        }),
        this.prisma.message.count({
          where: { role: 'USER', createdAt: { gte: today } },
        }),
        this.prisma.message.count({
          where: {
            role: 'ASSISTANT',
            createdAt: { gte: month },
            metadata: { path: ['feedback'], equals: 'DOWN' },
          },
        }),
        this.prisma.message.count({
          where: {
            role: 'ASSISTANT',
            createdAt: { gte: month },
            metadata: { path: ['feedback'], equals: 'UP' },
          },
        }),
        this.knowledgeStats(),
      ]);
    const key = loaded.apiKey;
    return {
      ...loaded.settings,
      modelOptions: {
        text: Object.keys(MODEL_PRICES).filter(
          (m) => !isImageModel(m) && !isEmbeddingModel(m),
        ),
        image: Object.keys(MODEL_PRICES).filter(isImageModel),
      },
      apiKey: {
        configured: key !== null,
        source: loaded.keySource,
        masked: key ? `••••••••${key.slice(-4)}` : null,
        updatedAt: loaded.keyUpdatedAt?.toISOString() ?? null,
      },
      usage: {
        monthCostUsd: usage._sum.costUsd?.toNumber() ?? 0,
        monthCalls: usage._count,
        monthInputTokens: usage._sum.inputTokens ?? 0,
        monthOutputTokens: usage._sum.outputTokens ?? 0,
        avgLatencyMs:
          latency._avg.latencyMs === null
            ? null
            : Math.round(latency._avg.latencyMs),
        assistantMessagesToday: messagesToday,
        assistantAnswersRated: liked + disliked,
        assistantAnswersLiked: liked,
      },
      knowledge,
      updatedAt: loaded.updatedAt?.toISOString() ?? null,
    };
  }

  private async knowledgeStats() {
    const [articles, published, [index]] = await Promise.all([
      this.prisma.knowledgeArticle.count(),
      this.prisma.knowledgeArticle.count({ where: { isPublished: true } }),
      this.prisma.$queryRaw<
        { chunks: number; embedded: number; last: Date | null }[]
      >`SELECT count(*)::int AS chunks, count(embedding)::int AS embedded, max(created_at) AS last FROM content_embedding`,
    ]);
    return {
      articles,
      published,
      chunks: index.chunks,
      embedded: index.embedded,
      lastIndexedAt: index.last?.toISOString() ?? null,
    };
  }

  /** `PATCH /admin/ai-settings`: merges the change, audited with what was before and after. */
  async update(
    adminId: string,
    input: UpdateAiSettingsInput,
    meta: RequestMeta = {},
  ): Promise<AiSettings> {
    const before = await this.settings();
    const after = merge(before, input);
    after.safety.blockedTerms = [
      ...new Set(after.safety.blockedTerms.map((t) => t.toLowerCase())),
    ];
    await this.write(
      adminId,
      SETTINGS_KEY,
      JSON.stringify(after),
      'System AI settings (UC81)',
    );
    await this.audit.log(AuditAction.AI_SETTINGS_UPDATED, adminId, meta, {
      before,
      after,
    } as never);
    return this.view();
  }

  /** `PUT /admin/ai-settings/api-key`: replaces the key; only "set" and its last 4 characters are audited. */
  async setApiKey(adminId: string, apiKey: string, meta: RequestMeta = {}) {
    await this.write(
      adminId,
      API_KEY_KEY,
      this.cipher.encrypt(apiKey),
      'Gemini API key (encrypted)',
    );
    await this.audit.log(AuditAction.AI_API_KEY_CHANGED, adminId, meta, {
      action: 'SET',
      last4: apiKey.slice(-4),
    });
    return this.view();
  }

  /** `DELETE /admin/ai-settings/api-key`: back to GEMINI_API_KEY of the server. */
  async clearApiKey(adminId: string, meta: RequestMeta = {}) {
    await this.prisma.aiConfig.deleteMany({
      where: { hotelPartnerId: null, configKey: API_KEY_KEY },
    });
    this.invalidate();
    await this.audit.log(AuditAction.AI_API_KEY_CHANGED, adminId, meta, {
      action: 'CLEARED',
    });
    return this.view();
  }

  private async write(
    adminId: string,
    key: string,
    value: string,
    description: string,
  ) {
    const existing = await this.prisma.aiConfig.findFirst({
      where: { hotelPartnerId: null, configKey: key },
      select: { aiConfigId: true },
    });
    if (existing) {
      await this.prisma.aiConfig.update({
        where: { aiConfigId: existing.aiConfigId },
        data: { configValue: value, adminId, isActive: true },
      });
    } else {
      await this.prisma.aiConfig.create({
        data: { configKey: key, configValue: value, adminId, description },
      });
    }
    this.invalidate();
  }

  /** The first banned word in `text`, ignoring case and Vietnamese accents; null when none. */
  async blockedTerm(text: string): Promise<string | null> {
    const { blockedTerms } = (await this.settings()).safety;
    if (!blockedTerms.length) return null;
    const plain = fold(text);
    return blockedTerms.find((t) => plain.includes(fold(t))) ?? null;
  }
}

/** Lower case without accents, so "Cờ bạc" matches "co bac". */
function fold(text: string) {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

/** `change` laid over `base`, one level of nesting deep; undefined keeps the base value, null sets null. */
function merge(
  base: AiPlatformSettings,
  change: Partial<Record<keyof AiPlatformSettings, unknown>>,
): AiPlatformSettings {
  const pick = <T>(value: unknown, fallback: T): T =>
    value === undefined ? fallback : (value as T);
  const nested = <T extends object>(value: unknown, fallback: T): T =>
    value && typeof value === 'object'
      ? (Object.fromEntries(
          Object.entries(fallback).map(([k, v]) => [
            k,
            pick((value as Record<string, unknown>)[k], v),
          ]),
        ) as T)
      : fallback;
  return {
    assistantEnabled: pick(change.assistantEnabled, base.assistantEnabled),
    marketingEnabled: pick(change.marketingEnabled, base.marketingEnabled),
    handoffEnabled: pick(change.handoffEnabled, base.handoffEnabled),
    groundedAnswers: pick(change.groundedAnswers, base.groundedAnswers),
    models: nested(change.models, base.models),
    limits: nested(change.limits, base.limits),
    safety: nested(change.safety, base.safety),
  };
}
