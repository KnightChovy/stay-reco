'use client';

import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Bed,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  Hourglass,
  Loader2,
  MapPin,
  Phone,
  QrCode,
  ReceiptText,
  ShieldCheck,
  Star,
  User,
  UserPen,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import type { Booking } from '@stayreco/shared';
import { Card } from '@/components/ui/card';
import { ActionBar, type ActionMenuItem } from '@/components/common/ActionBar';
import { getApiErrorMessage } from '@/lib/api-error';
import { cn } from '@/lib/utils';
import { useBooking, useBookingVoucher } from '@/features/booking/api/booking-queries';
import { VoucherQr } from '@/features/booking/components/VoucherQr';
import { BookingInvoice } from '@/features/booking/components/BookingInvoice';
import { BookingTimeline } from '@/features/booking/components/BookingTimeline';
import { StatusPill, TonePill } from '@/features/booking/components/StatusPill';
import {
  FALLBACK_HOTEL_IMAGE,
  bookingActions,
  freeCancelState,
  paymentStatusLabels,
  stayRelativeLabel,
} from '@/features/booking/lib/booking-status';
import { useReviewEligibility } from '@/features/account/api/rewards-queries';
import { SupportCard } from '@/features/account/SupportCard';
import {
  BookingBreadcrumb,
  BookingPageError,
  BookingPageLoading,
  linkButton,
} from '@/features/account/booking-detail/BookingPageParts';
import { formatDate, formatDateTime, formatMoney } from '@/features/stays/lib/format';
import { DisputeSummary, canDispute, useBookingDispute } from '@/features/disputes';

/** The voucher QR the front desk scans at check-in and check-out (`GET /bookings/:id/voucher`). */
function CheckInQrCard({ bookingId, checkedIn }: { bookingId: string; checkedIn: boolean }) {
  const { t } = useTranslation('account');
  const voucherQuery = useBookingVoucher(bookingId);
  const voucher = voucherQuery.data;

  return (
    <Card className="overflow-hidden rounded-xl border border-border bg-card shadow-md">
      <div className="border-b border-border bg-primary p-4 text-center text-primary-foreground">
        <QrCode className="mx-auto size-6" aria-hidden />
        <h2 className="mt-1 text-sm font-bold">{t('bookingDetail.qr.title')}</h2>
        <p className="text-xs text-primary-foreground/75">
          {checkedIn ? t('bookingDetail.qr.hintCheckedIn') : t('bookingDetail.qr.hint')}
        </p>
      </div>
      <div className="p-5">
        {voucher ? (
          <VoucherQr token={voucher.qrToken} code={voucher.code} voucher={voucher} />
        ) : voucherQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> {t('bookingDetail.qr.loading')}
          </div>
        ) : (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {getApiErrorMessage(voucherQuery.error, t('bookingDetail.qr.error'))}
          </p>
        )}
      </div>
    </Card>
  );
}

/** Where the QR will be, while the booking still waits for its payment. */
function PendingPaymentCard({ booking }: { booking: Booking }) {
  const { t } = useTranslation('account');
  return (
    <Card className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/70 p-5 shadow-none">
      <p className="flex items-center gap-2 text-sm font-bold text-amber-900">
        <Hourglass className="size-4" aria-hidden /> {t('bookingDetail.pending.title')}
      </p>
      <p className="text-sm text-amber-900/80">
        {t('bookingDetail.pending.body')}
        {booking.holdExpiresAt && (
          <>
            {' '}
            <Trans
              t={t}
              i18nKey="bookingDetail.pending.heldUntil"
              values={{ time: formatDateTime(booking.holdExpiresAt) }}
              components={{ strong: <strong /> }}
            />
          </>
        )}
      </p>
      <Link href={`/booking/payment?id=${booking.id}`} className={linkButton('default', 'w-full')}>
        <CreditCard className="size-4" /> {t('bookingDetail.payNow')}
      </Link>
    </Card>
  );
}

