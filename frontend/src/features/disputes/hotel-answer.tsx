"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Clock, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { DISPUTE_LIMITS, type BookingDispute } from "@stayreco/shared";
import { useNotice } from "@/components/common/NoticeProvider";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import i18n from "@/i18n";
import { getApiErrorCode, getApiErrorMessage } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import * as disputesService from "@/services/disputes.service";
import { EvidenceHints, EvidencePicker, type PickedFile } from "./evidence";
import { disputeKeys } from "./keys";

/** When the hotel's answer is due: `answerHours` after the customer reported (money-rules §7.4). */
export function answerDueAt(dispute: BookingDispute) {
  return new Date(Date.parse(dispute.createdAt) + DISPUTE_LIMITS.answerHours * 3_600_000);
}

/** What a 403 means on the hotel's dispute routes: the account lacks the REFUND permission. */
export function disputeErrorMessage(error: unknown, fallback: string) {
  return getApiErrorCode(error) === "FORBIDDEN"
    ? i18n.t("disputes:evidence.noPermission")
    : getApiErrorMessage(error, fallback);
}

const vietnamParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Ho_Chi_Minh",
  hour: "2-digit",
  minute: "2-digit",
  day: "2-digit",
  month: "2-digit",
  hourCycle: "h23",
});

/** "15:02 07/12" in Vietnam time, whatever the browser's locale writes. */
function stamp(date: Date) {
  const part = Object.fromEntries(vietnamParts.formatToParts(date).map((p) => [p.type, p.value]));
  return `${part.hour}:${part.minute} ${part.day}/${part.month}`;
}

/** "3 giờ" / "40 phút": how long is left before `due`. */
function timeLeft(due: Date, now: number) {
  const minutes = Math.max(1, Math.floor((due.getTime() - now) / 60_000));
  return minutes >= 60
    ? i18n.t("disputes:answer.hours", { count: Math.floor(minutes / 60) })
    : i18n.t("disputes:answer.minutes", { count: minutes });
}

/** The answer's deadline, red once past it. */
export function AnswerDeadline({ dispute, className }: { dispute: BookingDispute; className?: string }) {
  const { t } = useTranslation("disputes");
  // Read once per render: the panel re-renders whenever the dispute is refetched.
  const [now] = useState(() => Date.now());
  const due = answerDueAt(dispute);
  const overdue = due.getTime() <= now;
  return (
    <p
      className={cn(
        "flex items-start gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold",
        overdue ? "bg-danger-soft text-danger" : "bg-warning-soft text-warning",
        className,
      )}
    >
      <Clock className="mt-px size-3.5 shrink-0" aria-hidden />
      {overdue
        ? t("answer.overdue", { time: stamp(due) })
        : t("answer.deadline", { time: stamp(due), left: timeLeft(due, now) })}
    </p>
  );
}

/**
 * The hotel's one answer to an open dispute (`POST /bookings/:id/dispute/respond`): the owner or staff with REFUND.
 * Staff permissions are not in `/me/hotels`, so a staff account without REFUND learns it from the 403.
 */
export function HotelDisputeAnswer({ dispute }: { dispute: BookingDispute }) {
  const { t } = useTranslation("disputes");
  const queryClient = useQueryClient();
  const [response, setResponse] = useState("");
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const { showNotice } = useNotice();
  const answer = useMutation({
    mutationFn: () =>
      disputesService.respondDispute(dispute.bookingId, {
        response: response.trim(),
        ...(files.length ? { evidence: files.map((f) => f.id) } : {}),
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(disputeKeys.ofBooking(dispute.bookingId), updated);
      void queryClient.invalidateQueries({ queryKey: disputeKeys.all });
      showNotice(t("answer.sent"));
    },
    onError: (err) => setError(disputeErrorMessage(err, t("answer.sendFailed"))),
  });
  if (dispute.status !== "OPEN" || dispute.hotelResponse !== null) return null;

  return (
    <div className="space-y-3 rounded-xl border border-border bg-muted/50 p-4">
      <AnswerDeadline dispute={dispute} />
      <label className="block space-y-1.5">
        <span className="text-sm font-semibold text-foreground">
          {t("answer.label")} <span className="text-danger">*</span>
        </span>
        <Textarea
          value={response}
          onChange={(event) => setResponse(event.target.value)}
          maxLength={DISPUTE_LIMITS.textMax}
          rows={3}
          placeholder={t("answer.placeholder")}
          className="bg-card"
        />
      </label>
      <EvidenceHints reason={dispute.reason} side="HOTEL" />
      <EvidencePicker value={files} onChange={setFiles} />
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end">
        <Button
          disabled={answer.isPending}
          className="gap-1.5"
          onClick={() => {
            setError(null);
            if (response.trim().length < 10) return setError(t("answer.tooShort"));
            answer.mutate();
          }}
        >
          {answer.isPending && <Loader2 className="size-4 animate-spin" />} {t("answer.submit")}
        </Button>
      </div>
    </div>
  );
}
