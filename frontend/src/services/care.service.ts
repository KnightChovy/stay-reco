import { api } from "@/lib/axios";
import type {
  AlertListQuery,
  AlertSettings,
  HotelAlert,
} from "@stayreco/shared";
import type { APIResponse, PageMeta } from "@/types/response.type";

/**
 * The alerts the detection job raises for a hotel (3.8.4-3.8.5): the owner, or staff with BOOKING or CUSTOMER_CARE.
 */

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