/** "Write a review" / "Your review", from `GET /bookings/:id/review-eligibility` rather than re-implementing its rules. */
function ReviewButton({ bookingId }: { bookingId: string }) {
  const { t } = useTranslation('account');
  const eligibility = useReviewEligibility(bookingId).data;
  if (!eligibility || (!eligibility.canReview && !eligibility.reviewId)) return null;
  return (
    <Link href={`/account/bookings/${bookingId}/review`} className={linkButton('default', 'flex-1 md:flex-none')}>
      <Star className="size-4" /> {eligibility.canReview ? t('bookingDetail.review.write') : t('bookingDetail.review.view')}
    </Link>
  );
}

/**
 * `?reviewed=visible|hidden`, set by the review page from the saved review. Read once, then dropped from the URL so a
 * reload or a shared link does not thank the customer again.
 */
function ReviewedNotice() {
  const { t } = useTranslation('account');
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const [reviewed] = useState(() => searchParams.get('reviewed'));

  useEffect(() => {
    if (searchParams.get('reviewed')) router.replace(pathname, { scroll: false });
  }, [searchParams, pathname, router]);

  if (reviewed !== 'visible' && reviewed !== 'hidden') return null;
  return (
    <div className="mx-auto mt-4 max-w-marketplace px-4 sm:px-6">
      <p
        role="status"
        className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800"
      >
        <CheckCircle2 className="size-4 shrink-0" aria-hidden />{' '}
        {reviewed === 'visible' ? t('bookingDetail.reviewed.visible') : t('bookingDetail.reviewed.hidden')}
      </p>
    </div>
  );
}

function InfoField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <span className="block text-xs text-muted-foreground">{label}</span>
      <span className="font-semibold text-foreground">{children}</span>
    </div>
  );
}

