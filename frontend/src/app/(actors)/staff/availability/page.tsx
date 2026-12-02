"use client";

import { useState } from "react";
import { format } from "date-fns";
import { enUS, vi } from "date-fns/locale";
import { useTranslation } from "react-i18next";
import { CalendarRange, ChevronLeft, ChevronRight, Tags } from "lucide-react";
import type { AvailabilityDay } from "@stayreco/shared";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/StateViews";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { addDays, dateInput } from "@/features/stays/lib/params";
import {
  useAvailability,
  useNightlyPrices,
  usePricingRules,
  useRoomTypes,
} from "@/features/staff/api/staff-queries";
import { useStaffHotel } from "@/features/staff/components/StaffHotelProvider";
import {
  adjustmentLabel,
  dayOfWeekLabels,
  formatCalendarDate,
  formatMoney,
  priceRuleTypeLabels,
} from "@/features/staff/lib/labels";

const DAYS = 14;

const compactMoneyVi = new Intl.NumberFormat("vi-VN", { notation: "compact", maximumFractionDigits: 1 });
const compactMoneyEn = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

/**
 * Read-only view for the front desk (answering a guest on the phone): rooms still on sale per night
 * (`GET /hotels/:id/availability`), the nightly price a guest booking today pays (the search price engine) and the
 * pricing rules behind it (`GET /hotels/:id/pricing-rules`). Only the partner changes them.
 */
