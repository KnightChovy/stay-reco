import { z } from "zod";

/**
 * System AI settings (UC81, SRS 3.16.8): what the admin can change. How strictly the model's own filters block
 * harmful content: STRICT blocks from a low probability, BALANCED from a medium one (the default), RELAXED only high.
 */
export const AI_SAFETY_LEVELS = ["STRICT", "BALANCED", "RELAXED"] as const;
export type AiSafetyLevel = (typeof AI_SAFETY_LEVELS)[number];

/** Words the admin bans from the assistant: a customer message holding one is refused before the model sees it. */
export const AI_BLOCKED_TERMS_MAX = 50;

/** `PATCH /admin/ai-settings`: any subset; a null limit removes it. */
export const updateAiSettingsSchema = z.strictObject({
  assistantEnabled: z.boolean().optional(),
  marketingEnabled: z.boolean().optional(),
  /** Customers may ask for a person, and the assistant hands the chat to the hotel's staff (3.8.1). */
  handoffEnabled: z.boolean().optional(),
  /** The assistant answers policy questions only from the knowledge base (3.4.5), never from memory. */
  groundedAnswers: z.boolean().optional(),
  models: z
    .strictObject({
      assistant: z.string().trim().min(1).max(100).optional(),
      marketing: z.string().trim().min(1).max(100).optional(),
      image: z.string().trim().min(1).max(100).optional(),
    })
    .optional(),
  limits: z
    .strictObject({
      /** Messages one customer may send the assistant per day (Vietnam time); null: no limit. */
      assistantMessagesPerDay: z.number().int().min(1).max(1000).nullable().optional(),
      /** US dollars one customer's assistant chat may spend per month; null: no cap. */
      assistantMonthlyUsd: z.number().min(0.01).max(1000).nullable().optional(),
      /** US dollars one hotel's marketing AI may spend per month. */
      marketingMonthlyUsd: z.number().min(0.01).max(1000).optional(),
    })
    .optional(),
  safety: z
    .strictObject({
      level: z.enum(AI_SAFETY_LEVELS).optional(),
      blockedTerms: z.array(z.string().trim().min(2).max(50)).max(AI_BLOCKED_TERMS_MAX).optional(),
    })
    .optional(),
});
export type UpdateAiSettingsInput = z.infer<typeof updateAiSettingsSchema>;

/** `PUT /admin/ai-settings/api-key`: a new Gemini key, stored encrypted and never shown again in full. */
export const aiApiKeySchema = z.strictObject({
  apiKey: z.string().trim().min(20).max(200),
});
export type AiApiKeyInput = z.infer<typeof aiApiKeySchema>;

/** `POST /admin/ai-settings/sandbox`: a prompt run once with the current settings. */
export const aiSandboxSchema = z.strictObject({
  prompt: z.string().trim().min(1).max(2000),
  /** Also look the prompt up in the knowledge base and give the model what it finds, as the assistant would. */
  useKnowledge: z.boolean().default(true),
});
export type AiSandboxInput = z.infer<typeof aiSandboxSchema>;

/** `POST /admin/knowledge-articles`. */
export const createKnowledgeArticleSchema = z.strictObject({
  categoryId: z.uuid(),
  title: z.string().trim().min(1).max(255),
  content: z.string().trim().min(1).max(20000),
  isPublished: z.boolean().default(true),
});
export type CreateKnowledgeArticleInput = z.infer<typeof createKnowledgeArticleSchema>;

/** `PATCH /admin/knowledge-articles/:id`: any subset. */
export const updateKnowledgeArticleSchema = z.strictObject({
  categoryId: z.uuid().optional(),
  title: z.string().trim().min(1).max(255).optional(),
  content: z.string().trim().min(1).max(20000).optional(),
  isPublished: z.boolean().optional(),
});
export type UpdateKnowledgeArticleInput = z.infer<typeof updateKnowledgeArticleSchema>;

/** `GET /admin/knowledge/search`: what the assistant would find for a question. */
export const knowledgeSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(500),
  hotelId: z.uuid().optional(),
});
export type KnowledgeSearchQuery = z.infer<typeof knowledgeSearchQuerySchema>;
