import { api } from "@/lib/axios";
import { getApiErrorCode } from "@/lib/api-error";
import type {
  BookingDispute,
  DisputeListQuery,
  OpenDisputeInput,
  ResolveDisputeInput,
  RespondDisputeInput,
} from "@stayreco/shared";
import type { APIResponse, PageMeta } from "@/types/response.type";

/**
 * Booking disputes (docs/money-rules.md §7.4): the customer reports a problem, the hotel answers, a platform
 * manager decides. One per booking.
 */

/** The booking's dispute, or null when it has none. */
export async function getBookingDispute(bookingId: string): Promise<BookingDispute | null> {
  try {
    const { data } = await api.get<APIResponse<BookingDispute>>(`/bookings/${bookingId}/dispute`);
    return data.data;
  } catch (error) {
    if (getApiErrorCode(error) === "DISPUTE_NOT_FOUND") return null;
    throw error;
  }
}

export async function openDispute(bookingId: string, input: OpenDisputeInput) {
  const { data } = await api.post<APIResponse<BookingDispute>>(`/bookings/${bookingId}/dispute`, input);
  return data.data;
}

export async function respondDispute(bookingId: string, input: RespondDisputeInput) {
  const { data } = await api.post<APIResponse<BookingDispute>>(`/bookings/${bookingId}/dispute/respond`, input);
  return data.data;
}

export async function getDisputes(params: Partial<DisputeListQuery>) {
  const { data } = await api.get<APIResponse<BookingDispute[]>>("/disputes", { params });
  return { disputes: data.data, meta: data.meta as PageMeta };
}

export async function resolveDispute(disputeId: string, input: ResolveDisputeInput) {
  const { data } = await api.post<APIResponse<BookingDispute>>(`/disputes/${disputeId}/resolve`, input);
  return data.data;
}
