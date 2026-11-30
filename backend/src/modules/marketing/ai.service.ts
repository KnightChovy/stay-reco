import {
  type Content,
  FinishReason,
  type FunctionCall,
  type FunctionDeclaration,
  type GenerateContentResponse,
  type Part,
  GoogleGenAI,
  HarmBlockThreshold,
  HarmCategory,
  Modality,
  type SafetySetting,
} from '@google/genai';
import {
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { AiSafetyLevel } from '@stayreco/shared';
import type { ZodObject } from 'zod';
import { ErrorCode } from '../../common/errors/error-code';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  type AiPlatformSettings,
  AiSettingsService,
} from '../ai-settings/ai-settings.service';
import {
  costOf,
  type GeminiUsageMetadata,
  startOfMonth,
  tokensOf,
} from './model-pricing';
import { geminiResponseSchema } from './response-schema';

/**
 * Who the call is for and what it is for, so the spend can be attributed and capped. A call is billed either to a
 * hotel (marketing, capped per hotel) or to a customer (the assistant chat, capped per customer), never to both.
 */
export type CallContext = (
  | { hotelId: string; customerId?: undefined }
  | { customerId: string; hotelId?: undefined }
  /** The platform's own calls (embeddings, the admin's sandbox): recorded, never capped. */
  | { platform: true; hotelId?: undefined; customerId?: undefined }
) & {
  hotelStaffId?: string | null;
  /** Short label stored on the usage row, e.g. "brand-voice". */
  purpose: string;
};

/** One turn of a tool-using conversation: the model either answers in text or asks for tools to be run. */
export interface ChatRequest {
  system: string;
  contents: Content[];
  tools: FunctionDeclaration[];
}

/** One model turn of a chat: its text, the tools it asks for, and the turn to append to the conversation. */
export interface ChatTurn {
  text: string | undefined;
  functionCalls: FunctionCall[] | undefined;
  content: Content | undefined;
}

/** Longest answer we will pay for. A social post is a few hundred tokens; a blog article the top of this. */
const MAX_OUTPUT_TOKENS = 4000;

/** The embedding model and its size, which is the `vector(768)` column of `content_embedding`. */
export const EMBEDDING_MODEL = 'gemini-embedding-001';
export const EMBEDDING_DIMENSIONS = 768;

/** The admin's safety level (UC81) as Gemini's block threshold, applied to the four harm categories. */
const THRESHOLDS: Record<AiSafetyLevel, HarmBlockThreshold> = {
  STRICT: HarmBlockThreshold.BLOCK_LOW_AND_ABOVE,
  BALANCED: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE,
  RELAXED: HarmBlockThreshold.BLOCK_ONLY_HIGH,
};
const safetyFor = (level: AiSafetyLevel): SafetySetting[] =>
  [
    HarmCategory.HARM_CATEGORY_HARASSMENT,
    HarmCategory.HARM_CATEGORY_HATE_SPEECH,
    HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
    HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
  ].map((category) => ({ category, threshold: THRESHOLDS[level] }));

/**
 * The ways a call can end in the model declining, rather than answering.
 *
 * All of them are one error to the caller: a staff member who asked for a post about a discount does not need to
 * know which filter stopped it, only that this brief will not be written and the next one might be.
 */
const REFUSALS: readonly FinishReason[] = [
  FinishReason.SAFETY,
  FinishReason.PROHIBITED_CONTENT,
  FinishReason.BLOCKLIST,
  FinishReason.SPII,
  FinishReason.RECITATION,
  FinishReason.IMAGE_SAFETY,
];

const disabled = (message = 'The AI writer is not configured') =>
  new ServiceUnavailableException({ code: ErrorCode.AI_UNAVAILABLE, message });

const unusable = (message: string) =>
  new ServiceUnavailableException({ code: ErrorCode.AI_UNAVAILABLE, message });

/**
 * Turns a line break the model escaped twice back into a real one, in every string of a structured answer.
 *
 * Gemini sometimes writes `\\n` inside its JSON, which parses to the two characters `\` `n` rather than a line
 * break; saved as is, a post goes out on Facebook with a literal "\n" in it. Marketing copy never means a literal
 * backslash-n, so every one is read as the break it was meant to be. A tab becomes a space: posts are not tabulated.
 */
export const unescapeNewlines = (value: unknown): unknown => {
  if (typeof value === 'string') {
    return value.replace(/\\r\\n|\\n|\\r/g, '\n').replace(/\\t/g, ' ');
  }
  if (Array.isArray(value)) return value.map(unescapeNewlines);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, unescapeNewlines(v)]),
    );
  }
  return value;
};

