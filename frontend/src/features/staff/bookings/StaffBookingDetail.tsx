"use client";
import { bookingRoomsLabel } from "@/features/booking/lib/booking-labels";

import Link from "next/link";
import { useTranslation } from "react-i18next";
import Image from "next/image";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
  LogOut,
  Printer as PrintIcon,
  Ban,
  BedDouble,
  DoorClosed,
  CalendarClock,
  Clock,
  ConciergeBell,
  CreditCard,
  History,
  Loader2,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  Scale,
  Send,
  ShieldCheck,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  User,
  UserCog,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ActionMenu, type ActionMenuItem } from "@/components/common/ActionBar";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/StateViews";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button";
import { StatusPill } from "@/features/booking/components/StatusPill";
import { todayInVietnam } from "@/features/booking/lib/stay-calendar";
import { getApiErrorCode, getApiErrorMessage } from "@/lib/api-error";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { BookingInvoice } from "@/features/booking/components/BookingInvoice";
import { GuestHistoryLine } from "@/features/booking/components/GuestHistory";
import { BookingTimeline } from "@/features/booking/components/BookingTimeline";
import { FrontDeskAddOns } from "@/features/booking/components/FrontDeskAddOns";
import { DisputeSummary, HotelDisputeAnswer, useBookingDispute } from "@/features/disputes";
import {
  useAcceptChange,
  useBooking,
  useCancelForNoRoom,
  useForwardRefund,
  useNoShow,
  useRejectChange,
} from "../api/staff-queries";
import {
  formatCalendarDate,
  formatDateTime,
  formatMoney,
  paymentStatusLabels,
  weekdayLabel,
} from "../lib/labels";

