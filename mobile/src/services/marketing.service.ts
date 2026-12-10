import type {
  AiBudget,
  APIResponse,
  ContentIdea,
  ContentListQuery,
  ContentMetric,
  ContentSchedule,
  ContentVariant,
  CreateContentInput,
  GenerateContentInput,
  GenerateImageInput,
  MarketingContent,
  PageMeta,
  ScheduleContentInput,
  ScheduleListQuery,
  SocialAccount,
  UpdateContentInput,
} from "@stayreco/shared";
import { apiService, multipart } from "./ApiService";

/**
 * Marketing của staff (docs/api/marketing.md), như frontend/src/services/marketing.service.ts nhưng chỉ phần staff:
 * soạn bài, ảnh, gửi duyệt, lên lịch trên trang đã kết nối, số liệu. Kết nối Facebook, văn phong, duyệt bài là của chủ
 * khách sạn nên không có ở đây. Mọi route (trừ ngân sách) cần quyền MARKETING, thiếu thì 403.
 */

const repeated = { paramsSerializer: { indexes: null } };

/** Model đôi khi trả xuống dòng dạng chữ `\n`; đổi lại thành xuống dòng thật như cleanAiText của web. */
const cleanText = (text: string) => text.replace(/\\r\\n|\\n|\\r/g, "\n").replace(/\\t/g, " ");
function clean<T extends { body?: string; title?: string | null }>(item: T): T {
  return {
    ...item,
    ...(typeof item.body === "string" ? { body: cleanText(item.body) } : {}),
    ...(typeof item.title === "string" ? { title: cleanText(item.title) } : {}),
  };
}

export const getAiBudget = async (hotelId: string) => {
  const { data } = await apiService.get<APIResponse<AiBudget>>(`/hotels/${hotelId}/ai-budget`);
  return data.data;
};

/** Truy vấn dữ liệu, không gọi model: miễn phí. */
export const getContentIdeas = async (hotelId: string) => {
  const { data } = await apiService.get<APIResponse<ContentIdea[]>>(`/hotels/${hotelId}/marketing-content/ideas`);
  return data.data;
};

/** Ba phiên bản trong một lần gọi model (trừ ngân sách); chưa lưu cho tới khi chọn một và gọi createContent. */
export const generateVariants = async (hotelId: string, input: GenerateContentInput) => {
  const { data } = await apiService.post<APIResponse<ContentVariant[]>>(`/hotels/${hotelId}/marketing-content/variants`, input, { timeout: 90_000 });
  return data.data.map(clean);
};

export const createContent = async (hotelId: string, input: CreateContentInput) => {
  const { data } = await apiService.post<APIResponse<MarketingContent>>(`/hotels/${hotelId}/marketing-content`, input);
  return clean(data.data);
};

export const getContents = async (hotelId: string, params: Partial<ContentListQuery>) => {
  const { data } = await apiService.get<APIResponse<MarketingContent[]>>(`/hotels/${hotelId}/marketing-content`, { params, ...repeated });
  return { items: data.data.map(clean), meta: data.meta as PageMeta };
};

export const getContent = async (contentId: string) => {
  const { data } = await apiService.get<APIResponse<MarketingContent>>(`/marketing-content/${contentId}`);
  return clean(data.data);
};

/** Chỉ khi bài là DRAFT hoặc REJECTED. */
export const updateContent = async (contentId: string, input: UpdateContentInput) => {
  const { data } = await apiService.patch<APIResponse<MarketingContent>>(`/marketing-content/${contentId}`, input);
  return clean(data.data);
};

/** JPEG/PNG/WebP tối đa 10MB (field `file`), thay ảnh hiện tại. */
export const uploadContentImage = async (contentId: string, form: FormData) => {
  const { data } = await apiService.post<APIResponse<MarketingContent>>(`/marketing-content/${contentId}/image`, form, multipart);
  return clean(data.data);
};

/** AI vẽ ảnh cho bài nháp, khoảng $0,07 một ảnh, trừ vào cùng ngân sách tháng. */
export const generateContentImage = async (contentId: string, input: GenerateImageInput) => {
  const { data } = await apiService.post<APIResponse<MarketingContent>>(`/marketing-content/${contentId}/image/generate`, input, { timeout: 120_000 });
  return clean(data.data);
};

export const removeContentImage = async (contentId: string) => {
  const { data } = await apiService.delete<APIResponse<MarketingContent>>(`/marketing-content/${contentId}/image`);
  return clean(data.data);
};

/** DRAFT / REJECTED → PENDING_APPROVAL; chủ khách sạn quyết định. */
export const submitContent = async (contentId: string) => {
  const { data } = await apiService.post<APIResponse<MarketingContent>>(`/marketing-content/${contentId}/submit`);
  return clean(data.data);
};

export const deleteContent = async (contentId: string) => {
  await apiService.delete(`/marketing-content/${contentId}`);
};

/** Trang đã được chủ khách sạn kết nối (staff chỉ đọc). */
export const getSocialAccounts = async (hotelId: string) => {
  const { data } = await apiService.get<APIResponse<SocialAccount[]>>(`/hotels/${hotelId}/social-accounts`);
  return data.data;
};

/** Chỉ bài đã duyệt. `publishNow` đăng ngay trong request (trả PUBLISHED hoặc FAILED). */
export const scheduleContent = async (contentId: string, input: ScheduleContentInput) => {
  const { data } = await apiService.post<APIResponse<ContentSchedule>>(`/marketing-content/${contentId}/schedule`, input, { timeout: 60_000 });
  return clean(data.data);
};

export const getSchedules = async (hotelId: string, params: Partial<ScheduleListQuery>) => {
  const { data } = await apiService.get<APIResponse<ContentSchedule[]>>(`/hotels/${hotelId}/content-schedules`, { params, ...repeated });
  return { items: data.data.map(clean), meta: data.meta as PageMeta };
};

export const cancelSchedule = async (scheduleId: string) => {
  const { data } = await apiService.delete<APIResponse<ContentSchedule>>(`/content-schedules/${scheduleId}`);
  return clean(data.data);
};

/** Mọi lần đọc số liệu, mới nhất trước; mỗi lần làm mới thêm một dòng. */
export const getScheduleMetrics = async (scheduleId: string) => {
  const { data } = await apiService.get<APIResponse<ContentMetric[]>>(`/content-schedules/${scheduleId}/metrics`);
  return data.data;
};

export const refreshScheduleMetrics = async (scheduleId: string) => {
  const { data } = await apiService.post<APIResponse<ContentMetric>>(`/content-schedules/${scheduleId}/metrics/refresh`, undefined, { timeout: 30_000 });
  return data.data;
};