export default function StaffAvailabilityPage() {
  const { t, i18n } = useTranslation("staff");
  const isEn = i18n.language.startsWith("en");
  const compactMoney = isEn ? compactMoneyEn : compactMoneyVi;
  const { hotel, isLoading: hotelLoading } = useStaffHotel();
  const hotelId = hotel?.summary.id;
  const today = dateInput(0);
  const [from, setFrom] = useState(today);
  const to = addDays(from, DAYS - 1);
  const dates = Array.from({ length: DAYS }, (_, index) => addDays(from, index));

  const roomTypes = useRoomTypes(hotelId);
  const availability = useAvailability(hotelId, { from, to });
  const types = roomTypes.data ?? [];
  // The listing takes a check-out date: the night of `to` ends the next morning.
  const prices = useNightlyPrices(
    types.map((type) => type.id),
    from,
    addDays(to, 1),
  );
  const rules = usePricingRules(hotelId);

  const cellOf = (roomTypeId: string, date: string): AvailabilityDay | undefined =>
    availability.data?.find((day) => day.roomTypeId === roomTypeId && day.date === date);
  const loading = hotelLoading || roomTypes.isLoading || availability.isLoading;
  const error = roomTypes.error ?? availability.error;
  const activeRules = (rules.data ?? []).filter((rule) => rule.isActive && rule.ruleType !== "BASE");
  const typeName = (id: string) => types.find((type) => type.id === id)?.name ?? "—";

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-foreground">
            <CalendarRange className="size-6 text-primary" aria-hidden /> {t("availability.title")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("availability.subtitle")}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            className="size-10"
            onClick={() => setFrom((value) => (addDays(value, -7) < today ? today : addDays(value, -7)))}
            disabled={from <= today}
            aria-label={t("availability.prevWeek")}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <span className="min-w-40 whitespace-nowrap text-center text-sm font-semibold text-foreground">
            {formatCalendarDate(from)} – {formatCalendarDate(to)}
          </span>
          <Button
            variant="outline"
            size="icon"
            className="size-10"
            onClick={() => setFrom((value) => addDays(value, 7))}
            aria-label={t("availability.nextWeek")}
          >
            <ChevronRight className="size-4" />
          </Button>
          {from !== today && (
            <Button variant="ghost" className="h-10 whitespace-nowrap" onClick={() => setFrom(today)}>
              {t("availability.today")}
            </Button>
          )}
        </div>
      </div>

      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label={t("availability.legend.label")}>
        <li className="flex items-center gap-1.5"><span className="size-3 rounded bg-emerald-100 ring-1 ring-emerald-300" aria-hidden /> {t("availability.legend.plenty")}</li>
        <li className="flex items-center gap-1.5"><span className="size-3 rounded bg-amber-100 ring-1 ring-amber-300" aria-hidden /> {t("availability.legend.few")}</li>
        <li className="flex items-center gap-1.5"><span className="size-3 rounded bg-red-100 ring-1 ring-red-300" aria-hidden /> {t("availability.legend.soldOut")}</li>
        <li>{t("availability.legend.price")}</li>
      </ul>

      {error ? (
        <ErrorState
          title={t("availability.loadError")}
          error={error}
          onRetry={() => {
            void roomTypes.refetch();
            void availability.refetch();
          }}
        />
      ) : loading ? (
        <LoadingState rows={3} label={t("availability.loading")} />
      ) : types.length === 0 ? (
        <EmptyState icon={CalendarRange} title={t("availability.noRoomTypes")} />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          {/* A CSS grid, not a <table>: the dense staff workspace forces tables to full width and a fixed layout. */}
          <div role="table" aria-label={t("availability.tableLabel")} className="grid w-max min-w-full text-xs" style={{ gridTemplateColumns: `11rem repeat(${DAYS}, 5rem)` }}>
            <div role="row" className="contents">
              <div role="columnheader" className="sticky left-0 z-10 border-b border-r border-border bg-muted p-3 font-semibold text-foreground">
                {t("availability.roomType")}
              </div>
              {dates.map((date) => {
                const weekday = new Date(`${date}T00:00:00`).getDay();
                const weekend = weekday === 0 || weekday === 6;
                return (
                  <div
                    key={date}
                    role="columnheader"
                    className={cn(
                      "border-b border-border p-2 text-center font-semibold",
                      weekend ? "bg-accent text-foreground" : "bg-muted text-muted-foreground",
                    )}
                  >
                    <span className="block text-xs font-medium">
                      {format(new Date(`${date}T00:00:00`), "EEEEEE", { locale: isEn ? enUS : vi })}
                    </span>
                    {formatCalendarDate(date).slice(0, 5)}
                  </div>
                );
              })}
            </div>
            {types.map((type, index) => {
              const nightly = prices[index]?.data ?? [];
              return (
                <div key={type.id} role="row" className="contents">
                  <div role="rowheader" className="sticky left-0 z-10 border-b border-r border-border bg-card p-3">
                    <span className="block font-semibold text-foreground">{type.name}</span>
                    <span className="text-xs text-muted-foreground">{t("availability.basePrice", { price: formatMoney(type.basePrice) })}</span>
                  </div>
                  {dates.map((date) => {
                    const day = cellOf(type.id, date);
                    const price = nightly.find((night) => night.date === date)?.price;
                    const base = type.basePrice;
                    const change = price != null && base ? Math.round(((price - base) / base) * 100) : 0;
                    const onSale = day?.onSale ?? 0;
                    return (
                      <div key={date} role="cell" aria-label={day ? t("availability.cellLabel", { type: type.name, date: formatCalendarDate(date), count: onSale }) : undefined} className="border-b border-border p-1.5 text-center">
                        <div
                          className={cn(
                            "rounded-lg px-1 py-1.5",
                            onSale === 0 ? "bg-red-50" : onSale <= 2 ? "bg-amber-50" : "bg-emerald-50",
                          )}
                          title={
                            day
                              ? t("availability.cellTitle", { total: day.totalRooms, booked: day.booked, held: day.held, closed: day.closed })
                              : undefined
                          }
                        >
                          <span
                            className={cn(
                              "block text-sm font-bold",
                              onSale === 0 ? "text-red-700" : onSale <= 2 ? "text-amber-700" : "text-emerald-700",
                            )}
                          >
                            {day ? onSale : "—"}
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {!day ? "" : onSale === 0 ? t("availability.cell.soldOut") : onSale <= 2 ? t("availability.cell.few") : t("availability.cell.left")}
                          </span>
                        </div>
                        <span className="mt-1 block whitespace-nowrap text-xs font-semibold text-foreground">
                          {price != null ? compactMoney.format(price) : prices[index]?.isLoading ? "…" : "—"}
                        </span>
                        {change !== 0 && (
                          <span
                            className={cn(
                              "block text-xs font-semibold",
                              change < 0 ? "text-emerald-700" : "text-amber-700",
                            )}
                          >
                            {change > 0 ? "+" : ""}
                            {change}%
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
          <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
            {t("availability.hint")}
          </p>
        </div>
      )}

      <section className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
        <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
          <Tags className="size-4 text-primary" /> {t("availability.rules.title")}
        </h2>
        {rules.isLoading ? (
          <LoadingState rows={1} />
        ) : rules.error ? (
          <ErrorState title={t("availability.rules.loadError")} error={rules.error} onRetry={() => void rules.refetch()} />
        ) : activeRules.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t("availability.rules.empty")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border text-muted-foreground">
                <tr>
                  <th className="p-2">{t("availability.rules.name")}</th>
                  <th className="p-2">{t("availability.roomType")}</th>
                  <th className="p-2">{t("availability.rules.type")}</th>
                  <th className="p-2 text-right">{t("availability.rules.adjustment")}</th>
                  <th className="p-2">{t("availability.rules.applies")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {activeRules.map((rule) => (
                  <tr key={rule.id}>
                    <td className="p-2 font-semibold text-foreground">{rule.name}</td>
                    <td className="p-2 text-muted-foreground">{typeName(rule.roomTypeId)}</td>
                    <td className="p-2 text-muted-foreground">{priceRuleTypeLabels[rule.ruleType]}</td>
                    <td
                      className={cn(
                        "p-2 text-right font-semibold",
                        rule.adjustmentValue < 0 && rule.adjustmentType !== "SET_PRICE"
                          ? "text-emerald-700"
                          : "text-foreground",
                      )}
                    >
                      {adjustmentLabel(rule)}
                    </td>
                    <td className="p-2 text-muted-foreground">
                      {[
                        rule.validFrom || rule.validTo
                          ? `${rule.validFrom ? formatCalendarDate(rule.validFrom) : "…"} – ${
                              rule.validTo ? formatCalendarDate(rule.validTo) : "…"
                            }`
                          : null,
                        rule.dayOfWeek ? dayOfWeekLabels[rule.dayOfWeek] : null,
                        rule.minDaysBefore != null ? t("availability.rules.minDays", { count: rule.minDaysBefore }) : null,
                        rule.maxDaysBefore != null ? t("availability.rules.maxDays", { count: rule.maxDaysBefore }) : null,
                      ]
                        .filter(Boolean)
                        .join(" · ") || t("availability.rules.everyDay")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
