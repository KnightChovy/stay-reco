"use client";

import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Scale } from "lucide-react";
import { DISPUTE_LIMITS, type Booking, type BookingDispute, type DisputeReason, type DisputeStatus } from "@stayreco/shared";
import { cn } from "@/lib/utils";
import * as disputesService from "@/services/disputes.service";

/**
 * Booking disputes (docs/money-rules.md §7.4), shared by the customer, partner and manager screens: the query of a
 * booking's dispute and how one reads.
 */
export const disputeKeys = {
  all: ["disputes"] as const,
  ofBooking: (bookingId: string) => ["disputes", "booking", bookingId] as const,
  queue: (status: DisputeStatus, page: number) => ["disputes", "queue", status, page] as const,
};

export function useBookingDispute(bookingId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: disputeKeys.ofBooking(bookingId ?? ""),
    queryFn: () => disputesService.getBookingDispute(bookingId!),
    enabled: !!bookingId && enabled,
  });
}

export const disputeReasonLabels: Record<DisputeReason, { label: string; hint: string }> = {
  NO_ROOM: { label: "Tới nơi không có phòng", hint: "Khách sạn báo hết phòng hoặc không nhận đơn khi bạn tới." },
  WRONG_NO_SHOW: { label: "Bị ghi không đến dù đã tới", hint: "Bạn đã tới hoặc đã ở, nhưng đơn bị ghi là không đến." },
  REFUND_REFUSED: { label: "Bị từ chối hoàn tiền không đúng", hint: "Bạn huỷ đúng chính sách mà khách sạn không hoàn." },
  OTHER: { label: "Sự cố khác", hint: "Vấn đề khác liên quan tới tiền của đơn này." },
};

export const disputeStatusLabels: Record<DisputeStatus, { label: string; className: string }> = {
  OPEN: { label: "Đang chờ StayReco phân xử", className: "bg-amber-50 text-amber-800 border-amber-200" },
  RESOLVED_FOR_CUSTOMER: { label: "Đã phân xử: khách đúng", className: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  RESOLVED_FOR_HOTEL: { label: "Đã phân xử: khách sạn đúng", className: "bg-slate-100 text-slate-700 border-slate-200" },
};

/** Today in Vietnam, as YYYY-MM-DD: the dates of a booking are Vietnam dates. */
const todayInVietnam = (now = Date.now()) => new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);
const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * Whether the customer may report a problem now: the rules `POST /bookings/:id/dispute` checks (money-rules §7.4),
 * so the button only shows when it would be accepted. The backend stays the judge.
 */
export function canDispute(booking: Booking, now = Date.now()) {
  if (!["CONFIRMED", "CHECKED_IN", "COMPLETED", "NO_SHOW"].includes(booking.status)) return false;
  if (booking.paymentStatus !== "PAID" && booking.paymentStatus !== "PARTIALLY_REFUNDED") return false;
  const today = todayInVietnam(now);
  if (today > addDays(booking.checkOut, DISPUTE_LIMITS.daysAfterCheckOut)) return false;
  // Before the stay a customer cancels; only a refused refund goes to the platform.
  if (booking.status === "CONFIRMED" && today < booking.checkIn) return !!booking.refundRejection;
  return true;
}

const money = (n: number) => `${n.toLocaleString("vi-VN")} đ`;

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-semibold uppercase text-muted-foreground">{title}</p>
      <div className="whitespace-pre-line text-sm text-foreground">{children}</div>
    </div>
  );
}

/** A dispute as everyone reads it: what the customer said, the hotel's side, and the decision. */
export function DisputeSummary({ dispute, viewer }: { dispute: BookingDispute; viewer: "customer" | "hotel" | "manager" }) {
  const status = disputeStatusLabels[dispute.status];
  const Icon = dispute.status === "OPEN" ? AlertTriangle : dispute.status === "RESOLVED_FOR_CUSTOMER" ? CheckCircle2 : Scale;
  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-bold text-foreground">
          <Icon className="size-4 text-primary" aria-hidden />
          {viewer === "customer" ? "Sự cố bạn đã báo" : "Khách báo sự cố"}: {disputeReasonLabels[dispute.reason].label}
        </p>
        <span className={cn("rounded-full border px-2.5 py-0.5 text-xs font-semibold", status.className)}>{status.label}</span>
      </div>
      <Block title={viewer === "customer" ? "Bạn đã viết" : "Khách viết"}>{dispute.description}</Block>
      <Block title="Giải trình của khách sạn">
        {dispute.hotelResponse ?? <span className="text-muted-foreground">Chưa có.</span>}
      </Block>
      {dispute.status === "OPEN" ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {viewer === "hotel"
            ? "Tiền của đơn này được giữ lại, chưa chuyển sang số dư có thể rút, cho tới khi StayReco phân xử."
            : "Tiền của đơn được giữ lại cho tới khi StayReco phân xử. Bạn sẽ nhận thông báo khi có kết quả."}
        </p>
      ) : (
        <Block title="Kết quả phân xử">
          {dispute.status === "RESOLVED_FOR_CUSTOMER" && dispute.refundAmount !== null && (
            <strong>Hoàn {money(dispute.refundAmount)} vào ví StayReco của khách. </strong>
          )}
          {dispute.resolutionNote}
        </Block>
      )}
    </div>
  );
}