export default function BookingDetailPage() {
  const { t } = useTranslation('account');
  const params = useParams<{ id: string }>();
  const bookingQuery = useBooking(params.id);
  const booking = bookingQuery.data;
  const dispute = useBookingDispute(params.id).data;
  // Read once when the page opens: deadlines on this page do not need to tick.
  const [openedAt] = useState(() => Date.now());

  if (bookingQuery.isLoading) return <BookingPageLoading />;
  if (bookingQuery.error || !booking) {
    return <BookingPageError error={bookingQuery.error} onRetry={() => void bookingQuery.refetch()} />;
  }

  const { canPay, canVoucher, canCancel, canChange } = bookingActions(booking);
  const freeCancel = freeCancelState(booking.cancellation, openedAt);
  const relative = stayRelativeLabel(booking);
  const image = booking.hotel.coverImageUrl ?? FALLBACK_HOTEL_IMAGE;

  const primary =
    booking.status === 'COMPLETED' ? (
      <ReviewButton bookingId={booking.id} />
    ) : canPay ? (
      <Link href={`/booking/payment?id=${booking.id}`} className={linkButton('default', 'flex-1 md:flex-none')}>
        <CreditCard className="size-4" /> {t('bookingDetail.payNow')}
      </Link>
    ) : canVoucher ? (
      <Link href={`/booking/confirmation?id=${booking.id}`} className={linkButton('default', 'flex-1 md:flex-none')}>
        <QrCode className="size-4" /> {t('bookingDetail.viewVoucher')}
      </Link>
    ) : undefined;

  const menu: ActionMenuItem[] = [
    ...(canChange
      ? [
          {
            label: t('bookingDetail.menu.change'),
            description: t('bookingDetail.menu.changeHint'),
            icon: UserPen,
            href: `/account/bookings/${booking.id}/change`,
          },
        ]
      : []),
    ...(canCancel
      ? [
          {
            label: t('bookingDetail.menu.cancel'),
            description: freeCancel.label,
            icon: XCircle,
            href: `/account/bookings/${booking.id}/cancel`,
            destructive: true,
          },
        ]
      : []),
    // The hotel did wrong (no room, a wrong no-show, a refused refund): StayReco decides (money-rules §7.4).
    ...(dispute === null && canDispute(booking, openedAt)
      ? [
          {
            label: t('bookingDetail.menu.dispute'),
            description: t('bookingDetail.menu.disputeHint'),
            icon: AlertTriangle,
            href: `/account/bookings/${booking.id}/dispute`,
          },
        ]
      : []),
  ];

  return (
    <>
      <BookingBreadcrumb
        items={[
          { label: t('bookingDetail.breadcrumb.account'), href: '/account/profile' },
          { label: t('bookingDetail.breadcrumb.trips'), href: '/account/bookings' },
          { label: t('bookingDetail.breadcrumb.detail', { code: booking.code }), active: true },
        ]}
      />

      <section className="w-full border-b border-border bg-card py-5 shadow-xs sm:py-6">
        <div className="mx-auto flex max-w-marketplace flex-col gap-4 px-4 sm:px-6 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{t('bookingDetail.eyebrow')}</p>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2">
              <h1 className="font-mono text-2xl font-bold tracking-tight text-primary sm:text-3xl">{booking.code}</h1>
              <StatusPill booking={booking} />
            </div>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {relative && <span className="font-semibold text-foreground">{relative} · </span>}
              {booking.hotel.name} · {t('bookingDetail.nights', { count: booking.nights })} ·{' '}
              {t('bookingDetail.rooms', { count: booking.rooms })} · {t('bookingDetail.guests', { count: booking.guests })}
            </p>
          </div>
          <ActionBar primary={primary} menu={menu} menuLabel={t('bookingDetail.manage')} />
        </div>
      </section>

      <Suspense fallback={null}>
        <ReviewedNotice />
      </Suspense>

      <div className="mx-auto w-full max-w-marketplace px-4 py-6 sm:px-6 sm:py-8">
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-8">
          <div className="space-y-6 lg:col-span-8">
            {dispute && <DisputeSummary dispute={dispute} viewer="customer" />}
            <Card className="flex flex-col gap-5 rounded-xl border border-border bg-card p-5 shadow-xs sm:flex-row sm:p-6">
              <div className="relative aspect-4/3 w-full shrink-0 overflow-hidden rounded-lg bg-muted sm:w-5/12">
                <Image
                  src={image}
                  alt={booking.hotel.name}
                  fill
                  sizes="(min-width: 640px) 320px, 100vw"
                  className="object-cover"
                />
              </div>
              <div className="flex-1 space-y-3">
                <div>
                  <h2 className="text-xl font-bold text-foreground">{booking.hotel.name}</h2>
                  <p className="mt-1 flex items-center gap-1 text-sm text-muted-foreground">
                    <MapPin className="size-4 text-primary" aria-hidden /> {booking.hotel.city}
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-2 text-sm text-muted-foreground sm:grid-cols-2">
                  <p className="flex items-center gap-1.5">
                    <Bed className="size-4 text-primary" aria-hidden />
                    {booking.items.map((item) => `${item.roomType.name} × ${item.rooms}`).join(', ')}
                  </p>
                  <p className="flex items-center gap-1.5">
                    <Users className="size-4 text-primary" aria-hidden /> {t('bookingDetail.rooms', { count: booking.rooms })} ·{' '}
                    {t('bookingDetail.guests', { count: booking.guests })}
                  </p>
                  {booking.assignedRooms.length > 0 && (
                    <p className="flex items-center gap-1.5">
                      <ShieldCheck className="size-4 text-emerald-700" aria-hidden /> {t('bookingDetail.assignedRooms')}{' '}
                      {booking.assignedRooms.map((room) => room.roomNumber).join(', ')}
                    </p>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted p-3 text-sm">
                  <InfoField label={t('bookingDetail.checkIn')}>{formatDate(booking.checkIn)}</InfoField>
                  <InfoField label={t('bookingDetail.checkOut')}>{formatDate(booking.checkOut)}</InfoField>
                </div>
              </div>
            </Card>

            <Card className="rounded-xl border border-border bg-card p-5 shadow-xs sm:p-6">
              <h2 className="mb-4 flex items-center gap-2 text-base font-bold text-foreground">
                <User className="size-4 text-primary" aria-hidden /> {t('bookingDetail.guest.title')}
              </h2>
              <div className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
                <InfoField label={t('bookingDetail.guest.name')}>{booking.guestName}</InfoField>
                <InfoField label={t('bookingDetail.guest.phone')}>
                  <span className="inline-flex items-center gap-1">
                    <Phone className="size-3.5" aria-hidden /> {booking.contactPhone}
                  </span>
                </InfoField>
                <InfoField label={t('bookingDetail.guest.arrival')}>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="size-3.5" aria-hidden /> {booking.arrivalTime ?? t('bookingDetail.guest.notChosen')}
                  </span>
                </InfoField>
                <InfoField label={t('bookingDetail.guest.requests')}>
                  <span className="font-normal text-muted-foreground">{booking.specialRequests ?? t('bookingDetail.guest.none')}</span>
                </InfoField>
              </div>
            </Card>

            <Card className="rounded-xl border border-border bg-card p-5 shadow-xs sm:p-6">
              <h2 className="mb-4 flex items-center gap-2 text-base font-bold text-foreground">
                <Calendar className="size-4 text-primary" aria-hidden /> {t('bookingDetail.history')}
              </h2>
              <BookingTimeline timeline={booking.timeline} />
            </Card>

            <Card className="rounded-xl border border-border bg-card p-5 shadow-xs sm:p-6">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-base font-bold text-foreground">
                  <ShieldCheck className="size-4 text-emerald-700" aria-hidden /> {t('bookingDetail.policy.title')}
                </h2>
                {canCancel && <TonePill tone={freeCancel.open ? 'success' : 'warning'}>{freeCancel.label}</TonePill>}
              </div>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {booking.cancellation.freeUntil
                  ? t('bookingDetail.policy.freeUntil', {
                      time: formatDateTime(booking.cancellation.freeUntil),
                      percent: booking.cancellation.feePercent,
                    })
                  : t('bookingDetail.policy.noFree', { percent: booking.cancellation.feePercent })}
                {booking.invoice.addOnsTotal > 0 && ` ${t('bookingDetail.policy.addOnsRefunded')}`}
              </p>
              {booking.cancelReason && (
                <p className="mt-2 text-sm text-muted-foreground">{t('bookingDetail.cancelReason', { reason: booking.cancelReason })}</p>
              )}
              {booking.refundRejection && (
                <p className="mt-2 rounded-lg bg-red-50 p-3 text-sm text-red-800">
                  {t('bookingDetail.refundRejected', {
                    time: formatDateTime(booking.refundRejection.at),
                    reason: booking.refundRejection.reason,
                  })}
                </p>
              )}
            </Card>
          </div>

          <aside className="space-y-6 lg:sticky lg:top-24 lg:col-span-4">
            {canVoucher && <CheckInQrCard bookingId={booking.id} checkedIn={booking.status === 'CHECKED_IN'} />}
            {canPay && <PendingPaymentCard booking={booking} />}

            {booking.refund && (
              <Card
                className={cn(
                  'space-y-2 rounded-xl border p-5 shadow-none',
                  booking.refund.status === 'REFUND_PENDING'
                    ? 'border-amber-200 bg-amber-50/70'
                    : 'border-emerald-200 bg-emerald-50/70',
                )}
              >
                <p className="flex items-center gap-2 text-sm font-bold text-foreground">
                  <Wallet className="size-4 text-primary" aria-hidden /> {t('bookingDetail.refund.title', { amount: formatMoney(booking.refund.amount) })}
                </p>
                <p className="text-sm text-muted-foreground">
                  {booking.refund.status === 'REFUND_PENDING'
                    ? t('bookingDetail.refund.pending')
                    : t('bookingDetail.refund.done', { status: paymentStatusLabels[booking.refund.status] })}
                </p>
                <Link href="/account/wallet" className={linkButton('outline', 'w-full')}>
                  <Wallet className="size-4" /> {t('bookingDetail.refund.viewWallet')}
                </Link>
              </Card>
            )}

            <Card className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-md sm:p-6">
              <h2 className="flex items-center gap-2 border-b border-border pb-3 text-base font-bold text-foreground">
                <ReceiptText className="size-4 text-primary" aria-hidden /> {t('bookingDetail.invoice')}
              </h2>
              <BookingInvoice booking={booking} />
            </Card>

            <SupportCard note={t('bookingDetail.supportNote')} />
          </aside>
        </div>
      </div>
    </>
  );
}
