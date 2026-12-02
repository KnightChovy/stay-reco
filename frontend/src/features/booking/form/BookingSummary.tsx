"use client";

import Image from "next/image";
import { CalendarDays, Loader2, MapPin, RefreshCw } from "lucide-react";
import type { AddOnLineInput, DiscountQuote, HotelAddOn } from "@stayreco/shared";

type NightlyPrice = { date: string; price: number };
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { getApiErrorMessage } from "@/lib/api-error";
import { formatDate, formatMoney, formatWeekday } from "@/features/stays/lib/format";
import { formatPoints } from "@/features/account/lib/rewards-labels";

type Props = {
  image: string;
  hotelName: string;
  hotelAddress: string;
  /** Each room type booked: its rooms, free rooms and the price of one room per night (room type listing). */
  lines: { name: string; rooms: number; available: number; nightlyPrices: NightlyPrice[] }[];
  checkIn: string;
  checkOut: string;
  nights: number;
  guests: number;
  /** Rooms over every room type. */
  rooms: number;
  quote: DiscountQuote | undefined;
  /** True while a new quote is on its way: the figures shown belong to the previous inputs. */
  requoting: boolean;
  quoteError: unknown;
  onRetryQuote: () => void;
  addOnLines: AddOnLineInput[];
  addOns: HotelAddOn[];
};

function Line({
  label,
  hint,
  value,
  tone = "default",
}: {
  label: string;
  hint?: string;
  value: string;
  tone?: "default" | "minus" | "muted";
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="min-w-0">
        <span className={cn("block", tone === "muted" ? "text-muted-foreground" : "text-foreground")}>{label}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
      <span
        className={cn(
          "shrink-0 font-semibold whitespace-nowrap",
          tone === "minus" && "text-emerald-700",
          tone === "muted" && "font-normal text-muted-foreground",
        )}
      >
        {value}
      </span>
    </div>
  );
}

/**
 * The trip and its price, every figure from the backend's discount quote: rooms, add-ons, the discount, the points
 * and the total. While a new quote loads the old figures fade so nobody reads a stale total as the final one.
 */
