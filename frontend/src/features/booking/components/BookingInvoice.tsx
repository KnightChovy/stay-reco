"use client";

import { useState } from "react";
import { ChevronDown, ReceiptText } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Booking, BookingAddOn } from "@stayreco/shared";
import { cn } from "@/lib/utils";
import { formatDate, formatDateTime, formatMoney } from "@/features/stays/lib/format";
import { addOnTimingLabels, paymentMethodLabels } from "../lib/booking-labels";

function Row({
  label,
  value,
  hint,
  tone = "default",
  strong = false,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "default" | "minus" | "muted";
  strong?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <span className={cn("block", strong ? "font-semibold text-foreground" : "text-muted-foreground")}>{label}</span>
        {hint && <span className="block text-[11px] text-muted-foreground">{hint}</span>}
      </div>
      <span
        className={cn(
          "shrink-0 font-mono",
          tone === "minus" && "text-emerald-700",
          tone === "muted" && "text-muted-foreground",
          tone === "default" && "text-foreground",
          strong && "font-bold",
        )}
      >
        {value}
      </span>
    </div>
  );
}

function AddOnLines({ lines }: { lines: BookingAddOn[] }) {
  const { t } = useTranslation("booking");
  return (
    <>
      {lines.map((line) => (
        <Row
          key={line.id}
          label={`${line.name} × ${line.quantity}`}
          hint={t("invoice.addOnHint", { timing: addOnTimingLabels[line.timing].label, price: formatMoney(line.unitPrice) })}
          value={formatMoney(line.amount)}
        />
      ))}
    </>
  );
}

/**
 * The invoice of a booking (`Booking.invoice`, docs/api/customer.md): rooms, prepaid add-ons, the discount, the points,
 * the total charged, then what the front desk still collects. Every figure comes from the backend.
 */
export function BookingInvoice({ booking, className }: { booking: Booking; className?: string }) {
  const { t } = useTranslation("booking");
  const [showNights, setShowNights] = useState(false);
  const { invoice } = booking;
  const prepaid = booking.addOns.filter((line) => line.payment === "PREPAID");
  const atDesk = booking.addOns.filter((line) => line.payment === "FRONT_DESK");
  const roomsAmount = invoice.subtotal - invoice.addOnsTotal;
  const lateFee = booking.lateCheckout?.fee ?? 0;
  const paid = booking.paidAt !== null;

  return (
    <div className={cn("space-y-4 text-xs", className)}>
      <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-3">
        <Row label={t("invoice.number")} value={invoice.number} strong />
        <Row label={t("invoice.method")} value={paymentMethodLabels[invoice.paymentMethod]} />
        <Row label={t("invoice.paidAt")} value={paid ? formatDateTime(booking.paidAt) : t("invoice.unpaid")} />
        <Row label={t("invoice.bookedAt")} value={formatDateTime(booking.createdAt)} />
      </div>

      <div className="space-y-2">
        <div>
          <Row
            label={t("invoice.rooms", { rooms: booking.rooms, nights: booking.nights })}
            value={formatMoney(roomsAmount)}
          />
          {booking.nightlyPrices.length > 0 && (
            <button
              type="button"
              onClick={() => setShowNights((open) => !open)}
              className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-primary"
              aria-expanded={showNights}
            >
              {showNights ? t("invoice.hideNights") : t("invoice.showNights")}
              <ChevronDown className={cn("size-3 transition-transform", showNights && "rotate-180")} />
            </button>
          )}
          {showNights && (
            <div className="mt-2 space-y-1 border-l-2 border-border pl-3">
              {booking.nightlyPrices.map((night) => (
                <Row key={night.date} label={t("invoice.night", { date: formatDate(night.date) })} value={formatMoney(night.price)} tone="muted" />
              ))}
            </div>
          )}
        </div>

        {prepaid.length > 0 && (
          <div className="space-y-2 border-t border-dashed border-border pt-2">
            <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{t("invoice.prepaidAddOns")}</p>
            <AddOnLines lines={prepaid} />
          </div>
        )}

        <div className="space-y-2 border-t border-border pt-2">
          <Row label={t("invoice.subtotal")} value={formatMoney(invoice.subtotal)} />
          {/* Stacked: the hotel's promotion off the rooms, then the code off what it left. */}
          {invoice.promotion && (
            <Row
              label={t("invoice.promotion")}
              hint={invoice.promotion.name}
              value={`−${formatMoney(invoice.promotion.amount)}`}
              tone="minus"
            />
          )}
          {invoice.voucher && (
            <Row
              label={t("invoice.voucher")}
              hint={invoice.voucher.code ? t("invoice.discountCode", { name: invoice.voucher.name, code: invoice.voucher.code }) : invoice.voucher.name}
              value={`−${formatMoney(invoice.voucher.amount)}`}
              tone="minus"
            />
          )}
          {invoice.points && (
            <Row
              label={t("invoice.points")}
              hint={t("invoice.pointsUsed", { points: invoice.points.used.toLocaleString("vi-VN") })}
              value={`−${formatMoney(invoice.points.amount)}`}
              tone="minus"
            />
          )}
          <Row
            label={t("invoice.tax")}
            hint={invoice.tax === 0 ? t("invoice.taxIncluded") : undefined}
            value={formatMoney(invoice.tax)}
            tone="muted"
          />
        </div>

        <div className="flex items-center justify-between rounded-lg bg-primary/5 px-3 py-2.5">
          <span className="text-sm font-bold text-foreground">{paid ? t("invoice.paid") : t("invoice.totalDue")}</span>
          <span className="font-mono text-base font-bold text-primary">{formatMoney(invoice.total)}</span>
        </div>
        {(invoice.promotion || invoice.voucher || invoice.points) && invoice.addOnsTotal > 0 && (
          <p className="text-[11px] text-muted-foreground">{t("invoice.discountNote")}</p>
        )}
      </div>

      {(atDesk.length > 0 || lateFee > 0) && (
        <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/70 p-3">
          <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-amber-900">
            <ReceiptText className="size-3.5" /> {t("invoice.atDesk")}
          </p>
          <AddOnLines lines={atDesk} />
          {lateFee > 0 && (
            <Row
              label={t("invoice.lateFee")}
              hint={booking.lateCheckout ? t("invoice.minutesLate", { count: booking.lateCheckout.minutesLate }) : undefined}
              value={formatMoney(lateFee)}
            />
          )}
          <div className="border-t border-amber-200 pt-2">
            <Row label={t("invoice.atDeskTotal")} value={formatMoney(invoice.frontDeskDue + lateFee)} strong />
          </div>
        </div>
      )}

      {booking.refund && (
        <Row
          label={t("invoice.refund")}
          hint={booking.refund.status === "REFUND_PENDING" ? t("invoice.refundPending") : undefined}
          value={formatMoney(booking.refund.amount)}
          strong
        />
      )}
    </div>
  );
}