/**
 * The one place the backend talks to the model (Gemini).
 *
 * Every call goes through `ask`, which checks the hotel's remaining budget first, then records what the call cost.
 * Both halves live here rather than in each caller, so a new feature cannot forget either: phase 5 asks for costs
 * capped and every call logged, and that only holds if there is a single door.
 *
 * The model is reached through one method and one provider interface on purpose. Swapping Gemini for another model
 * is this file; it was Claude until the team moved, and nothing outside this file changed.
 */
@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  /** One client per key: the admin may replace the key while the app runs (UC81). */
  private clients = new Map<string, GoogleGenAI>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: AiSettingsService,
  ) {}

  /** The client for the key in force and the settings, or 503 when no key is set or the function is switched off. */
  private async ready(
    use: 'assistant' | 'marketing' | 'platform',
  ): Promise<{ client: GoogleGenAI; settings: AiPlatformSettings }> {
    const [key, settings] = await Promise.all([
      this.settings.apiKey(),
      this.settings.settings(),
    ]);
    if (!key) throw disabled();
    if (use === 'assistant' && !settings.assistantEnabled) {
      throw disabled('The assistant is switched off by the admin');
    }
    if (use === 'marketing' && !settings.marketingEnabled) {
      throw disabled('The AI writer is switched off by the admin');
    }
    let client = this.clients.get(key);
    if (!client) {
      client = new GoogleGenAI({ apiKey: key });
      this.clients.clear();
      this.clients.set(key, client);
    }
    return { client, settings };
  }

  /** What the hotel has spent this calendar month, and what is left of its cap. */
  async budget(hotelId: string, now = new Date()) {
    const { limits } = await this.settings.settings();
    return this.spend({ hotelId }, limits.marketingMonthlyUsd, now);
  }

  /** What a customer's assistant chat has spent this calendar month, and what is left of its cap (none: no cap set). */
  async customerBudget(customerId: string, now = new Date()) {
    const { limits } = await this.settings.settings();
    return this.spend(
      { customerId },
      limits.assistantMonthlyUsd ?? Number.POSITIVE_INFINITY,
      now,
    );
  }

  private async spend(
    owner: { hotelId: string } | { customerId: string },
    limitUsd: number,
    now: Date,
  ) {
    const { _sum } = await this.prisma.aiUsage.aggregate({
      where: { ...owner, createdAt: { gte: startOfMonth(now) } },
      _sum: { costUsd: true },
    });
    const spent = _sum.costUsd ?? new Prisma.Decimal(0);
    const limit = new Prisma.Decimal(limitUsd);
    return {
      spentUsd: spent.toNumber(),
      limitUsd: limit.toNumber(),
      remainingUsd: Math.max(limit.minus(spent).toNumber(), 0),
    };
  }

  /**
   * Asks the model for a structured answer, and records what it cost.
   *
   * The budget is checked before the call and the usage written after it, so a hotel that is over its cap is
   * refused rather than billed. The check is not a transaction: two calls starting at once can both pass it, which
   * can overshoot by one call. That is deliberate - a cap measured in dollars a month does not need to be exact,
   * and locking the whole hotel for the length of a model call would cost more than the overshoot.
   *
   * The answer is parsed back through `schema` even though the model was given that schema to follow. Structured
   * output is a strong request, not a guarantee, and the shape the rest of the code relies on is cheap to check.
   */
  async ask<T extends ZodObject>(
    context: CallContext,
    schema: T,
    system: string,
    prompt: string,
  ): Promise<T['_zod']['output']> {
    const { client, settings } = await this.ready('marketing');
    await this.assertBudget(context);
    const model = settings.models.marketing;

    const started = Date.now();
    const response = await client.models.generateContent({
      model,
      contents: prompt,
      config: {
        // The brand voice is the stable half of the prompt, which is why it is the half sent as the instruction.
        systemInstruction: system,
        responseMimeType: 'application/json',
        responseJsonSchema: geminiResponseSchema(schema),
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        // Thinking is billed at the output rate and buys nothing here: the hard part of writing a caption in a
        // given voice is the voice, not the reasoning. Off, a draft costs a fraction of a cent.
        thinkingConfig: { thinkingBudget: 0 },
        safetySettings: safetyFor(settings.safety.level),
      },
    });

    // Recorded before anything is thrown: a call that was refused or came back unusable was still paid for.
    await this.record(context, model, response.usageMetadata, started);

    const finish = this.assertAnswered(response);
    if (finish === FinishReason.MAX_TOKENS) {
      throw unusable('The model ran out of room before finishing');
    }

    const text = response.text;
    if (!text) throw unusable('The model returned nothing');

    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw unusable('The model did not answer in JSON');
    }
    const parsed = schema.safeParse(unescapeNewlines(json));
    if (!parsed.success) {
      this.logger.warn(`Model answer off-schema: ${parsed.error.message}`);
      throw unusable('The model did not answer in the expected shape');
    }
    return parsed.data;
  }

  /**
   * Asks the image model for one picture, and records what it cost (A4).
   *
   * The same door as `ask`: the budget is checked first and the call recorded whatever comes back, so a picture is
   * capped with the words, in the same monthly dollars. An image costs far more than a caption, which is why the
   * price list carries the image model separately.
   */
  async image(context: CallContext, prompt: string): Promise<Buffer> {
    const { client, settings } = await this.ready('marketing');
    await this.assertBudget(context);
    const model = settings.models.image;

    const started = Date.now();
    const response = await client.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseModalities: [Modality.IMAGE],
        // Square crops cleanly to every feed, Instagram's included.
        imageConfig: { aspectRatio: '1:1' },
      },
    });
    await this.record(context, model, response.usageMetadata, started);
    this.assertAnswered(response);

    const data = response.candidates?.[0]?.content?.parts?.find(
      (p) => p.inlineData?.data,
    )?.inlineData?.data;
    if (!data) throw unusable('The model returned no picture');
    return Buffer.from(data, 'base64');
  }

  /**
   * One turn of a conversation that may call tools (the customer assistant).
   *
   * Same door as `ask`: the budget is checked first and the call recorded whatever comes back. The caller runs the
   * tools the model asks for (`response.functionCalls`) and calls again with their results appended to `contents`;
   * keeping that loop outside this file keeps the tools, which read customer data, out of the model plumbing.
   */
  async chat(
    context: CallContext,
    request: ChatRequest,
    /** When given, the answer is streamed and each piece of text is passed here as it arrives. */
    onText?: (text: string) => void,
  ): Promise<ChatTurn> {
    const { client, settings } = await this.ready('assistant');
    await this.assertBudget(context);
    const model = settings.models.assistant;

    const started = Date.now();
    const params = {
      model,
      contents: request.contents,
      config: {
        systemInstruction: request.system,
        // No tools on the last round of a loop: the model has to answer with what it has.
        ...(request.tools.length && {
          tools: [{ functionDeclarations: request.tools }],
        }),
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        // Choosing a tool and reading its result is shallow reasoning; thinking would bill every turn at the output
        // rate for little gain.
        thinkingConfig: { thinkingBudget: 0 },
        safetySettings: safetyFor(settings.safety.level),
      },
    };

    let response: GenerateContentResponse;
    let turn: ChatTurn;
    if (!onText) {
      response = await client.models.generateContent(params);
      turn = {
        text: response.text,
        functionCalls: response.functionCalls,
        content: response.candidates?.[0]?.content,
      };
    } else {
      // The pieces of a streamed answer, put back together into the one turn generateContent would have returned.
      const parts: Part[] = [];
      const calls: FunctionCall[] = [];
      let text = '';
      let last: GenerateContentResponse | undefined;
      let blocked: GenerateContentResponse['promptFeedback'];
      for await (const chunk of await client.models.generateContentStream(
        params,
      )) {
        last = chunk;
        blocked ??= chunk.promptFeedback;
        parts.push(...(chunk.candidates?.[0]?.content?.parts ?? []));
        calls.push(...(chunk.functionCalls ?? []));
        const piece = chunk.text;
        if (piece) {
          text += piece;
          onText(piece);
        }
      }
      response = {
        promptFeedback: blocked,
        candidates: last?.candidates,
        usageMetadata: last?.usageMetadata,
      } as GenerateContentResponse;
      turn = {
        text: text || undefined,
        functionCalls: calls.length ? calls : undefined,
        content: parts.length ? { role: 'model', parts } : undefined,
      };
    }
    await this.record(context, model, response.usageMetadata, started);

    const finish = this.assertAnswered(response);
    if (finish === FinishReason.MAX_TOKENS) {
      throw unusable('The model ran out of room before finishing');
    }
    return turn;
  }

  /**
   * Vectors for `texts` (3.4.5), 768 numbers each, for documents (`RETRIEVAL_DOCUMENT`) or for a question
   * (`RETRIEVAL_QUERY`). Recorded like every call, billed to the platform. The embedding API reports no tokens, so
   * they are estimated at four characters each.
   */
  async embed(
    texts: string[],
    task: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY',
  ): Promise<number[][]> {
    if (!texts.length) return [];
    const { client } = await this.ready('platform');
    const started = Date.now();
    const response = await client.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: texts,
      config: { taskType: task, outputDimensionality: EMBEDDING_DIMENSIONS },
    });
    const chars = texts.reduce((sum, t) => sum + t.length, 0);
    await this.record(
      { platform: true, purpose: 'embedding' },
      EMBEDDING_MODEL,
      { promptTokenCount: Math.ceil(chars / 4), candidatesTokenCount: 0 },
      started,
    );
    const vectors = (response.embeddings ?? []).map((e) => e.values ?? []);
    if (
      vectors.length !== texts.length ||
      vectors.some((v) => v.length !== EMBEDDING_DIMENSIONS)
    ) {
      throw unusable('The embedding model returned an unexpected shape');
    }
    return vectors;
  }

  /** Whether a key is set at all: without one, indexing stores chunks without vectors and search goes by words. */
  async canEmbed(): Promise<boolean> {
    return (await this.settings.apiKey()) !== null;
  }

  /**
   * The admin's sandbox (UC81): one prompt with the assistant's model and safety level, no tools, recorded to the
   * platform. Returns the text, the model and what it cost.
   */
  async sandbox(
    system: string,
    prompt: string,
  ): Promise<{
    text: string;
    model: string;
    latencyMs: number;
    costUsd: number;
  }> {
    const { client, settings } = await this.ready('platform');
    const model = settings.models.assistant;
    const started = Date.now();
    const response = await client.models.generateContent({
      model,
      contents: prompt,
      config: {
        systemInstruction: system,
        maxOutputTokens: 1000,
        thinkingConfig: { thinkingBudget: 0 },
        safetySettings: safetyFor(settings.safety.level),
      },
    });
    const latencyMs = Date.now() - started;
    const costUsd = await this.record(
      { platform: true, purpose: 'sandbox' },
      model,
      response.usageMetadata,
      started,
    );
    this.assertAnswered(response);
    return { text: response.text ?? '', model, latencyMs, costUsd };
  }

  /** Refuses a hotel or a customer over its monthly cap before anything is spent. */
  private async assertBudget(context: CallContext) {
    if ('platform' in context) return;
    // The assistant chat is uncapped unless the admin (or AI_ASSISTANT_MONTHLY_BUDGET_USD) sets a cap; its cost is
    // still recorded.
    const { limits } = await this.settings.settings();
    if (
      context.customerId !== undefined &&
      limits.assistantMonthlyUsd === null
    ) {
      return;
    }
    const { remainingUsd, limitUsd } =
      context.customerId !== undefined
        ? await this.customerBudget(context.customerId)
        : await this.budget(context.hotelId);
    if (remainingUsd <= 0) {
      throw new ForbiddenException({
        code: ErrorCode.AI_BUDGET_EXCEEDED,
        message:
          context.customerId !== undefined
            ? `You have used this month's $${limitUsd} of assistant chat`
            : `This hotel has used its $${limitUsd} of AI for this month`,
      });
    }
  }

  /**
   * Throws when the model declined. A prompt can be stopped before the model sees it, or the answer stopped on its
   * way out; both are a refusal. Returns the finish reason for the checks that are not.
   */
  private assertAnswered(response: GenerateContentResponse) {
    const finish = response.candidates?.[0]?.finishReason;
    if (
      response.promptFeedback?.blockReason ??
      (finish && REFUSALS.includes(finish))
    ) {
      throw new ForbiddenException({
        code: ErrorCode.AI_REFUSED,
        message: 'The model declined to do this',
      });
    }
    return finish;
  }

  /**
   * Writes the usage row, with how long the call took. A failure here is logged, never thrown: the caller already has
   * its answer. Resolves to the cost in dollars.
   */
  private async record(
    context: CallContext,
    model: string,
    usage: GeminiUsageMetadata | undefined,
    started: number,
  ): Promise<number> {
    const tokens = tokensOf(usage);
    const costUsd = costOf(model, tokens);
    try {
      const data: Prisma.AiUsageUncheckedCreateInput = {
        hotelId: context.hotelId ?? null,
        customerId: context.customerId ?? null,
        hotelStaffId: context.hotelStaffId ?? null,
        purpose: context.purpose,
        model,
        ...tokens,
        costUsd,
        latencyMs: Date.now() - started,
      };
      await this.prisma.aiUsage.create({ data });
    } catch (err) {
      this.logger.error('Failed to record AI usage', err);
    }
    return costUsd.toNumber();
  }
}
