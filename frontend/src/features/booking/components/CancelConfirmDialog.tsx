"use client";

import { AlertTriangle, BadgeCheck, CircleDollarSign, Loader2, type LucideIcon } from "lucide-react";
import type { Booking, CancellationQuote } from "@stayreco/shared";
import { useTranslation } from "react-i18next";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { formatDateTime, formatMoney } from "@/features/stays/lib/format";

type CancelCase = "FREE" | "PARTIAL" | "NO_REFUND";

/** The three outcomes the quote can describe; the backend has already fixed the fee and the refund. */
export function cancelCaseOf(quote: CancellationQuote): CancelCase {
  if (quote.refund <= 0) return "NO_REFUND";
  return quote.fee > 0 ? "PARTIAL" : "FREE";
}

const CASES: Record<CancelCase, { titleKey: string; icon: LucideIcon; tone: string }> = {
  FREE: { titleKey: "cancel.titleFree", icon: BadgeCheck, tone: "border-emerald-200 bg-emerald-50 text-emerald-900" },
  PARTIAL: { titleKey: "cancel.titlePartial", icon: CircleDollarSign, tone: "border-amber-200 bg-amber-50 text-amber-900" },
  NO_REFUND: { titleKey: "cancel.titleNoRefund", icon: AlertTriangle, tone: "border-red-200 bg-red-50 text-red-900" },
};

/**
 * The last step before cancelling (feedback B1): say plainly which case the customer is in (free, with a fee, or no
 * refund at all), what happens to the rooms, and when the money arrives, then ask once more.
 */
export function CancelConfirmDialog({
  open,
  onOpenChange,
  booking,
  quote,
  pending,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  booking: Booking;
  quote: CancellationQuote;
  pending: boolean;
  onConfirm: () => void;
}) {
  const { t } = useTranslation("booking");
  const kind = cancelCaseOf(quote);
  const { titleKey, icon: Icon, tone } = CASES[kind];
  const title = t(titleKey);
  const addOns = booking.invoice.addOnsTotal;

  const points: string[] = [];
  if (kind === "FREE") {
    points.push(
      quote.freeUntil
        ? t("cancel.freeBefore", { date: formatDateTime(quote.freeUntil) })
        : t("cancel.noFee"),
    );
  }
  if (kind === "PARTIAL") {
    points.push(
      quote.freeUntil
        ? t("cancel.freePassed", { date: formatDateTime(quote.freeUntil) })
        : t("cancel.noFreeWindow"),
      t("cancel.feeLine", { percent: quote.feePercent, fee: formatMoney(quote.fee) }),
    );
  }
  if (kind === "NO_REFUND") {
    points.push(
      quote.freeUntil
        ? t("cancel.freePassedFee", { date: formatDateTime(quote.freeUntil), percent: quote.feePercent })
        : t("cancel.noFreeWindowFee", { percent: quote.feePercent }),
      t("cancel.nothingBack", { amount: formatMoney(quote.paid) }),
      t("cancel.immediate"),
    );
  } else {
    points.push(
      t("cancel.refundLine", { amount: formatMoney(quote.refund) }),
      t("cancel.hotelApproves"),
      t("cancel.autoApprove"),
    );
  }
  if (addOns > 0 && kind !== "FREE") {
    points.push(t("cancel.addOnsRefunded", { amount: formatMoney(addOns) }));
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertDialogContent className="data-[size=default]:sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("cancel.dialogTitle", { code: booking.code })}</AlertDialogTitle>
          <AlertDialogDescription>{t("cancel.dialogDescription")}</AlertDialogDescription>
        </AlertDialogHeader>

        <div className={cn("space-y-2 rounded-lg border p-3 text-xs", tone)}>
          <p className="flex items-center gap-1.5 text-sm font-bold">
            <Icon className="size-4 shrink-0" /> {title}
          </p>
          <ul className="list-disc space-y-1 pl-5 leading-relaxed">
            {points.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center text-xs">
          <div className="rounded-lg bg-muted p-2">
            <span className="block text-xs text-muted-foreground">{t("cancel.paid")}</span>
            <strong>{formatMoney(quote.paid)}</strong>
          </div>
          <div className="rounded-lg bg-muted p-2">
            <span className="block text-xs text-muted-foreground">{t("cancel.fee")}</span>
            <strong>{formatMoney(quote.fee)}</strong>
          </div>
          <div className="rounded-lg bg-muted p-2">
            <span className="block text-xs text-muted-foreground">{t("cancel.refund")}</span>
            <strong>{formatMoney(quote.refund)}</strong>
          </div>
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>{t("cancel.back")}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={pending} onClick={onConfirm}>
            {pending && <Loader2 className="size-4 animate-spin" />}
            {kind === "NO_REFUND" ? t("cancel.confirmNoRefund") : t("cancel.confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