function Field({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <span className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      <span className="mt-0.5 block text-sm font-semibold text-foreground">{value}</span>
    </div>
  );
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function StaffBookingDetail({ bookingId }: { bookingId: string }) {
  // `GET /bookings/:id` takes the booking UUID only; anything else is a bad link, shown as not found.
  const isRealId = UUID_PATTERN.test(bookingId);
  const { data: booking, isLoading, error, refetch, isFetching } = useBooking(
    isRealId ? bookingId : undefined,
  );
  // Any staff member of the hotel can read the dispute; answering it takes REFUND (the API says so with a 403).
  const dispute = useBookingDispute(isRealId ? bookingId : undefined).data;

  const [changeReason, setChangeReason] = useState("");
  const [refundNote, setRefundNote] = useState("");
  const [noShowOpen, setNoShowOpen] = useState(false);
  const noShow = useNoShow();
  const [noRoomOpen, setNoRoomOpen] = useState(false);
  const [noRoomReason, setNoRoomReason] = useState("");
  const cancelForNoRoom = useCancelForNoRoom();
  const acceptChange = useAcceptChange();
  const rejectChange = useRejectChange();
  const forwardRefund = useForwardRefund();
  const { t } = useTranslation("staffOps");

  if (!isRealId) {
    return (
      <EmptyState
        icon={ShieldCheck}
        title={t("bookingDetail.notFound")}
        description={t("bookingDetail.invalidLink")}
        action={
          <Link href="/staff/bookings" className={cn(buttonVariants(), "h-10")}>
            {t("bookingDetail.bookingList")}
          </Link>
        }
        className="mx-auto mt-10 max-w-xl"
      />
    );
  }

  if (isLoading) return <LoadingState rows={4} label={t("bookingDetail.loading")} />;

  if (error || !booking) {
    return (
      <ErrorState
        title={t("bookingDetail.loadFailed")}
        error={error}
        fallback={t("bookingDetail.loadFailedHint")}
        onRetry={() => void refetch()}
        action={
          <Link href="/staff/bookings" className={cn(buttonVariants({ variant: "outline" }), "h-10")}>
            {t("bookingDetail.bookingList")}
          </Link>
        }
        className="mx-auto mt-10 max-w-xl"
      />
    );
  }

  const created = formatDateTime(booking.createdAt);
  const pendingChange = booking.changeRequest?.status === "PENDING";
  const refundPending = booking.paymentStatus === "REFUND_PENDING";
  const today = todayInVietnam();
  const canNoShow =
    booking.status === "CONFIRMED" && booking.paymentStatus === "PAID" && booking.checkIn < today;
  // A waiting refund request is the owner's to decide first (REFUND_DECISION_PENDING).
  const canCancelNoRoom = booking.status === "CONFIRMED" && booking.paymentStatus === "PAID";
  const canCheckIn =
    booking.status === "CONFIRMED" && booking.paymentStatus === "PAID" && booking.checkIn <= today && booking.checkOut > today;
  const code = encodeURIComponent(booking.code);
  const disputeWaitsOnHotel =
    dispute?.status === "OPEN" && (dispute.hotelResponse === null || dispute.evidenceRequest?.from === "HOTEL");

  const primary = disputeWaitsOnHotel
    ? { label: t("bookingDetail.answerDispute"), href: "#dispute", icon: Scale }
    : pendingChange
    ? { label: t("bookingDetail.handleChange"), href: "#change-request", icon: UserCog }
    : refundPending
      ? { label: t("bookingDetail.forwardRefund"), href: "#refund-request", icon: Send }
      : canCheckIn
        ? { label: t("bookingActions.checkIn"), href: `/staff/check-in?code=${code}`, icon: BedDouble }
        : booking.status === "CHECKED_IN"
          ? { label: t("bookingActions.checkOut"), href: `/staff/check-out?code=${code}`, icon: LogOut }
          : null;

  const menu: ActionMenuItem[] = [
    { label: t("bookingDetail.refresh"), description: t("bookingDetail.refreshDescription"), icon: RefreshCw, onSelect: () => void refetch(), disabled: isFetching },
    { label: t("bookingDetail.print"), icon: PrintIcon, onSelect: () => window.print() },
    ...(canNoShow
      ? [{
          label: t("bookingDetail.markNoShow"),
          description: t("bookingDetail.noShowDescription"),
          icon: Ban,
          destructive: true,
          onSelect: () => setNoShowOpen(true),
        }]
      : []),
    ...(canCancelNoRoom
      ? [{
          label: t("bookingDetail.cancelNoRoom"),
          description: t("bookingDetail.cancelNoRoomDescription"),
          icon: DoorClosed,
          destructive: true,
          onSelect: () => setNoRoomOpen(true),
        }]
      : []),
  ];

  return (
    <div className="space-y-6 pb-16">
      <Card className="space-y-4 rounded-2xl border border-border bg-card p-6 shadow-2xs">
        <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <Link href="/staff/dashboard" className="transition-colors hover:text-primary">
            {t("marketingParts.workspace")}
          </Link>
          <span>›</span>
          <Link href="/staff/bookings" className="transition-colors hover:text-primary">
            {t("bookingDetail.bookingList")}
          </Link>
          <span>›</span>
          <span className="font-bold text-foreground">{t("bookingDetail.crumb", { code: booking.code })}</span>
        </div>

        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight text-foreground md:text-2xl">
                {t("bookingDetail.title")}{" "}
                <span className="font-mono font-bold text-primary">#{booking.code}</span>
              </h1>
              <StatusPill booking={booking} />
            </div>
            <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <MapPin className="size-3.5" /> {booking.hotel.name}, {booking.hotel.city}
              </span>
              <span>•</span>
              <span className="inline-flex items-center gap-1">
                <Clock className="size-3.5" /> {t("bookingDetail.createdAt", { time: created })}
              </span>
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {primary && (
              <a
                href={primary.href}
                className={cn(buttonVariants(), "h-11 flex-1 gap-2 whitespace-nowrap px-4 text-sm font-semibold lg:flex-none")}
              >
                <primary.icon className="size-4" aria-hidden /> {primary.label}
              </a>
            )}
            <ActionMenu items={menu} className="h-11" />
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div className="flex flex-col space-y-6 lg:col-span-8">
          <Card className="space-y-5 rounded-2xl border border-border bg-card p-6 shadow-2xs">
            <div className="flex items-center gap-3 border-b border-border pb-3">
              <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 font-bold text-primary">
                <User className="size-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-foreground">{t("bookingDetail.guestTitle")}</h2>
                <p className="text-xs text-muted-foreground">{t("bookingDetail.guestSubtitle")}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 rounded-xl border border-border bg-muted/50 p-4 md:grid-cols-3">
              <Field label={t("bookingDetail.guestName")} value={booking.guestName} />
              <Field
                label={t("bookingDetail.bookedBy")}
                value={
                  booking.bookedBy.name === booking.guestName
                    ? t("bookingDetail.bookedBySelf")
                    : `${booking.bookedBy.name}${booking.bookedBy.phone ? ` · ${booking.bookedBy.phone}` : ""}`
                }
              />
              <Field
                label={t("bookingDetail.phone")}
                value={
                  <span className="inline-flex items-center gap-1 font-mono">
                    <Phone className="size-3.5 text-muted-foreground" /> {booking.contactPhone}
                  </span>
                }
              />
              <Field
                label={t("bookingDetail.arrivalTime")}
                value={
                  booking.arrivalTime ? (
                    <span className="font-mono">{booking.arrivalTime}</span>
                  ) : (
                    t("bookingDetail.notProvided")
                  )
                }
              />
            </div>

            <div className="grid grid-cols-2 gap-4 rounded-xl border border-border bg-muted/50 p-4 text-xs md:grid-cols-4">
              <Field label={t("bookingDetail.roomsBooked")} value={t("bookingDetail.roomsCount", { count: booking.rooms })} />
              <Field label={t("bookingDetail.guests")} value={t("bookingDetail.guestsCount", { count: booking.guests })} />
              <Field label={t("bookingDetail.nights")} value={t("bookingDetail.nightsCount", { count: booking.nights })} />
              <Field label={t("bookingDetail.roomType")} value={bookingRoomsLabel(booking.items)} />
            </div>

            <div className="space-y-1 rounded-xl border border-orange-200/70 bg-orange-50/80 p-4">
              <div className="flex items-center gap-2 text-xs font-bold text-primary">
                <Sparkles className="size-3.5" /> {t("bookingDetail.specialRequests")}
              </div>
              <p className="pl-6 text-xs italic leading-relaxed text-foreground">
                {booking.specialRequests || t("bookingDetail.noSpecialRequests")}
              </p>
            </div>
          </Card>

          <Card className="space-y-5 rounded-2xl border border-border bg-card p-6 shadow-2xs">
            <div className="flex items-center gap-3 border-b border-border pb-3">
              <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 font-bold text-primary">
                <BedDouble className="size-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-foreground">{t("bookingDetail.stayTitle")}</h2>
                <p className="text-xs text-muted-foreground">{t("bookingDetail.staySubtitle")}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
              <div className="relative min-h-[160px] overflow-hidden rounded-xl bg-muted shadow-2xs md:col-span-5">
                {booking.hotel.coverImageUrl ? (
                  <Image
                    src={booking.hotel.coverImageUrl}
                    alt={booking.roomType.name}
                    fill
                    sizes="(min-width: 1024px) 320px, 100vw"
                    className="object-cover"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-muted-foreground">
                    <BedDouble className="size-8" />
                  </div>
                )}
                <div className="absolute inset-0 flex flex-col justify-end bg-gradient-to-t from-black/60 via-transparent to-transparent p-3 text-white">
                  <span className="text-xs font-bold uppercase">{bookingRoomsLabel(booking.items)}</span>
                  <span className="text-xs font-semibold">{booking.hotel.name}</span>
                </div>
              </div>

              <div className="flex flex-col justify-between space-y-4 md:col-span-7">
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-muted/50 p-3.5 text-xs">
                  <div className="space-y-0.5 border-r border-border pr-2">
                    <span className="block text-xs font-bold uppercase text-muted-foreground">
                      {t("bookingActions.checkIn")}
                    </span>
                    <span className="block text-sm font-bold text-primary">
                      {formatCalendarDate(booking.checkIn)}
                    </span>
                    <span className="block text-xs font-semibold capitalize text-foreground">
                      {weekdayLabel(booking.checkIn)}
                    </span>
                  </div>
                  <div className="space-y-0.5 pl-2">
                    <span className="block text-xs font-bold uppercase text-muted-foreground">
                      {t("bookingActions.checkOut")}
                    </span>
                    <span className="block text-sm font-bold text-primary">
                      {formatCalendarDate(booking.checkOut)}
                    </span>
                    <span className="block text-xs font-semibold capitalize text-foreground">
                      {weekdayLabel(booking.checkOut)}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded-lg border border-border bg-muted p-2">
                    <span className="block text-xs font-semibold text-muted-foreground">{t("bookingDetail.duration")}</span>
                    <span className="block font-bold text-foreground">{t("bookingDetail.nightsCount", { count: booking.nights })}</span>
                  </div>
                  <div className="rounded-lg border border-border bg-muted p-2">
                    <span className="block text-xs font-semibold text-muted-foreground">{t("bookingDetail.guests")}</span>
                    <span className="block font-bold text-foreground">{booking.guests}</span>
                  </div>
                  <div className="rounded-lg border border-border bg-muted p-2">
                    <span className="block text-xs font-semibold text-muted-foreground">{t("bookingDetail.rooms")}</span>
                    <span className="block font-bold text-foreground">{booking.rooms}</span>
                  </div>
                </div>
              </div>
            </div>
          </Card>

          <Card className="space-y-5 rounded-2xl border border-border bg-card p-6 shadow-2xs">
            <div className="flex items-center gap-3 border-b border-border pb-3">
              <div className="flex size-10 items-center justify-center rounded-xl bg-emerald-100 font-bold text-emerald-800">
                <CreditCard className="size-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-foreground">{t("bookingDetail.invoiceTitle")}</h2>
                <p className="text-xs text-muted-foreground">{t("bookingDetail.invoiceSubtitle")}</p>
              </div>
            </div>

            {booking.holdExpiresAt && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                {t("bookingDetail.holdUntil", { time: formatDateTime(booking.holdExpiresAt) })}
              </p>
            )}
            <GuestHistoryLine booking={booking} className="rounded-lg bg-muted/60 px-3 py-2" />
            <BookingInvoice booking={booking} />
          </Card>

          <Card className="space-y-4 rounded-2xl border border-border bg-card p-6 shadow-2xs">
            <div className="flex items-center gap-3 border-b border-border pb-3">
              <div className="flex size-10 items-center justify-center rounded-xl bg-sky-100 font-bold text-sky-800">
                <ConciergeBell className="size-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-foreground">{t("bookingDetail.addOnsTitle")}</h2>
                <p className="text-xs text-muted-foreground">{t("bookingDetail.addOnsSubtitle")}</p>
              </div>
            </div>
            <FrontDeskAddOns booking={booking} />
          </Card>
        </div>

        <div className="flex flex-col space-y-6 lg:col-span-4">
          {dispute && (
            <Card
              id="dispute"
              className={cn(
                "scroll-mt-24 space-y-3 rounded-2xl border p-5 shadow-none",
                disputeWaitsOnHotel ? "border-warning bg-warning-soft/40" : "border-border bg-card",
              )}
            >
              <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
                <Scale className="size-4 text-primary" /> {t("bookingDetail.disputeTitle")}
              </h2>
              <DisputeSummary dispute={dispute} viewer="hotel" canSupplement />
              <HotelDisputeAnswer dispute={dispute} />
            </Card>
          )}

          {pendingChange && (
            <Card id="change-request" className="scroll-mt-24 space-y-4 rounded-2xl border border-amber-200 bg-amber-50/60 p-5 shadow-none">
              <h2 className="flex items-center gap-2 text-sm font-bold text-amber-900">
                <UserCog className="size-4" /> {t("bookingDetail.changeTitle")}
              </h2>
              <div className="space-y-2 rounded-lg bg-card p-3 text-xs">
                {booking.changeRequest?.changes.guestName && (
                  <p><span className="text-muted-foreground">{t("bookingDetail.changeName")}</span> <strong>{booking.changeRequest.changes.guestName}</strong></p>
                )}
                {booking.changeRequest?.changes.contactPhone && (
                  <p><span className="text-muted-foreground">{t("bookingDetail.changePhone")}</span> <strong>{booking.changeRequest.changes.contactPhone}</strong></p>
                )}
                {booking.changeRequest?.changes.arrivalTime !== undefined && (
                  <p><span className="text-muted-foreground">{t("bookingDetail.changeArrival")}</span> <strong>{booking.changeRequest.changes.arrivalTime ?? t("bookingDetail.cleared")}</strong></p>
                )}
                {booking.changeRequest?.changes.specialRequests !== undefined && (
                  <p><span className="text-muted-foreground">{t("bookingDetail.changeRequests")}</span> <strong>{booking.changeRequest.changes.specialRequests ?? t("bookingDetail.cleared")}</strong></p>
                )}
                <p className="text-xs text-muted-foreground">
                  {t("bookingDetail.sentAt", { time: formatDateTime(booking.changeRequest?.requestedAt) })}
                </p>
              </div>

              {(acceptChange.error || rejectChange.error) && (
                <Alert variant="destructive" className="bg-red-50 p-3">
                  <AlertDescription className="text-xs">
                    {getApiErrorMessage(acceptChange.error ?? rejectChange.error, t("bookingDetail.changeFailed"))}
                  </AlertDescription>
                </Alert>
              )}

              <div className="flex gap-2">
                <Button
                  onClick={() => acceptChange.mutate(booking.id)}
                  disabled={acceptChange.isPending || rejectChange.isPending}
                  className="h-10 flex-1 gap-1.5 text-sm font-semibold"
                >
                  <ThumbsUp className="size-3.5" /> {t("bookingDetail.accept")}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    if (!changeReason.trim()) return;
                    rejectChange.mutate({ bookingId: booking.id, reason: changeReason.trim() });
                  }}
                  disabled={!changeReason.trim() || acceptChange.isPending || rejectChange.isPending}
                  className="h-10 flex-1 gap-1.5 text-sm font-semibold text-destructive"
                >
                  <ThumbsDown className="size-3.5" /> {t("bookingDetail.reject")}
                </Button>
              </div>
              <Input
                value={changeReason}
                onChange={(event) => setChangeReason(event.target.value)}
                aria-label={t("bookingDetail.rejectReason")}
                placeholder={t("bookingDetail.rejectReasonPlaceholder")}
                className="h-10 bg-card text-sm"
              />
            </Card>
          )}

          {refundPending && (
            <Card id="refund-request" className="scroll-mt-24 space-y-3 rounded-2xl border border-sky-200 bg-sky-50/60 p-5 shadow-none">
              <h2 className="flex items-center gap-2 text-sm font-bold text-sky-900">
                <Send className="size-4" /> {t("bookingDetail.refundTitle")}
              </h2>
              <p className="text-xs text-sky-900">
                {t("bookingDetail.refundAsks")} <strong>{formatMoney(booking.refund?.amount ?? 0)}</strong>.{" "}
                {t("bookingDetail.refundForward")}
              </p>
              {forwardRefund.error && (
                <p className="text-xs text-destructive">
                  {getApiErrorMessage(forwardRefund.error, t("bookingDetail.forwardFailed"))}
                </p>
              )}
              {forwardRefund.isSuccess ? (
                <p className="rounded-lg bg-card p-3 text-xs font-semibold text-emerald-700">
                  {t("bookingDetail.forwarded")}
                </p>
              ) : (
                <>
                  <Input
                    value={refundNote}
                    onChange={(event) => setRefundNote(event.target.value)}
                    aria-label={t("bookingDetail.refundNoteLabel")}
                    placeholder={t("bookingDetail.refundNotePlaceholder")}
                    className="h-10 bg-card text-sm"
                  />
                  <Button
                    onClick={() => {
                      if (!refundNote.trim()) return;
                      forwardRefund.mutate({ bookingId: booking.id, note: refundNote.trim() });
                    }}
                    disabled={!refundNote.trim() || forwardRefund.isPending}
                    className="h-10 w-full gap-1.5 text-sm font-semibold"
                  >
                    <Send className="size-3.5" /> {t("bookingDetail.forwardToOwner")}
                  </Button>
                </>
              )}
            </Card>
          )}

          <Card className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-2xs">
            <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
              <ShieldCheck className="size-4 text-primary" /> {t("bookingDetail.cancelPolicy")}
            </h2>
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">{t("bookingDetail.freeUntil")}</span>
                <span className="text-right font-semibold text-foreground">
                  {booking.cancellation.freeUntil
                    ? formatDateTime(booking.cancellation.freeUntil)
                    : t("bookingDetail.noFreePeriod")}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">{t("bookingDetail.lateFee")}</span>
                <span className="font-semibold text-foreground">{booking.cancellation.feePercent}%</span>
              </div>
              {booking.refund && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">{t("bookingDetail.refundTitle")}</span>
                  <span className="font-semibold text-foreground">
                    {paymentStatusLabels[booking.refund.status].label} ·{" "}
                    {formatMoney(booking.refund.amount)}
                  </span>
                </div>
              )}
              {booking.cancelledAt && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">{t("bookingDetail.cancelledAt")}</span>
                  <span className="font-semibold text-foreground">{formatDateTime(booking.cancelledAt)}</span>
                </div>
              )}
              {booking.noRoomCancellation ? (
                <div className="space-y-1 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900">
                  <p className="font-semibold">{t("bookingDetail.noRoomCancelled")}</p>
                  <p>{t("inbox.reason", { reason: booking.noRoomCancellation.reason })}</p>
                  <p>
                    {t("bookingDetail.noRoomRefunded", {
                      amount: formatMoney(booking.noRoomCancellation.refund),
                      time: formatDateTime(booking.noRoomCancellation.at),
                    })}
                  </p>
                </div>
              ) : (
                booking.cancelReason && (
                  <p className="rounded-lg bg-muted/50 p-2.5 text-xs text-muted-foreground">
                    {t("inbox.reason", { reason: booking.cancelReason })}
                  </p>
                )
              )}
            </div>
          </Card>

          <Card className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-2xs">
            <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
              <History className="size-4 text-primary" /> {t("bookingDetail.history")}
            </h2>
            <BookingTimeline timeline={booking.timeline} />
          </Card>

          <Card className="space-y-3 rounded-2xl border border-border bg-card p-5 shadow-2xs">
            <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
              <CalendarClock className="size-4 text-primary" /> {t("bookingDetail.other")}
            </h2>
            <div className="space-y-2 text-xs">
              <div className="flex items-center gap-2 text-muted-foreground">
                <Mail className="size-3.5" /> {t("bookingDetail.voucherEmail")}
              </div>
              <div className="flex items-center gap-2 text-muted-foreground">
                <Users className="size-3.5" /> {t("bookingDetail.bookedFor", { count: booking.guests })}
              </div>
            </div>
          </Card>
        </div>
      </div>

      <AlertDialog open={noShowOpen} onOpenChange={setNoShowOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("bookingDetail.noShowTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("bookingDetail.noShowConfirm", { code: booking.code, name: booking.guestName })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {noShow.error && (
            <p role="alert" className="text-sm text-destructive">
              {getApiErrorMessage(noShow.error, t("bookingDetail.noShowFailed"))}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel className="h-10">{t("bookingDetail.keepAsIs")}</AlertDialogCancel>
            <Button
              variant="destructive"
              className="h-10 gap-2"
              disabled={noShow.isPending}
              onClick={() => noShow.mutate(booking.id, { onSuccess: () => setNoShowOpen(false) })}
            >
              {noShow.isPending && <Loader2 className="size-4 animate-spin" />} {t("bookingDetail.confirmNoShow")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={noRoomOpen}
        onOpenChange={(open) => {
          setNoRoomOpen(open);
          if (!open) cancelForNoRoom.reset();
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("bookingDetail.noRoomTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("bookingDetail.noRoomConfirm", { code: booking.code, name: booking.guestName })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            <li>{t("bookingDetail.noRoomRefundNote")}</li>
            <li>{t("bookingDetail.noRoomCommissionNote")}</li>
            <li>{t("bookingDetail.noRoomOwnerNote")}</li>
          </ul>
          <div className="space-y-1.5">
            <label htmlFor="no-room-reason" className="text-sm font-semibold text-foreground">
              {t("bookingDetail.noRoomReason")}
            </label>
            <Textarea
              id="no-room-reason"
              value={noRoomReason}
              maxLength={500}
              rows={3}
              onChange={(event) => setNoRoomReason(event.target.value)}
              placeholder={t("bookingDetail.noRoomReasonPlaceholder")}
            />
            <p className="text-xs text-muted-foreground">{t("bookingDetail.noRoomReasonHint")}</p>
          </div>
          {cancelForNoRoom.error && (
            <p role="alert" className="text-sm text-destructive">
              {getApiErrorCode(cancelForNoRoom.error) === "REFUND_DECISION_PENDING"
                ? t("bookingDetail.noRoomRefundPending")
                : getApiErrorCode(cancelForNoRoom.error) === "BOOKING_STATUS_CONFLICT"
                  ? t("bookingDetail.noRoomStatusConflict")
                  : getApiErrorMessage(cancelForNoRoom.error, t("bookingDetail.noRoomFailed"))}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel className="h-10">{t("bookingDetail.keepAsIs")}</AlertDialogCancel>
            <Button
              variant="destructive"
              className="h-10 gap-2"
              disabled={!noRoomReason.trim() || cancelForNoRoom.isPending}
              onClick={() =>
                cancelForNoRoom.mutate(
                  { bookingId: booking.id, reason: noRoomReason.trim() },
                  {
                    onSuccess: () => {
                      setNoRoomOpen(false);
                      setNoRoomReason("");
                    },
                  },
                )
              }
            >
              {cancelForNoRoom.isPending && <Loader2 className="size-4 animate-spin" />} {t("bookingDetail.confirmNoRoom")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
