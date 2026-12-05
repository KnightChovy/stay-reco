"use client";
import { bookingRoomsLabel } from "@/features/booking/lib/booking-labels";

import { useState } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import {
  BadgePercent,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  Search,
  Send,
} from "lucide-react";
import { BOOKING_LIMITS, forwardRefundSchema, type BookingSummary, type PaymentStatus } from "@stayreco/shared";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/StateViews";
import { StatusPill } from "@/features/booking/components/StatusPill";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useDebounce } from "@/hooks/use-debounce";
import { getApiErrorMessage, validateWith } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import { useBooking, useForwardRefund, useHotelBookings } from "@/features/staff/api/staff-queries";
import { useStaffHotel } from "@/features/staff/components/StaffHotelProvider";
import {
  formatCalendarDate,
  formatDateTime,
  formatMoney,
  paymentStatusLabels,
} from "@/features/staff/lib/labels";

const PAGE_SIZE = 10;

const TABS: { key: string; label: string; paymentStatus: PaymentStatus[] }[] = [
  { key: "pending", label: "refunds.tabs.pending", paymentStatus: ["REFUND_PENDING"] },
  { key: "done", label: "refunds.tabs.done", paymentStatus: ["REFUNDED", "PARTIALLY_REFUNDED"] },
];

/**
 * UC refund queue for staff with the REFUND permission: `GET /hotels/:id/bookings?paymentStatus=REFUND_PENDING`, then
 * `POST /bookings/:id/forward-refund` with what was checked. The amount is fixed by the cancellation policy; only the
 * partner approves or rejects it.
 */
export default function StaffRefundsPage() {
  const { t } = useTranslation("staff");
  const { hotel, isLoading: hotelLoading } = useStaffHotel();
  const [tab, setTab] = useState(TABS[0]);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const debouncedSearch = useDebounce(search.trim());

  const { data, isLoading, isFetching, error, refetch } = useHotelBookings(hotel?.summary.id, {
    paymentStatus: tab.paymentStatus,
    search: debouncedSearch || undefined,
    sort: "created-desc",
    page,
    pageSize: PAGE_SIZE,
  });
  const bookings = data?.bookings ?? [];
  const meta = data?.meta;
  const loading = hotelLoading || isLoading;

  return (
    <div className="mx-auto w-full max-w-7xl space-y-5 pb-16 text-foreground">
      <div>
        <div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
          <Link href="/staff/dashboard" className="hover:text-primary">{t("refunds.breadcrumbHome")}</Link>
          <ChevronRight className="size-3" />
          <span className="font-medium text-foreground">{t("refunds.title")}</span>
        </div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-foreground">
          <BadgePercent className="size-7 text-primary" /> {t("refunds.title")}
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          {t("refunds.intro")} <strong>REFUND</strong>.
        </p>
      </div>

      <section className="space-y-4 rounded-xl border border-border bg-card p-4 shadow-2xs sm:p-6">
        <div className="flex flex-col justify-between gap-3 border-b border-border pb-4 sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-2" role="tablist">
            {TABS.map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={tab.key === item.key}
                onClick={() => {
                  setTab(item);
                  setPage(1);
                }}
                className={cn(
                  "h-10 rounded-lg px-3.5 text-sm font-semibold transition",
                  tab.key === item.key ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground",
                )}
              >
                {t(item.label)}
                {tab.key === item.key && meta ? ` (${meta.total})` : ""}
              </button>
            ))}
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder={t("refunds.searchPlaceholder")}
              aria-label={t("refunds.searchLabel")}
              className="h-10 bg-card pl-9 text-sm"
            />
          </div>
        </div>

        {error ? (
          <ErrorState title={t("refunds.loadError")} error={error} onRetry={() => void refetch()} />
        ) : loading ? (
          <LoadingState rows={3} label={t("refunds.loading")} />
        ) : bookings.length === 0 ? (
          <EmptyState
            icon={CheckCircle2}
            title={
              debouncedSearch
                ? t("refunds.empty.search")
                : tab.key === "pending"
                  ? t("refunds.empty.pending")
                  : t("refunds.empty.done")
            }
            description={
              debouncedSearch
                ? t("refunds.empty.searchDescription")
                : tab.key === "pending"
                  ? t("refunds.empty.pendingDescription")
                  : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-border bg-muted/50 text-xs font-semibold text-muted-foreground">
                <tr>
                  <th className="p-3">{t("refunds.columns.code")}</th>
                  <th className="whitespace-nowrap p-3">{t("refunds.columns.phone")}</th>
                  <th className="p-3">{t("refunds.columns.stay")}</th>
                  <th className="p-3 text-right">{t("refunds.columns.total")}</th>
                  <th className="p-3">{t("refunds.columns.status")}</th>
                  <th className="p-3">{t("refunds.columns.createdAt")}</th>
                  <th className="p-3 text-right">{t("refunds.columns.actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {bookings.map((booking) => (
                  <RefundRow key={booking.id} booking={booking} onOpen={() => setSelectedId(booking.id)} />
                ))}
              </tbody>
            </table>
          </div>
        )}

        {meta && meta.totalPages > 1 && (
          <div className="flex items-center justify-end gap-2 text-xs text-muted-foreground">
            <span>
              {t("refunds.page", { page: meta.page, total: meta.totalPages })}
            </span>
            <Button
              variant="outline"
              size="icon"
              className="size-10"
              disabled={meta.page <= 1}
              onClick={() => setPage((value) => value - 1)}
              aria-label={t("refunds.prevPage")}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="size-10"
              disabled={meta.page >= meta.totalPages}
              onClick={() => setPage((value) => value + 1)}
              aria-label={t("refunds.nextPage")}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        )}
        {isFetching && !loading && <p className="text-center text-xs text-muted-foreground">{t("refunds.updating")}</p>}
      </section>

      <RefundDialog bookingId={selectedId} onClose={() => setSelectedId(null)} />
    </div>
  );
}

