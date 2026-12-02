import { api } from "@/lib/axios";
import { getApiErrorCode } from "@/lib/api-error";
import type {
  BookingDispute,
  DisputeEvidence,
  DisputeListQuery,
  EvidenceLink,
  OpenDisputeInput,
  RequestDisputeEvidenceInput,
  ResolveDisputeInput,
  RespondDisputeInput,
  SupplementDisputeInput,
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

/** One proof file (JPG, PNG or PDF, 10 MB); send its `id` in `evidence` within a day. */
export async function uploadDisputeEvidence(file: File) {
  const form = new FormData();
  form.append("file", file);
  const { data } = await api.post<APIResponse<DisputeEvidence>>("/disputes/evidence", form, {
    headers: { "Content-Type": "multipart/form-data" },
    timeout: 60_000,
  });
  return data.data;
}

/** A 5-minute link to one proof file of the booking's dispute. */
export async function getDisputeEvidenceLink(bookingId: string, evidenceId: string) {
  const { data } = await api.get<APIResponse<EvidenceLink>>(`/bookings/${bookingId}/dispute/evidence/${evidenceId}`);
  return data.data;
}

/** Platform manager: ask one side for more evidence (48 hours). */
export async function requestDisputeEvidence(disputeId: string, input: RequestDisputeEvidenceInput) {
  const { data } = await api.post<APIResponse<BookingDispute>>(`/disputes/${disputeId}/request-evidence`, input);
  return data.data;
}

/** The side that was asked sends its note and files. */
export async function supplementDispute(bookingId: string, input: SupplementDisputeInput) {
  const { data } = await api.post<APIResponse<BookingDispute>>(`/bookings/${bookingId}/dispute/evidence`, input);
  return data.data;
}
