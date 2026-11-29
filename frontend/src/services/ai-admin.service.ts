import { api } from "@/lib/axios";
import type {
  AiSandboxInput,
  AiSettings,
  CreateKnowledgeArticleInput,
  KnowledgeArticle,
  KnowledgeCategory,
  KnowledgeHit,
  ReindexResult,
  SandboxResult,
  UpdateAiSettingsInput,
  UpdateKnowledgeArticleInput,
} from "@stayreco/shared";
import type { APIResponse } from "@/types/response.type";

/** System AI settings (UC81) and the knowledge base (3.4.5), `ADMIN` only (docs/api/admin.md). */

export async function getAiSettings() {
  const { data } = await api.get<APIResponse<AiSettings>>("/admin/ai-settings");
  return data.data;
}

export async function updateAiSettings(input: UpdateAiSettingsInput) {
  const { data } = await api.patch<APIResponse<AiSettings>>("/admin/ai-settings", input);
  return data.data;
}

export async function setAiApiKey(apiKey: string) {
  const { data } = await api.put<APIResponse<AiSettings>>("/admin/ai-settings/api-key", { apiKey });
  return data.data;
}

export async function clearAiApiKey() {
  const { data } = await api.delete<APIResponse<AiSettings>>("/admin/ai-settings/api-key");
  return data.data;
}

/** A model call can take a while: more than the default 10 s timeout. */
export async function runAiSandbox(input: AiSandboxInput) {
  const { data } = await api.post<APIResponse<SandboxResult>>("/admin/ai-settings/sandbox", input, { timeout: 60_000 });
  return data.data;
}

export async function getKnowledgeCategories() {
  const { data } = await api.get<APIResponse<KnowledgeCategory[]>>("/admin/knowledge-categories");
  return data.data;
}

export async function getKnowledgeArticles() {
  const { data } = await api.get<APIResponse<KnowledgeArticle[]>>("/admin/knowledge-articles");
  return data.data;
}

export async function createKnowledgeArticle(input: CreateKnowledgeArticleInput) {
  const { data } = await api.post<APIResponse<KnowledgeArticle>>("/admin/knowledge-articles", input, { timeout: 60_000 });
  return data.data;
}

export async function updateKnowledgeArticle(id: string, input: UpdateKnowledgeArticleInput) {
  const { data } = await api.patch<APIResponse<KnowledgeArticle>>(`/admin/knowledge-articles/${id}`, input, {
    timeout: 60_000,
  });
  return data.data;
}

export async function deleteKnowledgeArticle(id: string) {
  await api.delete(`/admin/knowledge-articles/${id}`);
}

export async function searchKnowledge(q: string) {
  const { data } = await api.get<APIResponse<KnowledgeHit[]>>("/admin/knowledge/search", { params: { q } });
  return data.data;
}

/** Indexes everything that changed; with a key and a fresh database this embeds every hotel, so it gets time. */
export async function reindexKnowledge() {
  const { data } = await api.post<APIResponse<ReindexResult>>("/admin/knowledge/reindex", undefined, { timeout: 300_000 });
  return data.data;
}