function RefundRow({ booking, onOpen }: { booking: BookingSummary; onOpen: () => void }) {
  const { t } = useTranslation("staff");
  const pending = booking.paymentStatus === "REFUND_PENDING";
  return (
    <tr className="transition hover:bg-muted/40">
      <td className="p-3">
        <Link href={`/staff/bookings/${booking.id}`} className="font-mono font-semibold text-primary hover:underline">
          {booking.code}
        </Link>
        <div className="text-xs text-muted-foreground">{booking.guestName}</div>
      </td>
      <td className="whitespace-nowrap p-3">
        {booking.contactPhone ? (
          <a href={`tel:${booking.contactPhone}`} className="font-medium text-foreground hover:underline">
            {booking.contactPhone}
          </a>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </td>
      <td className="p-3">
        <div className="font-semibold text-foreground">{bookingRoomsLabel(booking.items)}</div>
        <div className="text-xs text-muted-foreground">
          {formatCalendarDate(booking.checkIn)} – {formatCalendarDate(booking.checkOut)} · {t("refunds.nights", { count: booking.nights })} ·{" "}
          {t("refunds.rooms", { count: booking.rooms })}
        </div>
      </td>
      <td className="whitespace-nowrap p-3 text-right font-semibold text-foreground">{formatMoney(booking.totalAmount)}</td>
      <td className="p-3">
        <StatusPill booking={booking} />
      </td>
      <td className="whitespace-nowrap p-3 text-muted-foreground">{formatDateTime(booking.createdAt)}</td>
      <td className="p-3 text-right">
        <Button
          size="sm"
          variant={pending ? "default" : "outline"}
          className="h-10 whitespace-nowrap px-3 text-sm"
          onClick={onOpen}
        >
          {pending ? t("refunds.review") : t("refunds.view")}
        </Button>
      </td>
    </tr>
  );
}

function RefundDialog({ bookingId, onClose }: { bookingId: string | null; onClose: () => void }) {
  return (
    <Dialog open={!!bookingId} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        {/* Keyed so the note and the mutation state start fresh for every booking. */}
        {bookingId && <RefundDetail key={bookingId} bookingId={bookingId} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function RefundDetail({ bookingId, onClose }: { bookingId: string; onClose: () => void }) {
  const { t } = useTranslation("staff");
  const { data: booking, isLoading, error } = useBooking(bookingId);
  const forward = useForwardRefund();
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState<string>();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> {t("refunds.detail.loading")}
      </div>
    );
  }
  if (error || !booking) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>{t("refunds.detail.loadError")}</DialogTitle>
          <DialogDescription>{getApiErrorMessage(error, t("refunds.detail.loadErrorFallback"))}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" className="h-10" onClick={onClose}>{t("refunds.detail.close")}</Button>
        </DialogFooter>
      </>
    );
  }

  const pending = booking.paymentStatus === "REFUND_PENDING";
  const forwardedAt = booking.timeline.findLast((entry) => entry.event === "REFUND_FORWARDED")?.at;

  const submit = () => {
    const parsed = validateWith(forwardRefundSchema, { note });
    if (parsed.errors) {
      setNoteError(parsed.errors.note ?? t("refunds.detail.noteInvalid"));
      return;
    }
    setNoteError(undefined);
    forward.mutate({ bookingId: booking.id, note: parsed.data.note });
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("refunds.detail.title", { code: booking.code })}</DialogTitle>
        <DialogDescription>
          {booking.guestName} · {booking.contactPhone}
        </DialogDescription>
      </DialogHeader>

      <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted/50 p-3 text-sm">
        <div>
          <dt className="text-muted-foreground">{t("refunds.detail.roomType")}</dt>
          <dd className="font-semibold text-foreground">{bookingRoomsLabel(booking.items)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t("refunds.detail.stay")}</dt>
          <dd className="font-semibold text-foreground">
            {formatCalendarDate(booking.checkIn)} – {formatCalendarDate(booking.checkOut)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t("refunds.detail.paid")}</dt>
          <dd className="font-semibold text-foreground">{formatMoney(booking.totalAmount)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t("refunds.detail.refundAmount")}</dt>
          <dd className="text-sm font-bold text-emerald-700">{formatMoney(booking.refund?.amount)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t("refunds.detail.freeUntil")}</dt>
          <dd className="font-semibold text-foreground">
            {booking.cancellation.freeUntil ? formatDateTime(booking.cancellation.freeUntil) : t("refunds.detail.none")}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t("refunds.detail.fee")}</dt>
          <dd className="font-semibold text-foreground">{booking.cancellation.feePercent}%</dd>
        </div>
        <div className="col-span-2">
          <dt className="text-muted-foreground">{t("refunds.detail.reason")}</dt>
          <dd className="font-medium text-foreground">{booking.cancelReason || t("refunds.detail.noReason")}</dd>
          {booking.cancelledAt && (
            <dd className="text-xs text-muted-foreground">{t("refunds.detail.sentAt", { time: formatDateTime(booking.cancelledAt) })}</dd>
          )}
        </div>
      </dl>

      {forwardedAt && (
        <p className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-800">
          {t("refunds.detail.forwardedAt", { time: formatDateTime(forwardedAt) })}
          {pending && ` ${t("refunds.detail.canResend")}`}
        </p>
      )}

      {pending ? (
        forward.isSuccess ? (
          <p className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
            <CheckCircle2 className="size-4" /> {t("refunds.detail.forwarded")}
          </p>
        ) : (
          <div className="space-y-1.5">
            <label htmlFor="refund-note" className="text-sm font-semibold text-foreground">
              {t("refunds.detail.noteLabel")}
            </label>
            <Textarea
              id="refund-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={BOOKING_LIMITS.refundNoteMax}
              placeholder={t("refunds.detail.notePlaceholder")}
              aria-invalid={!!noteError}
              className="min-h-24 text-sm"
            />
            <div className="flex justify-between text-xs">
              <span className="text-destructive">{noteError}</span>
              <span className="text-muted-foreground">
                {note.length}/{BOOKING_LIMITS.refundNoteMax}
              </span>
            </div>
            {forward.error && (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-destructive" role="alert">
                {getApiErrorMessage(forward.error, t("refunds.detail.forwardError"))}
              </p>
            )}
          </div>
        )
      ) : (
        <p className="rounded-lg bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
          {t("refunds.detail.handled", { status: paymentStatusLabels[booking.paymentStatus].label.toLowerCase() })}
        </p>
      )}

      <DialogFooter className="gap-2">
        <Link href={`/staff/bookings/${booking.id}`} className="sm:mr-auto">
          <Button variant="outline" className="h-10 w-full gap-1.5 text-sm">
            <ExternalLink className="size-3.5" /> {t("refunds.detail.openBooking")}
          </Button>
        </Link>
        {pending && !forward.isSuccess && (
          <Button
            className="h-10 gap-1.5 text-sm"
            onClick={submit}
            disabled={forward.isPending}
          >
            {forward.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
            {t("refunds.detail.forward")}
          </Button>
        )}
      </DialogFooter>
    </>
  );
}
