"use client";

import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Scale } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  DISPUTE_LIMITS,
  type Booking,
  type BookingDispute,
  type DisputeOutcome,
  type DisputeReason,
  type DisputeSide,
  type DisputeStatus,
} from "@stayreco/shared";
import i18n from "@/i18n";
import { cn } from "@/lib/utils";
import * as disputesService from "@/services/disputes.service";
import { EvidenceList, SupplementForm } from "./evidence";
export { evidenceHints, EvidenceHints, EvidenceList, EvidencePicker, type PickedFile } from "./evidence";
export { AnswerDeadline, answerDueAt, HotelDisputeAnswer } from "./hotel-answer";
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

const REASONS: DisputeReason[] = ["NO_ROOM", "WRONG_NO_SHOW", "REFUND_REFUSED", "OTHER"];
const OUTCOMES: DisputeOutcome[] = ["STAYED", "TURNED_AWAY"];

/** Read at call time so the labels follow the current language. */
export function disputeReasonLabels(): Record<DisputeReason, { label: string; hint: string }> {
  return Object.fromEntries(
    REASONS.map((reason) => [
      reason,
      { label: i18n.t(`disputes:reasons.${reason}.label`), hint: i18n.t(`disputes:reasons.${reason}.hint`) },
    ]),
  ) as Record<DisputeReason, { label: string; hint: string }>;
}

/** How a no-show the customer won ended (money-rules §7.4). */
export function disputeOutcomeLabels(): Record<DisputeOutcome, { label: string; hint: string; result: string }> {
  return Object.fromEntries(
    OUTCOMES.map((outcome) => [
      outcome,
      {
        label: i18n.t(`disputes:outcomes.${outcome}.label`),
        hint: i18n.t(`disputes:outcomes.${outcome}.hint`),
        result: i18n.t(`disputes:outcomes.${outcome}.result`),
      },
    ]),
  ) as Record<DisputeOutcome, { label: string; hint: string; result: string }>;
}

const STATUS_CLASSES: Record<DisputeStatus, string> = {
  OPEN: "bg-amber-50 text-amber-800 border-amber-200",
  RESOLVED_FOR_CUSTOMER: "bg-emerald-50 text-emerald-800 border-emerald-200",
  RESOLVED_FOR_HOTEL: "bg-slate-100 text-slate-700 border-slate-200",
};

export function disputeStatusLabels(): Record<DisputeStatus, { label: string; className: string }> {
  return Object.fromEntries(
    (Object.keys(STATUS_CLASSES) as DisputeStatus[]).map((status) => [
      status,
      { label: i18n.t(`disputes:statuses.${status}`), className: STATUS_CLASSES[status] },
    ]),
  ) as Record<DisputeStatus, { label: string; className: string }>;
}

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
 * asked for more evidence (the hotel's owner or staff; staff without REFUND get a 403 that says so; the customer always).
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
  const { t } = useTranslation("disputes");
  const dateLocale = i18n.language === "en" ? "en-US" : "vi-VN";
  const status = disputeStatusLabels()[dispute.status];
  const filesOf = (side: DisputeSide) => dispute.evidence.filter((e) => e.side === side && !e.supplement);
  const request = dispute.evidenceRequest;
  const Icon = dispute.status === "OPEN" ? AlertTriangle : dispute.status === "RESOLVED_FOR_CUSTOMER" ? CheckCircle2 : Scale;
  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-bold text-foreground">
          <Icon className="size-4 text-primary" aria-hidden />
          {viewer === "customer" ? t("summary.youReported") : t("summary.guestReported")}: {disputeReasonLabels()[dispute.reason].label}
        </p>
        <span className={cn("rounded-full border px-2.5 py-0.5 text-xs font-semibold", status.className)}>{status.label}</span>
      </div>
      <Block title={viewer === "customer" ? t("summary.youWrote") : t("summary.guestWrote")}>{dispute.description}</Block>
      <EvidenceList bookingId={dispute.bookingId} files={filesOf("CUSTOMER")} />
      <Supplements
        dispute={dispute}
        side="CUSTOMER"
        title={viewer === "customer" ? t("summary.youSupplemented") : t("summary.guestSupplemented")}
      />
      <Block title={t("summary.hotelResponse")}>
        {dispute.hotelResponse ?? <span className="text-muted-foreground">{t("summary.none")}</span>}
      </Block>
      <EvidenceList bookingId={dispute.bookingId} files={filesOf("HOTEL")} />
      <Supplements dispute={dispute} side="HOTEL" title={t("summary.hotelSupplemented")} />
      {viewer === "manager" && request && (
        <p className="rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-900">
          {t(request.from === "CUSTOMER" ? "summary.waitingGuest" : "summary.waitingHotel", {
            time: new Date(request.dueAt).toLocaleString(dateLocale, { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" }),
          })}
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
              {t("summary.decideBy", {
                date: new Date(dispute.decideBy).toLocaleDateString(dateLocale, { timeZone: "Asia/Ho_Chi_Minh" }),
              })}{" "}
            </strong>
          )}
          {viewer === "hotel"
            ? t("summary.heldHotel")
            : viewer === "manager"
              ? t("summary.heldManager")
              : t("summary.heldCustomer")}
        </p>
      ) : (
        <Block title={t("summary.result")}>
          {dispute.outcome && <strong>{disputeOutcomeLabels()[dispute.outcome].result} </strong>}
          {dispute.status === "RESOLVED_FOR_CUSTOMER" && dispute.refundAmount !== null && (
            <strong>{t("summary.refunded", { amount: money(dispute.refundAmount) })} </strong>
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
  const { t } = useTranslation("disputes");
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
          {group.at && <p className="text-xs font-semibold text-sky-800">{t("summary.round", { index: index + 1, at: group.at })}</p>}
          {group.note && <p className="whitespace-pre-line text-sm text-foreground">{group.note}</p>}
          <EvidenceList bookingId={dispute.bookingId} files={group.files} />
        </div>
      ))}
    </div>
  );
}
