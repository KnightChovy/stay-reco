import { z } from "zod";
import { AI_SAFETY_LEVELS } from "../schemas/ai";
import { isoDateTime, responseSchemas } from "./registry";

/** `GET /admin/ai-settings` (UC81): the settings in force, where the key comes from, and this month's use. */
export const aiSettingsResponseSchema = z
  .object({
    assistantEnabled: z.boolean(),
    marketingEnabled: z.boolean(),
    handoffEnabled: z.boolean(),
    groundedAnswers: z.boolean(),
    models: z.object({ assistant: z.string(), marketing: z.string(), image: z.string() }),
    modelOptions: z
      .object({ text: z.array(z.string()), image: z.array(z.string()) })
      .describe("Models with a known price; another name is accepted but billed at the dearest rate."),
    apiKey: z.object({
      configured: z.boolean(),
      source: z
        .enum(["ADMIN", "ENVIRONMENT"])
        .nullable()
        .describe("ADMIN: set on this screen (stored encrypted); ENVIRONMENT: GEMINI_API_KEY of the server."),
      masked: z.string().nullable().describe("The last 4 characters only, e.g. `••••••••3fXk`."),
      updatedAt: isoDateTime().nullable(),
    }),
    limits: z.object({
      assistantMessagesPerDay: z.number().int().nullable(),
      assistantMonthlyUsd: z.number().nullable(),
      marketingMonthlyUsd: z.number(),
    }),
    safety: z.object({ level: z.enum(AI_SAFETY_LEVELS), blockedTerms: z.array(z.string()) }),
    usage: z
      .object({
        monthCostUsd: z.number(),
        monthCalls: z.number().int(),
        monthInputTokens: z.number().int(),
        monthOutputTokens: z.number().int(),
        avgLatencyMs: z.number().int().nullable().describe("Of this month's calls that recorded it."),
        assistantMessagesToday: z.number().int(),
        assistantAnswersRated: z.number().int(),
        assistantAnswersLiked: z.number().int(),
      })
      .describe("This calendar month, every model call (assistant, marketing, embeddings, sandbox)."),
    knowledge: z.object({
      articles: z.number().int(),
      published: z.number().int(),
      chunks: z.number().int().describe("Indexed chunks of articles, hotels and room types."),
      embedded: z.number().int().describe("Chunks that have their vector; the rest are found by words."),
      lastIndexedAt: isoDateTime().nullable(),
    }),
    updatedAt: isoDateTime().nullable(),
  })
  .register(responseSchemas, { id: "AiSettings" });
export type AiSettings = z.infer<typeof aiSettingsResponseSchema>;

/** One passage the knowledge search found (the assistant's `search_knowledge`, the admin's test search). */
export const knowledgeHitResponseSchema = z
  .object({
    sourceType: z.enum(["ARTICLE", "HOTEL", "ROOM_TYPE"]),
    sourceId: z.uuid(),
    hotelId: z.uuid().nullable(),
    title: z.string(),
    text: z.string(),
    score: z.number().describe("1 = same meaning; found by words when the model is off (then a share of the words)."),
    method: z.enum(["VECTOR", "KEYWORD"]),
  })
  .register(responseSchemas, { id: "KnowledgeHit" });
export type KnowledgeHit = z.infer<typeof knowledgeHitResponseSchema>;

export const sandboxResultResponseSchema = z
  .object({
    text: z.string(),
    model: z.string(),
    latencyMs: z.number().int(),
    costUsd: z.number(),
    blockedTerm: z.string().nullable().describe("Set when the prompt held a banned word: the model was not called."),
    knowledge: z.array(knowledgeHitResponseSchema).describe("What was looked up and given to the model."),
  })
  .register(responseSchemas, { id: "AiSandboxResult" });
export type SandboxResult = z.infer<typeof sandboxResultResponseSchema>;

export const knowledgeCategoryResponseSchema = z
  .object({ id: z.uuid(), name: z.string(), articles: z.number().int() })
  .register(responseSchemas, { id: "KnowledgeCategory" });
export type KnowledgeCategory = z.infer<typeof knowledgeCategoryResponseSchema>;

export const knowledgeArticleResponseSchema = z
  .object({
    id: z.uuid(),
    categoryId: z.uuid(),
    categoryName: z.string(),
    title: z.string(),
    content: z.string(),
    isPublished: z.boolean(),
    chunks: z.number().int(),
    embeddedChunks: z.number().int(),
    indexedAt: isoDateTime().nullable().describe("When its chunks were last written; null: not indexed yet."),
    updatedAt: isoDateTime(),
  })
  .register(responseSchemas, { id: "KnowledgeArticle" });
export type KnowledgeArticle = z.infer<typeof knowledgeArticleResponseSchema>;

/** `POST /admin/knowledge/reindex`. */
export const reindexResultResponseSchema = z
  .object({
    sources: z.number().int().describe("Articles, hotels and room types written again."),
    chunks: z.number().int(),
    embedded: z.number().int(),
  })
  .register(responseSchemas, { id: "KnowledgeReindexResult" });
export type ReindexResult = z.infer<typeof reindexResultResponseSchema>;
