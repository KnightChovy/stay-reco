import { api } from "@/lib/axios";
import type {
  AlertListQuery,
  AlertSettings,
  HotelAlert,
  InboxConversation,
  InboxConversationSummary,
  InboxCount,
  InboxQuery,
} from "@stayreco/shared";
import type { APIResponse, PageMeta } from "@/types/response.type";

/**
 * Customer care of a hotel: the Unified Inbox of assistant chats (SRS 3.8.1, docs/api/assistant.md) and the alerts
 * the detection job raises (3.8.4-3.8.5). Owner, or staff with CUSTOMER_CARE (inbox) / BOOKING or CUSTOMER_CARE
 * (alerts).
 */

export async function getInbox(hotelId: string, params: Partial<InboxQuery>) {
  const { data } = await api.get<APIResponse<InboxConversationSummary[]>>(`/hotels/${hotelId}/inbox`, { params });
  return { items: data.data, meta: data.meta as PageMeta };
}

export async function getInboxCount(hotelId: string) {
  const { data } = await api.get<APIResponse<InboxCount>>(`/hotels/${hotelId}/inbox/count`);
  return data.data;
}

export async function getInboxConversation(hotelId: string, conversationId: string) {
  const { data } = await api.get<APIResponse<InboxConversation>>(`/hotels/${hotelId}/inbox/${conversationId}`);
  return data.data;
}

export async function takeOverConversation(hotelId: string, conversationId: string) {
  const { data } = await api.post<APIResponse<InboxConversation>>(`/hotels/${hotelId}/inbox/${conversationId}/take-over`);
  return data.data;
}

export async function sendStaffMessage(hotelId: string, conversationId: string, content: string) {
  const { data } = await api.post<APIResponse<InboxConversation>>(`/hotels/${hotelId}/inbox/${conversationId}/messages`, {
    content,
  });
  return data.data;
}

export async function handBackConversation(hotelId: string, conversationId: string) {
  const { data } = await api.post<APIResponse<InboxConversation>>(`/hotels/${hotelId}/inbox/${conversationId}/hand-back`);
  return data.data;
}

export async function getAlerts(hotelId: string, params: Partial<AlertListQuery>) {
  const { data } = await api.get<APIResponse<HotelAlert[]>>(`/hotels/${hotelId}/alerts`, { params });
  return { items: data.data, meta: data.meta as PageMeta };
}

export async function getAlertSettings(hotelId: string) {
  const { data } = await api.get<APIResponse<AlertSettings>>(`/hotels/${hotelId}/alert-settings`);
  return data.data;
}

export async function updateAlertSettings(hotelId: string, ratingThreshold: number) {
  const { data } = await api.put<APIResponse<AlertSettings>>(`/hotels/${hotelId}/alert-settings`, { ratingThreshold });
  return data.data;
}

export async function takeAlert(alertId: string) {
  const { data } = await api.post<APIResponse<HotelAlert>>(`/alerts/${alertId}/take`);
  return data.data;
}

export async function resolveAlert(alertId: string, note: string) {
  const { data } = await api.post<APIResponse<HotelAlert>>(`/alerts/${alertId}/resolve`, { note });
  return data.data;
}
