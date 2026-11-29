"use client";

import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Scale } from "lucide-react";
import {
  DISPUTE_LIMITS,
  type Booking,
  type BookingDispute,
  type DisputeOutcome,
  type DisputeReason,
  type DisputeSide,
  type DisputeStatus,
} from "@stayreco/shared";
import { cn } from "@/lib/utils";
import * as disputesService from "@/services/disputes.service";
import { EvidenceList, SupplementForm } from "./evidence";
export { EVIDENCE_HINTS, EvidenceHints, EvidenceList, EvidencePicker, type PickedFile } from "./evidence";
import { disputeKeys } from "./keys";

/**
 * Booking disputes (docs/money-rules.md §7.4), shared by the customer, partner and manager screens: the query of a
 * booking's dispute and how one reads.
 */
export { disputeKeys };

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

/** How a no-show the customer won ended (money-rules §7.4). */
export const disputeOutcomeLabels: Record<DisputeOutcome, { label: string; hint: string; result: string }> = {
  STAYED: {
    label: "Khách đã ở",
    hint: "Lễ tân quên nhận phòng trên hệ thống. Không hoàn tiền; đơn thành đã ở xong, khách được cộng điểm và viết đánh giá.",
    result: "Đơn được ghi lại là khách đã ở xong, không còn tính là không đến.",
  },
  TURNED_AWAY: {
    label: "Khách bị từ chối nhận phòng",
    hint: "Khách tới nhưng phòng đã bị bán hoặc không được nhận. Hoàn tiền; đơn được huỷ, không tính là không đến.",
    result: "Khách tới mà không được nhận phòng: đơn được huỷ, không tính là không đến.",
  },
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

/**
 * A dispute as everyone reads it: what the customer said, the hotel's side, their files (each side sees its own, the
 * manager both), what they added when asked, and the decision. `canSupplement` shows the form to the side StayReco
 * asked for more evidence (the hotel's owner; the customer always).
 */
export function DisputeSummary({
  dispute,
  viewer,
  canSupplement = viewer === "customer",
}: {
  dispute: BookingDispute;
  viewer: "customer" | "hotel" | "manager";
  canSupplement?: boolean;
}) {
  const status = disputeStatusLabels[dispute.status];
  const filesOf = (side: DisputeSide) => dispute.evidence.filter((e) => e.side === side && !e.supplement);
  const request = dispute.evidenceRequest;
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
      <EvidenceList bookingId={dispute.bookingId} files={filesOf("CUSTOMER")} />
      <Supplements
        dispute={dispute}
        side="CUSTOMER"
        title={viewer === "customer" ? "Bạn đã bổ sung theo yêu cầu" : "Khách bổ sung theo yêu cầu"}
      />
      <Block title="Giải trình của khách sạn">
        {dispute.hotelResponse ?? <span className="text-muted-foreground">Chưa có.</span>}
      </Block>
      <EvidenceList bookingId={dispute.bookingId} files={filesOf("HOTEL")} />
      <Supplements dispute={dispute} side="HOTEL" title="Khách sạn bổ sung theo yêu cầu" />
      {viewer === "manager" && request && (
        <p className="rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-900">
          Đang chờ {request.from === "CUSTOMER" ? "khách" : "khách sạn"} bổ sung bằng chứng, hạn{" "}
          {new Date(request.dueAt).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })}
          : {request.note}
        </p>
      )}
      {viewer !== "manager" && canSupplement && (
        <SupplementForm dispute={dispute} side={viewer === "customer" ? "CUSTOMER" : "HOTEL"} />
      )}
      {dispute.status === "OPEN" ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {viewer !== "manager" && (
            <strong>
              StayReco sẽ phân xử trước{" "}
              {new Date(dispute.decideBy).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}.{" "}
            </strong>
          )}
          {viewer === "hotel"
            ? "Tiền của đơn này được giữ lại, chưa chuyển sang số dư có thể rút, cho tới khi StayReco phân xử."
            : viewer === "manager"
              ? "Tiền của đơn đang được giữ lại, chưa quyết toán cho khách sạn, cho tới khi bạn phân xử."
              : "Tiền của đơn được giữ lại cho tới khi StayReco phân xử. Bạn sẽ nhận thông báo khi có kết quả."}
        </p>
      ) : (
        <Block title="Kết quả phân xử">
          {dispute.outcome && <strong>{disputeOutcomeLabels[dispute.outcome].result} </strong>}
          {dispute.status === "RESOLVED_FOR_CUSTOMER" && dispute.refundAmount !== null && (
            <strong>Hoàn {money(dispute.refundAmount)} vào ví StayReco của khách. </strong>
          )}
          {dispute.resolutionNote}
        </Block>
      )}
    </div>
  );
}

/** "HH:mm dd/MM/yyyy" in Vietnam, the stamp the backend writes in front of each supplement. */
const stampOf = (iso: string) =>
  new Date(iso).toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

/**
 * What one side sent when StayReco asked for more, apart from what came with the report or the answer: one block per
 * time it was asked, with its note and its files (matched by the time they were sent).
 */
export function Supplements({ dispute, side, title }: { dispute: BookingDispute; side: DisputeSide; title: string }) {
  const text = side === "CUSTOMER" ? dispute.customerAddendum : dispute.hotelAddendum;
  const files = dispute.evidence.filter((e) => e.side === side && e.supplement);
  if (!text && !files.length) return null;

  const rounds = (text ?? "")
    .split(/\n\n(?=\[)/)
    .filter(Boolean)
    .map((entry) => {
      const match = /^\[([^\]]+)\] ([\s\S]*)$/.exec(entry);
      return { at: match?.[1] ?? null, note: match?.[2] ?? entry };
    });
  const matched = new Set<string>();
  const groups = rounds.map((round) => {
    const own = files.filter((f) => f.attachedAt && round.at && stampOf(f.attachedAt) === round.at);
    own.forEach((f) => matched.add(f.id));
    return { ...round, files: own };
  });
  const rest = files.filter((f) => !matched.has(f.id));
  if (rest.length) groups.push({ at: null, note: "", files: rest });

  return (
    <div className="space-y-2 rounded-lg border border-sky-200 bg-sky-50/50 p-3">
      <p className="text-xs font-semibold uppercase text-sky-900">{title}</p>
      {groups.map((group, index) => (
        <div key={`${group.at}-${index}`} className={cn("space-y-1.5", index > 0 && "border-t border-sky-100 pt-2")}>
          {group.at && <p className="text-xs font-semibold text-sky-800">Lần {index + 1} · gửi lúc {group.at}</p>}
          {group.note && <p className="whitespace-pre-line text-sm text-foreground">{group.note}</p>}
          <EvidenceList bookingId={dispute.bookingId} files={group.files} />
        </div>
      ))}
    </div>
  );
}
