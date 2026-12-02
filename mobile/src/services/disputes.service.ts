import { isAxiosError } from "axios";
import type { APIResponse, BookingDispute, DisputeEvidence, OpenDisputeInput, SupplementDisputeInput } from "@stayreco/shared";
import { apiService, multipart } from "./ApiService";

/** Khiếu nại của đơn (docs/money-rules.md §7.4), như frontend/src/services/disputes.service.ts; null khi đơn chưa có. */
export const getBookingDispute = async (bookingId: string): Promise<BookingDispute | null> => {
  try {
    const { data } = await apiService.get<APIResponse<BookingDispute>>(`/bookings/${bookingId}/dispute`);
    return data.data;
  } catch (error) {
    if (isAxiosError(error) && (error.response?.data as { code?: string } | undefined)?.code === "DISPUTE_NOT_FOUND") return null;
    throw error;
  }
};

export const openDispute = async (bookingId: string, input: OpenDisputeInput) => {
  const { data } = await apiService.post<APIResponse<BookingDispute>>(`/bookings/${bookingId}/dispute`, input);
  return data.data;
};

/** Bên được StayReco hỏi thêm gửi lời giải thích và tệp. */
export const supplementDispute = async (bookingId: string, input: SupplementDisputeInput) => {
  const { data } = await apiService.post<APIResponse<BookingDispute>>(`/bookings/${bookingId}/dispute/evidence`, input);
  return data.data;
};

/** Một tệp bằng chứng (field `file`, JPG/PNG/PDF 10MB); gửi `id` trong `evidence` trong vòng một ngày. */
export const uploadDisputeEvidence = async (form: FormData) => {
  const { data } = await apiService.post<APIResponse<DisputeEvidence>>("/disputes/evidence", form, multipart);
  return data.data;
};