export function BookingSummary(props: Props) {
  const { t } = useTranslation("booking");
  const { quote, requoting } = props;
  const saving = (quote?.promotion?.amount ?? 0) + (quote?.voucher?.amount ?? 0) + (quote?.points?.amount ?? 0);

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-md">
      <div className="border-b border-border bg-muted/60 p-5">
        <h2 className="text-base font-bold tracking-tight text-foreground">{t("summary.title")}</h2>
        <p className="text-xs text-muted-foreground">{t("summary.taxIncluded")}</p>
      </div>

      <div className="space-y-4 p-5 text-sm">
        <div className="flex items-start gap-3">
          <div className="relative size-20 shrink-0 overflow-hidden rounded-lg bg-muted">
            <Image src={props.image} alt={props.hotelName} fill sizes="80px" className="object-cover" />
          </div>
          <div className="min-w-0">
            <p className="line-clamp-2 font-bold text-foreground">{props.hotelName}</p>
            <p className="mt-0.5 flex items-start gap-1 text-xs text-muted-foreground">
              <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span className="line-clamp-2">{props.hotelAddress}</span>
            </p>
            <p className="mt-1 text-xs font-semibold text-primary">
              {props.lines.map((line) => `${line.rooms} × ${line.name}`).join(", ")}
            </p>
          </div>
        </div>

        <div className="overflow-hidden rounded-lg border border-border">
          <div className="grid grid-cols-2 divide-x divide-border bg-muted/40">
            <div className="p-3">
              <span className="block text-xs text-muted-foreground">{t("voucherQr.checkIn")}</span>
              <span className="block font-bold text-foreground">{formatDate(props.checkIn)}</span>
              <span className="text-xs capitalize text-muted-foreground">{formatWeekday(props.checkIn)}</span>
            </div>
            <div className="p-3">
              <span className="block text-xs text-muted-foreground">{t("voucherQr.checkOut")}</span>
              <span className="block font-bold text-foreground">{formatDate(props.checkOut)}</span>
              <span className="text-xs capitalize text-muted-foreground">{formatWeekday(props.checkOut)}</span>
            </div>
          </div>
          <p className="flex items-center gap-1.5 border-t border-border px-3 py-2 text-xs text-muted-foreground">
            <CalendarDays className="size-3.5 text-primary" aria-hidden />
            {t("summary.stay", { nights: props.nights, guests: props.guests, rooms: props.rooms })}
            {props.lines.length === 1 && (
              <span className="ml-auto font-semibold text-emerald-700">{t("summary.available", { count: props.lines[0].available })}</span>
            )}
          </p>
        </div>

        <div className={cn("space-y-2 transition-opacity", requoting && "opacity-60")} aria-busy={requoting}>
          <details className="group">
            <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-3">
              <span className="text-foreground">
                {t("invoice.rooms", { rooms: props.rooms, nights: props.nights })}
                <span className="block text-xs text-primary group-open:hidden">{t("invoice.showNights")}</span>
              </span>
              <span className="font-semibold">{quote ? formatMoney(quote.subtotal) : "—"}</span>
            </summary>
            <div className="mt-1 space-y-2 border-l-2 border-border pl-3 text-xs">
              {props.lines.map((line) => (
                <div key={line.name} className="space-y-1">
                  {props.lines.length > 1 && (
                    <Line
                      label={`${line.rooms} × ${line.name}`}
                      value={formatMoney(line.nightlyPrices.reduce((n, night) => n + night.price, 0) * line.rooms)}
                    />
                  )}
                  {line.nightlyPrices.map((night) => (
                    <Line
                      key={night.date}
                      label={t("summary.night", { date: formatDate(night.date) })}
                      value={t("summary.perRoom", { price: formatMoney(night.price) })}
                      tone="muted"
                    />
                  ))}
                </div>
              ))}
            </div>
          </details>

          {/* Stacked (docs/api/promotions.md): the hotel's promotion off the rooms, then the code off what it left. */}
          {quote?.promotion && (
            <Line
              label={t("summary.hotelPromotion")}
              hint={quote.promotion.name}
              value={`−${formatMoney(quote.promotion.amount)}`}
              tone="minus"
            />
          )}
          {quote?.voucher && (
            <Line
              label={t("invoice.voucher")}
              hint={quote.voucher.code ? t("invoice.discountCode", { name: quote.voucher.name, code: quote.voucher.code }) : quote.voucher.name}
              value={`−${formatMoney(quote.voucher.amount)}`}
              tone="minus"
            />
          )}
          {quote?.points && quote.points.amount > 0 && (
            <Line
              label={t("invoice.points")}
              hint={formatPoints(quote.points.pointsUsed)}
              value={`−${formatMoney(quote.points.amount)}`}
              tone="minus"
            />
          )}

          {props.addOnLines.length > 0 && (
            <div className="space-y-1.5 border-t border-dashed border-border pt-2">
              {props.addOnLines.map((line) => {
                const addOn = props.addOns.find((item) => item.id === line.addOnId);
                return (
                  <Line
                    key={line.addOnId}
                    label={`${addOn?.name ?? t("frontDesk.service")} × ${line.quantity}`}
                    value={t("summary.perTime", { price: formatMoney(addOn?.price) })}
                    tone="muted"
                  />
                );
              })}
              <Line label={t("summary.addOns")} value={quote ? `+${formatMoney(quote.addOnsTotal)}` : "—"} />
            </div>
          )}

          <div className="flex items-baseline justify-between gap-3 border-t border-border pt-3">
            <span className="flex items-center gap-1.5 font-bold text-foreground">
              {t("summary.total")}
              {requoting && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label={t("summary.requoting")} />}
            </span>
            <span className="text-2xl font-bold text-primary">{quote ? formatMoney(quote.expectedTotal) : "—"}</span>
          </div>
          {saving > 0 && (
            <p className="text-right text-xs font-semibold text-emerald-700">{t("summary.saving", { amount: formatMoney(saving) })}</p>
          )}
          {props.quoteError && !quote ? (
            <div role="alert" className="flex items-center justify-between gap-2 rounded-lg bg-red-50 p-3 text-xs text-red-700">
              {getApiErrorMessage(props.quoteError, t("summary.quoteFailed"))}
              <button
                type="button"
                onClick={props.onRetryQuote}
                className="inline-flex min-h-10 shrink-0 items-center gap-1 font-semibold underline"
              >
                <RefreshCw className="size-3.5" /> {t("summary.retry")}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
