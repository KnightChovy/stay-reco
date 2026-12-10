"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import type { BookingStatus, PaymentStatus } from "@stayreco/shared";
import { CalendarDays, Download, Loader2, ReceiptText, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import Pagination from "@/components/common/pagination/Pagination";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/StateViews";
import { StatusPill } from "@/features/booking/components/StatusPill";
import { BookingRowActions } from "@/features/staff/bookings/BookingRowActions";
import { useStaffHotel } from "@/features/staff/components/StaffHotelProvider";
import { useHotelBookings } from "@/features/staff/api/staff-queries";
import {
  bookingStatusLabels,
  formatCalendarDate,
  formatMoney,
  paymentStatusLabels,
} from "@/features/staff/lib/labels";
import { todayInVietnam } from "@/features/booking/lib/stay-calendar";
import { useDebounce } from "@/hooks/use-debounce";
import { cn } from "@/lib/utils";
import { bookingRoomsLabel } from "@/features/booking/lib/booking-labels";

type StatusTab = "all" | "arrivals" | "pending" | "confirmed" | "staying" | "completed" | "cancelled";

const STATUS_TABS: { id: StatusTab; label: string; statuses?: BookingStatus[]; today?: boolean }[] = [
  { id: "all", label: "bookings.tabs.all" },
  { id: "arrivals", label: "bookings.tabs.arrivals", statuses: ["CONFIRMED"], today: true },
  { id: "staying", label: "bookings.tabs.staying", statuses: ["CHECKED_IN"] },
  { id: "pending", label: "bookings.tabs.pending", statuses: ["PENDING"] },
  { id: "confirmed", label: "bookings.tabs.confirmed", statuses: ["CONFIRMED"] },
  { id: "completed", label: "bookings.tabs.completed", statuses: ["COMPLETED", "NO_SHOW"] },
  { id: "cancelled", label: "bookings.tabs.cancelled", statuses: ["CANCELLED", "EXPIRED"] },
];

const PAYMENT_OPTIONS: { value: "all" | PaymentStatus; label: string }[] = [
  { value: "all", label: "bookings.payment.all" },
  { value: "UNPAID", label: "bookings.payment.unpaid" },
  { value: "PAID", label: "bookings.payment.paid" },
  { value: "REFUND_PENDING", label: "bookings.payment.refundPending" },
  { value: "PARTIALLY_REFUNDED", label: "bookings.payment.partiallyRefunded" },
  { value: "REFUNDED", label: "bookings.payment.refunded" },
  { value: "FAILED", label: "bookings.payment.failed" },
];

const SORT_OPTIONS = [
  { value: "created-desc", label: "bookings.sort.createdDesc" },
  { value: "check-in-asc", label: "bookings.sort.checkInAsc" },
  { value: "check-in-desc", label: "bookings.sort.checkInDesc" },
] as const;
type Sort = (typeof SORT_OPTIONS)[number]["value"];
/** The newest bookings first: what the desk opens the list for. Not written to the URL. */
const DEFAULT_SORT: Sort = "created-desc";

const PAGE_SIZE = 10;

export default function StaffBookingsPage() {
  return (
    <Suspense fallback={<LoadingState rows={4} />}>
      <StaffBookingsContent />
    </Suspense>
  );
}

/** Filters live in the URL (`tab`, `search`, `payment`, `sort`, `from`, `to`, `page`) so a reload or a shared link keeps them. */
function StaffBookingsContent() {
  const { t } = useTranslation("staff");
  const { hotel, isLoading: hotelLoading } = useStaffHotel();
  const hotelId = hotel?.summary.id;
  const router = useRouter();
  const pathname = usePathname();
  const query = useSearchParams();

  const tabId = (query.get("tab") as StatusTab | null) ?? "all";
  const tab = STATUS_TABS.find((item) => item.id === tabId) ?? STATUS_TABS[0];
  const searchParam = query.get("search") ?? "";
  const paymentRaw = query.get("payment");
  const payment: "all" | PaymentStatus =
    PAYMENT_OPTIONS.find((item) => item.value === paymentRaw)?.value ?? "all";
  const sort: Sort = SORT_OPTIONS.find((item) => item.value === query.get("sort"))?.value ?? DEFAULT_SORT;
  const checkInFrom = query.get("from") ?? "";
  const checkInTo = query.get("to") ?? "";
  const page = Math.max(1, Number(query.get("page")) || 1);

  const update = (patch: Record<string, string | null>, keepPage = false) => {
    const next = new URLSearchParams(query.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (!keepPage) next.delete("page");
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  // The search box keeps its own text so typing is instant; the URL follows after a pause or when the header search changes it.
  const [searchText, setSearchText] = useState(searchParam);
  const [lastParam, setLastParam] = useState(searchParam);
  if (searchParam !== lastParam) {
    setLastParam(searchParam);
    setSearchText(searchParam);
  }
  const debouncedText = useDebounce(searchText);
  useEffect(() => {
    if (debouncedText.trim() !== searchParam.trim()) update({ search: debouncedText.trim() || null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedText]);

  const [copied, setCopied] = useState<string | null>(null);
  const today = todayInVietnam();

  const params = useMemo(
    () => ({
      status: tab.statuses,
      paymentStatus: payment === "all" ? undefined : [payment],
      search: searchParam.trim() || undefined,
      checkInFrom: tab.today ? today : checkInFrom || undefined,
      checkInTo: tab.today ? today : checkInTo || undefined,
      sort,
      page,
      pageSize: PAGE_SIZE,
    }),
    [tab, payment, searchParam, checkInFrom, checkInTo, sort, page, today],
  );

  const { data, isLoading, isFetching, error, refetch } = useHotelBookings(hotelId, params);
  const bookings = data?.bookings ?? [];
  const meta = data?.meta;
  const loading = hotelLoading || isLoading;

  const copyCode = (code: string) => {
    void navigator.clipboard.writeText(code);
    setCopied(code);
    window.setTimeout(() => setCopied(null), 1800);
  };

  const exportCsv = () => {
    const header = [
      t("bookings.csv.code"), t("bookings.csv.guest"), t("bookings.csv.phone"), t("bookings.csv.bookedBy"), t("bookings.csv.roomType"), t("bookings.csv.checkIn"), t("bookings.csv.checkOut"),
      t("bookings.csv.nights"), t("bookings.csv.rooms"), t("bookings.csv.guests"), t("bookings.csv.total"), t("bookings.csv.payment"), t("bookings.csv.status"),
    ];
    const lines = bookings.map((booking) => [
      booking.code, booking.guestName, booking.contactPhone, booking.bookedBy.name, bookingRoomsLabel(booking.items),
      booking.checkIn, booking.checkOut, booking.nights, booking.rooms, booking.guests, booking.totalAmount,
      paymentStatusLabels[booking.paymentStatus].label, bookingStatusLabels[booking.status].label,
    ]);
    const csv = [header, ...lines]
      .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(","))
      .join("\n");
    const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `stayreco-bookings-${hotelId ?? "hotel"}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const clearFilters = () => {
    setSearchText("");
    router.replace(pathname, { scroll: false });
  };

  const hasFilters = tab.id !== "all" || payment !== "all" || !!searchParam || !!checkInFrom || !!checkInTo;
  const fieldClass = "h-10 w-full bg-card text-sm";

  return (
    <div className="space-y-5 pb-16">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">{t("bookings.title")}</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {hotel?.summary.name ?? t("bookings.yourHotel")} · {meta ? t("bookings.matching", { count: meta.total }) : t("bookings.loadingShort")}
          </p>
        </div>
        <Button
          variant="outline"
          onClick={exportCsv}
          disabled={bookings.length === 0}
          className="h-10 gap-2 self-start text-sm font-semibold md:self-auto"
        >
          <Download className="size-4" /> {t("bookings.exportCsv")}
        </Button>
      </div>

      <Card className="space-y-3 rounded-xl border border-border p-4 shadow-2xs">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            placeholder={t("bookings.searchPlaceholder")}
            aria-label={t("bookings.searchLabel")}
            className="h-11 bg-card pl-10 text-sm"
          />
        </div>

        <div className="-mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label={t("bookings.statusLabel")}>
          {STATUS_TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab.id === item.id}
              onClick={() => update({ tab: item.id === "all" ? null : item.id })}
              className={cn(
                "h-10 shrink-0 whitespace-nowrap rounded-lg px-3.5 text-sm font-semibold transition-colors",
                tab.id === item.id
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:text-foreground",
              )}
            >
              {t(item.label)}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Input
            type="date"
            aria-label={t("bookings.checkInFrom")}
            value={tab.today ? today : checkInFrom}
            disabled={tab.today}
            onChange={(event) => update({ from: event.target.value || null })}
            className={fieldClass}
          />
          <Input
            type="date"
            aria-label={t("bookings.checkInTo")}
            min={checkInFrom || undefined}
            value={tab.today ? today : checkInTo}
            disabled={tab.today}
            onChange={(event) => update({ to: event.target.value || null })}
            className={fieldClass}
          />
          <Select
            value={payment}
            onValueChange={(value) => typeof value === "string" && update({ payment: value === "all" ? null : value })}
          >
            <SelectTrigger className={fieldClass} aria-label={t("bookings.filterPayment")}>
              <SelectValue>
                {(value) => t(PAYMENT_OPTIONS.find((item) => item.value === value)?.label ?? PAYMENT_OPTIONS[0].label)}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {PAYMENT_OPTIONS.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {t(item.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={sort}
            onValueChange={(value) => typeof value === "string" && update({ sort: value === DEFAULT_SORT ? null : value })}
          >
            <SelectTrigger className={fieldClass} aria-label={t("bookings.sortLabel")}>
              <SelectValue>
                {(value) => t(SORT_OPTIONS.find((item) => item.value === value)?.label ?? SORT_OPTIONS[0].label)}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {SORT_OPTIONS.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {t(item.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {hasFilters && (
          <div className="flex justify-end">
            <Button variant="ghost" onClick={clearFilters} className="h-10 gap-1.5 text-sm font-semibold text-primary">
              <X className="size-4" /> {t("bookings.clearFilters")}
            </Button>
          </div>
        )}
      </Card>

      {error ? (
        <ErrorState title={t("bookings.loadError")} error={error} onRetry={() => void refetch()} />
      ) : loading ? (
        <LoadingState rows={5} label={t("bookings.loading")} />
      ) : bookings.length === 0 ? (
        <EmptyState
          icon={ReceiptText}
          title={tab.today ? t("bookings.emptyToday") : t("bookings.empty")}
          description={t("bookings.emptyDescription")}
          action={
            hasFilters ? (
              <Button variant="outline" onClick={clearFilters} className="h-10">
                {t("bookings.clearFilters")}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Card className="overflow-hidden rounded-xl border border-border shadow-2xs">
          {/* Tablet and desktop: a table that scrolls inside its card. */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="h-11 border-b border-border bg-muted/50 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <th className="pl-4 pr-3">{t("bookings.columns.guest")}</th>
                  <th className="whitespace-nowrap px-3">{t("bookings.columns.phone")}</th>
                  <th className="px-3">{t("bookings.columns.stay")}</th>
                  <th className="px-3">{t("bookings.columns.rooms")}</th>
                  <th className="px-3 text-right">{t("bookings.columns.total")}</th>
                  <th className="px-3">{t("bookings.columns.status")}</th>
                  <th className="pl-3 pr-4 text-right">{t("bookings.columns.actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {bookings.map((booking) => (
                  <tr key={booking.id} className="hover:bg-muted/40">
                    <td className="py-3 pl-4 pr-3">
                      <Link
                        href={`/staff/bookings/${booking.id}`}
                        className="block font-semibold text-foreground hover:underline"
                      >
                        {booking.guestName}
                      </Link>
                      <span className="block font-mono text-xs text-muted-foreground">{booking.code}</span>
                      {booking.bookedBy.name !== booking.guestName && (
                        <span className="block text-xs text-muted-foreground">{t("bookings.bookedBy", { name: booking.bookedBy.name })}</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      {booking.contactPhone ? (
                        <a href={`tel:${booking.contactPhone}`} className="font-medium text-foreground hover:underline">
                          {booking.contactPhone}
                        </a>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <span className="block whitespace-nowrap font-medium text-foreground">
                        {formatCalendarDate(booking.checkIn)} → {formatCalendarDate(booking.checkOut)}
                      </span>
                      <span className="text-xs text-muted-foreground">{t("bookings.nights", { count: booking.nights })}</span>
                    </td>
                    <td className="px-3 py-3">
                      <span className="block font-medium text-foreground">{bookingRoomsLabel(booking.items)}</span>
                      <span className="text-xs text-muted-foreground">
                        {t("bookings.rooms", { count: booking.rooms })} · {t("bookings.guests", { count: booking.guests })}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-semibold text-foreground">
                      {formatMoney(booking.totalAmount)}
                    </td>
                    <td className="px-3 py-3">
                      <StatusPill booking={booking} />
                    </td>
                    <td className="py-3 pl-3 pr-4">
                      <BookingRowActions booking={booking} today={today} onCopy={copyCode} className="justify-end" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phone: one card per booking. */}
          <ul className="divide-y divide-border md:hidden">
            {bookings.map((booking) => (
              <li key={booking.id} className="space-y-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link href={`/staff/bookings/${booking.id}`} className="block truncate font-semibold text-foreground">
                      {booking.guestName}
                    </Link>
                    <span className="block font-mono text-xs text-muted-foreground">
                      {booking.code} · {booking.contactPhone}
                    </span>
                  </div>
                  <span className="shrink-0 text-sm font-semibold text-foreground">{formatMoney(booking.totalAmount)}</span>
                </div>
                <p className="flex items-center gap-1.5 text-sm text-foreground">
                  <CalendarDays className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  {formatCalendarDate(booking.checkIn)} → {formatCalendarDate(booking.checkOut)} · {t("bookings.nights", { count: booking.nights })}
                </p>
                <p className="text-xs text-muted-foreground">
                  {bookingRoomsLabel(booking.items)} · {t("bookings.guests", { count: booking.guests })}
                </p>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <StatusPill booking={booking} />
                  <BookingRowActions booking={booking} today={today} onCopy={copyCode} />
                </div>
              </li>
            ))}
          </ul>

          {copied && (
            <p role="status" className="border-t border-border py-2 text-center text-xs text-muted-foreground">
              {t("bookings.copied", { code: copied })}
            </p>
          )}
          {isFetching && (
            <div className="flex items-center justify-center gap-2 border-t border-border py-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> {t("bookings.updating")}
            </div>
          )}

          <div className="flex flex-col items-center justify-between gap-3 border-t border-border bg-muted/40 px-4 py-3 text-xs text-muted-foreground sm:flex-row">
            <span>
              {meta && meta.total > 0
                ? t("bookings.range", { from: (meta.page - 1) * meta.pageSize + 1, to: Math.min(meta.page * meta.pageSize, meta.total), count: meta.total })
                : t("bookings.none")}
            </span>
            {meta && meta.totalPages > 1 && (
              <Pagination
                currentPage={meta.page}
                totalPages={meta.totalPages}
                onPageChange={(next) => update({ page: next > 1 ? String(next) : null }, true)}
              />
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
