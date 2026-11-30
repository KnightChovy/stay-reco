'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Loader2, ShieldAlert } from 'lucide-react';
import { DISPUTE_LIMITS, DISPUTE_REASONS, openDisputeSchema, type DisputeReason } from '@stayreco/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { EmptyState } from '@/components/common/StateViews';
import { getApiErrorMessage, validateWith } from '@/lib/api-error';
import { cn } from '@/lib/utils';
import { useBooking } from '@/features/booking/api/booking-queries';
import {
  BookingBreadcrumb,
  BookingPageError,
  BookingPageLoading,
  linkButton,
} from '@/features/account/booking-detail/BookingPageParts';
import {
  EvidenceHints,
  EvidencePicker,
  canDispute,
  disputeKeys,
  disputeReasonLabels,
  useBookingDispute,
  type PickedFile,
} from '@/features/disputes';
import { formatDate, formatMoney } from '@/features/stays/lib/format';
import * as disputesService from '@/services/disputes.service';

/**
 * "Báo sự cố" (money-rules §7.4): the customer tells StayReco the hotel did wrong - no room on arrival, a no-show
 * marked on a guest who came, a refund refused. The money of the booking is held until a platform manager decides.
 */
export default function DisputeBookingPage() {
  const { t } = useTranslation('disputes');
  const params = useParams<{ id: string }>();
  const bookingQuery = useBooking(params.id);
  const booking = bookingQuery.data;
  const disputeQuery = useBookingDispute(params.id);
  const queryClient = useQueryClient();
  const [reason, setReason] = useState<DisputeReason | null>(null);
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [error, setError] = useState<string | null>(null);

  const open = useMutation({
    mutationFn: () =>
      disputesService.openDispute(params.id, {
        reason: reason!,
        description,
        ...(files.length ? { evidence: files.map((f) => f.id) } : {}),
      }),
    onSuccess: (dispute) => queryClient.setQueryData(disputeKeys.ofBooking(params.id), dispute),
    onError: (err) => setError(getApiErrorMessage(err, t('disputePage.sendFailed'))),
  });

  if (bookingQuery.isLoading || disputeQuery.isLoading) return <BookingPageLoading label={t('disputePage.loading')} />;
  if (bookingQuery.error || !booking) {
    return <BookingPageError error={bookingQuery.error} onRetry={() => void bookingQuery.refetch()} />;
  }

  const breadcrumb = (
    <BookingBreadcrumb
      items={[
        { label: t('disputePage.breadcrumb.account'), href: '/account/profile' },
        { label: t('disputePage.breadcrumb.myTrips'), href: '/account/bookings' },
        { label: t('disputePage.breadcrumb.detailCode', { code: booking.code }), href: `/account/bookings/${booking.id}` },
        { label: t('disputePage.breadcrumb.report'), active: true },
      ]}
    />
  );
  const back = (
    <Link href={`/account/bookings/${booking.id}`} className={linkButton('default')}>
      {t('disputePage.viewBooking')}
    </Link>
  );

  if (open.isSuccess || disputeQuery.data) {
    return (
      <>
        {breadcrumb}
        <div className="mx-auto max-w-xl px-4 py-14 text-center">
          <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
            <CheckCircle2 className="size-9" aria-hidden />
          </div>
          <h1 className="mt-4 text-2xl font-bold text-foreground">{t('disputePage.sent.title')}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {t('disputePage.sent.body', { code: booking.code })}
          </p>
          <div className="mt-6 flex justify-center">{back}</div>
        </div>
      </>
    );
  }

  if (!canDispute(booking)) {
    return (
      <>
        {breadcrumb}
        <div className="mx-auto max-w-lg px-4 py-14">
          <EmptyState
            icon={ShieldAlert}
            title={t('disputePage.notAllowed.title')}
            description={
              booking.paymentStatus === 'REFUND_PENDING'
                ? t('disputePage.notAllowed.refundPending')
                : booking.status === 'CONFIRMED'
                  ? t('disputePage.notAllowed.beforeStay')
                  : t('disputePage.notAllowed.window', { count: DISPUTE_LIMITS.daysAfterCheckOut })
            }
            action={back}
          />
        </div>
      </>
    );
  }

  const submit = () => {
    setError(null);
    if (!reason) {
      setError(t('disputePage.errors.chooseReason'));
      return;
    }
    const result = validateWith(openDisputeSchema, { reason, description });
    if (result.errors) {
      setError(t('disputePage.errors.descriptionTooShort'));
      return;
    }
    open.mutate();
  };

  return (
    <>
      {breadcrumb}
      <div className="mx-auto w-full max-w-2xl space-y-5 px-4 py-8 sm:px-6">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-foreground">
            <AlertTriangle className="size-6 text-amber-600" aria-hidden /> {t('disputePage.title')}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {booking.hotel.name} · {formatDate(booking.checkIn)} – {formatDate(booking.checkOut)} · {t('disputePage.paid')}{' '}
            {formatMoney(booking.invoice.total)}
          </p>
        </div>

        <Card className="space-y-3 rounded-xl border border-border bg-card p-5 shadow-xs">
          <p className="text-sm font-semibold text-foreground">{t('disputePage.whatHappened')}</p>
          <div className="grid gap-2" role="radiogroup" aria-label={t('disputePage.reasonLabel')}>
            {DISPUTE_REASONS.map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={reason === value}
                onClick={() => setReason(value)}
                className={cn(
                  'rounded-lg border px-4 py-3 text-left transition-colors',
                  reason === value ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border hover:bg-muted/50',
                )}
              >
                <span className="block text-sm font-semibold text-foreground">{disputeReasonLabels()[value].label}</span>
                <span className="block text-xs text-muted-foreground">{disputeReasonLabels()[value].hint}</span>
              </button>
            ))}
          </div>
        </Card>

        <Card className="space-y-2 rounded-xl border border-border bg-card p-5 shadow-xs">
          <label htmlFor="dispute-description" className="text-sm font-semibold text-foreground">
            {t('disputePage.descriptionLabel')}
          </label>
          <Textarea
            id="dispute-description"
            rows={5}
            maxLength={DISPUTE_LIMITS.textMax}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder={t('disputePage.descriptionPlaceholder')}
          />
          <p className="text-xs text-muted-foreground">
            {t('disputePage.descriptionHint')}
          </p>
        </Card>

        <Card className="space-y-3 rounded-xl border border-border bg-card p-5 shadow-xs">
          <p className="text-sm font-semibold text-foreground">{t('disputePage.evidenceTitle')}</p>
          {reason && <EvidenceHints reason={reason} side="CUSTOMER" />}
          <EvidencePicker value={files} onChange={setFiles} />
          <p className="text-xs text-muted-foreground">
            {t('disputePage.evidencePrivate')}
          </p>
        </Card>

        <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {t('disputePage.holdNotice')}
        </p>
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Link href={`/account/bookings/${booking.id}`} className={linkButton('outline')}>
            {t('disputePage.back')}
          </Link>
          <Button onClick={submit} disabled={open.isPending} className="gap-1.5">
            {open.isPending && <Loader2 className="size-4 animate-spin" />} {t('disputePage.submit')}
          </Button>
        </div>
      </div>
    </>
  );
}
