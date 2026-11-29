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

/**
 * An inbox lives at a base path: a hotel's front desk (`/hotels/:hotelId/inbox`, owner or CUSTOMER_CARE) or StayReco's
 * support (`/platform/inbox`, platform managers).
 */
export const hotelInbox = (hotelId: string) => `/hotels/${hotelId}/inbox`;
export const PLATFORM_INBOX = "/platform/inbox";

export async function getInbox(base: string, params: Partial<InboxQuery>) {
  const { data } = await api.get<APIResponse<InboxConversationSummary[]>>(base, { params });
  return { items: data.data, meta: data.meta as PageMeta };
}

export async function getInboxCount(base: string) {
  const { data } = await api.get<APIResponse<InboxCount>>(`${base}/count`);
  return data.data;
}

export async function getInboxConversation(base: string, conversationId: string) {
  const { data } = await api.get<APIResponse<InboxConversation>>(`${base}/${conversationId}`);
  return data.data;
}

export async function takeOverConversation(base: string, conversationId: string) {
  const { data } = await api.post<APIResponse<InboxConversation>>(`${base}/${conversationId}/take-over`);
  return data.data;
}

export async function sendStaffMessage(base: string, conversationId: string, content: string) {
  const { data } = await api.post<APIResponse<InboxConversation>>(`${base}/${conversationId}/messages`, { content });
  return data.data;
}

export async function handBackConversation(base: string, conversationId: string) {
  const { data } = await api.post<APIResponse<InboxConversation>>(`${base}/${conversationId}/hand-back`);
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
