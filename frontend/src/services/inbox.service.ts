import { api } from "@/lib/axios";
import type {
  AssistantMessage,
  HotelConversation,
  HotelConversationListQuery,
  HotelConversationSummary,
} from "@stayreco/shared";
import type { APIResponse, PageMeta } from "@/types/response.type";

/**
 * The staff inbox (docs/api/assistant.md, "Hand-over to hotel staff"): conversations the customer or the assistant
 * handed to the hotel. The owner and staff with CUSTOMER_CARE read it; only staff take, answer, give back and close.
 */
export type InboxListParams = Partial<HotelConversationListQuery>;

const base = (hotelId: string) => `/hotels/${hotelId}/conversations`;

export async function getInbox(hotelId: string, params: InboxListParams = {}) {
  const { data } = await api.get<APIResponse<HotelConversationSummary[]>>(base(hotelId), { params });
  return { conversations: data.data, meta: data.meta as PageMeta };
}

export async function getInboxConversation(hotelId: string, conversationId: string) {
  const { data } = await api.get<APIResponse<HotelConversation>>(`${base(hotelId)}/${conversationId}`);
  return data.data;
}

export async function takeOverConversation(hotelId: string, conversationId: string) {
  const { data } = await api.post<APIResponse<HotelConversation>>(`${base(hotelId)}/${conversationId}/take-over`);
  return data.data;
}

export async function replyToConversation(hotelId: string, conversationId: string, content: string) {
  const { data } = await api.post<APIResponse<AssistantMessage>>(`${base(hotelId)}/${conversationId}/messages`, {
    content,
  });
  return data.data;
}

export async function releaseConversation(hotelId: string, conversationId: string) {
  const { data } = await api.post<APIResponse<HotelConversation>>(`${base(hotelId)}/${conversationId}/release`);
  return data.data;
}

export async function closeConversation(hotelId: string, conversationId: string) {
  const { data } = await api.post<APIResponse<HotelConversation>>(`${base(hotelId)}/${conversationId}/close`);
  return data.data;
}
