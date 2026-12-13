'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Loader2, LogOut, Sparkles } from 'lucide-react';
import { ActionBar } from '@/components/common/ActionBar';
import { ErrorState, LoadingState } from '@/components/common/StateViews';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { getApiErrorMessage, getApiFieldErrors } from '@/lib/api-error';
import { useStaffHotel } from '@/features/staff/components/StaffHotelProvider';
import {
  useBookingLookup,
  useCheckOut,
  useCheckOutQuote,
  useCleanRoom,
  useHotelBookings,
} from '@/features/staff/api/staff-queries';
import {
  bookingStatusLabels,
  formatCalendarDate,
  formatDateTime,
  formatMoney,
  paymentStatusLabels,
} from '@/features/staff/lib/labels';
import {
  DeskHeader,
  DeskListShell,
  Field,
  LookupBar,
  PhoneResults,
  isPhoneSearch,
  StickyActionBar,
  TonePillText,
  daysBetween,
  todayDate,
  addDaysToDate,
} from '@/features/staff/front-desk/DeskParts';

function StaffCheckOutPageContent({ initialCode }: { initialCode: string }) {
  const { t } = useTranslation('staff');
  const { hotel } = useStaffHotel();
  const hotelId = hotel?.summary.id;
  const today = todayDate();

  const [input, setInput] = useState(initialCode);
  const [lookupQuery, setLookupQuery] = useState<{ code?: string; qrToken?: string } | null>(
    initialCode ? { code: initialCode } : null,
  );
  // A phone number typed at the desk lists the matching bookings instead of looking up one code.
  const [phone, setPhone] = useState<string | null>(null);
  const [adjusting, setAdjusting] = useState(false);
  const [lateFeeAmount, setLateFeeAmount] = useState('');
  const [lateFeeReason, setLateFeeReason] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cleanedRooms, setCleanedRooms] = useState<string[]>([]);

  const lookup = useBookingLookup(hotelId, lookupQuery ?? {}, !!lookupQuery);
  const booking = lookup.data;
  const stays = useHotelBookings(hotelId, { status: ['CHECKED_IN'], pageSize: 100, sort: 'check-in-asc' });
  const canCheckOut = booking?.status === 'CHECKED_IN';
  const checkOut = useCheckOut();
  // After a successful check-out the quote endpoint only accepts CHECKED_IN; stop refetching it (409).
  const quote = useCheckOutQuote(booking?.id, !!canCheckOut && !checkOut.isSuccess);
  const cleanRoom = useCleanRoom();

  const computedFee = quote.data?.lateFee?.amount ?? 0;
  const enteredFee = Number(lateFeeAmount);
  const reasonMissing = adjusting && lateFeeAmount.trim() !== '' && lateFeeReason.trim() === '';
  const amountInvalid =
    adjusting &&
    lateFeeAmount.trim() !== '' &&
    !(Number.isFinite(enteredFee) && enteredFee >= 0 && enteredFee <= computedFee);
  // An adjustment is sent only when an amount is typed; it then needs a reason.
  const hasAdjustment = adjusting && lateFeeAmount.trim() !== '';
  const adjustmentValid = !hasAdjustment || (!reasonMissing && !amountInvalid);

  const submitLookup = (raw: string = input) => {
    const value = raw.trim();
    if (!value) return;
    if (isPhoneSearch(value)) {
      setPhone(value);
      setLookupQuery(null);
    } else {
      setPhone(null);
      setLookupQuery(value.includes('.') ? { qrToken: value } : { code: value });
    }
    clearForm();
    checkOut.reset();
  };
  const clearForm = () => {
    setAdjusting(false);
    setLateFeeAmount('');
    setLateFeeReason('');
    setCleanedRooms([]);
    setConfirmOpen(false);
  };
  const reset = () => {
    setInput('');
    setLookupQuery(null);
    setPhone(null);
    clearForm();
    checkOut.reset();
  };

  const doCheckOut = () => {
    if (!booking || !canCheckOut || !adjustmentValid) return;
    checkOut.mutate(
      {
        bookingId: booking.id,
        lateFee: hasAdjustment ? { amount: Math.round(enteredFee), reason: lateFeeReason.trim() } : undefined,
      },
      { onSettled: () => setConfirmOpen(false) },
    );
  };

  const fieldErrors = checkOut.error ? getApiFieldErrors(checkOut.error) : {};
  const done = booking?.status === 'COMPLETED';

  // Overdue first, then those leaving today.
  const departing = (stays.data?.bookings ?? []).slice().sort((a, b) => a.checkOut.localeCompare(b.checkOut));
  const overdue = departing.filter((row) => row.checkOut < today);
  const leavingToday = departing.filter((row) => row.checkOut === today);
  const staying = departing.length - overdue.length - leavingToday.length;

  const owes = !!quote.data && (computedFee > 0 || quote.data.addOnsDue > 0);

  return (
    <div className="space-y-5">
      <DeskHeader
        icon={LogOut}
        title={t('checkOut.title')}
        description={t('checkOut.description')}
        hotelName={hotel?.summary.name}
      />

      <LookupBar
        value={input}
        onChange={setInput}
        onSubmit={submitLookup}
        loading={lookup.isFetching}
        placeholder={t('checkOut.lookupPlaceholder')}
      />

      {lookup.error && (
        <ErrorState
          title={t('checkOut.notFound')}
          error={lookup.error}
          fallback={t('checkOut.notFoundFallback')}
          onRetry={() => void lookup.refetch()}
          action={
            <Button variant="ghost" className="h-10" onClick={reset}>
              {t('checkOut.pickFromList')}
            </Button>
          }
        />
      )}

      {phone && (
        <PhoneResults
          hotelId={hotelId}
          phone={phone}
          status={['CHECKED_IN']}
          onPick={(row) => {
            setInput(row.code);
            submitLookup(row.code);
          }}
        />
      )}

      {!lookupQuery && !phone && (
        <DeskListShell
          title={t('checkOut.listTitle')}
          loading={stays.isLoading || !hotelId}
          error={stays.error}
          onRetry={() => void stays.refetch()}
          empty={{ title: t('checkOut.listEmpty'), description: t('checkOut.listEmptyDescription') }}
          groups={[
            { title: t('checkOut.groupOverdue'), rows: overdue, tone: 'danger' },
            { title: t('checkOut.groupToday'), rows: leavingToday, tone: 'info' },
          ]}
          renderPill={(row, group) => (
            <span className="flex flex-col items-end gap-1">
              <TonePillText tone={group.tone}>
                {row.checkOut < today ? t('checkOut.overdueDays', { count: daysBetween(row.checkOut, today) }) : t('checkOut.today')}
              </TonePillText>
              {row.checkOut < today && (
                <span className="text-[11px] text-muted-foreground">
                  {t('checkOut.autoCheckoutAt', { date: formatCalendarDate(addDaysToDate(row.checkOut, 2)) })}
                </span>
              )}
            </span>
          )}
          onPick={(row) => {
            setInput(row.code);
            submitLookup(row.code);
          }}
          footer={
            staying > 0 ? (
              <p className="text-xs text-muted-foreground">
                {t('checkOut.stayingFooter', { count: staying })}
              </p>
            ) : undefined
          }
        />
      )}

      {booking && (
        <div className="mx-auto max-w-3xl space-y-4">
          <section className="rounded-xl border border-border bg-card p-4 sm:p-5" aria-label={t('checkOut.bookingInfo')}>
            <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
              <div className="min-w-0">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('checkOut.guestLabel')}</span>
                <p className="truncate text-xl font-bold text-foreground">{booking.guestName}</p>
                <p className="text-sm text-muted-foreground">
                  <span className="font-mono">{booking.code}</span> · {booking.contactPhone}
                </p>
              </div>
              <TonePillText tone={bookingStatusLabels[booking.status].tone}>
                {bookingStatusLabels[booking.status].label}
              </TonePillText>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field label={t('checkOut.fields.rooms')} hint={booking.items.map((item) => item.roomType.name).join(', ')}>
                {booking.assignedRooms.length > 0
                  ? booking.assignedRooms.map((room) => room.roomNumber).join(', ')
                  : t('checkOut.fields.roomCount', { count: booking.rooms })}
              </Field>
              <Field label={t('checkOut.fields.stay')} hint={t('checkOut.fields.nights', { count: booking.nights })}>
                {formatCalendarDate(booking.checkIn)} → {formatCalendarDate(booking.checkOut)}
              </Field>
              <Field label={t('checkOut.fields.paid')} hint={paymentStatusLabels[booking.paymentStatus].label}>
                {formatMoney(booking.totalAmount)}
              </Field>
            </div>
          </section>

          {done ? (
            <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 sm:p-5" role="status">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-emerald-700" aria-hidden />
                <div className="min-w-0 flex-1">
                  <h2 className="text-base font-bold text-emerald-900">{t('checkOut.doneTitle')}</h2>
                  <p className="mt-1 text-sm text-emerald-900">
                    {t('checkOut.doneHint')}
                  </p>
                  {booking.lateCheckout && (
                    <p className="mt-3 rounded-lg bg-card p-3 text-sm text-foreground">
                      {t('checkOut.lateSummary', { count: booking.lateCheckout.minutesLate })}{' '}
                      <strong>{formatMoney(booking.lateCheckout.fee)}</strong>
                      {booking.lateCheckout.computedFee !== booking.lateCheckout.fee &&
                        ` ${t(booking.lateCheckout.reason ? 'checkOut.originalFeeWithReason' : 'checkOut.originalFee', {
                          fee: formatMoney(booking.lateCheckout.computedFee),
                          reason: booking.lateCheckout.reason,
                        })}`}
                    </p>
                  )}
                  {booking.assignedRooms.length > 0 && (
                    <ul className="mt-3 space-y-2">
                      {booking.assignedRooms.map((room) => {
                        const cleaned = cleanedRooms.includes(room.id);
                        return (
                          <li key={room.id} className="flex items-center justify-between gap-3 rounded-lg bg-card p-2 pl-3">
                            <span className="text-sm font-semibold text-foreground">{t('checkOut.room', { number: room.roomNumber })}</span>
                            {cleaned ? (
                              <span className="flex items-center gap-1.5 pr-2 text-sm font-semibold text-emerald-700">
                                <CheckCircle2 className="size-4" aria-hidden /> {t('checkOut.cleaned')}
                              </span>
                            ) : (
                              <Button
                                variant="outline"
                                className="h-10 gap-1.5"
                                disabled={cleanRoom.isPending}
                                onClick={() =>
                                  cleanRoom.mutate(room.id, {
                                    onSuccess: () => setCleanedRooms((ids) => [...ids, room.id]),
                                  })
                                }
                              >
                                <Sparkles className="size-4" /> {t('checkOut.markCleaned')}
                              </Button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {cleanRoom.error && (
                    <p className="mt-2 text-sm text-destructive" role="alert">
                      {getApiErrorMessage(cleanRoom.error, t('checkOut.cleanError'))}
                    </p>
                  )}
                </div>
              </div>
            </section>
          ) : canCheckOut ? (
            <section className="rounded-xl border border-border bg-card p-4 sm:p-5" aria-label={t('checkOut.collect')}>
              {quote.isLoading ? (
                <LoadingState rows={2} label={t('checkOut.quoteLoading')} />
              ) : quote.error ? (
                <ErrorState
                  title={t('checkOut.quoteError')}
                  error={quote.error}
                  onRetry={() => void quote.refetch()}
                />
              ) : quote.data ? (
                <div className="space-y-4">
                  <div>
                    <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('checkOut.collect')}</h2>
                    {owes ? (
                      <dl className="mt-2 space-y-2">
                        {quote.data.lateFee && (
                          <div className="flex items-baseline justify-between gap-3">
                            <dt className="text-sm text-foreground">
                              {t('checkOut.lateFeeLine', { minutes: quote.data.minutesLate, percent: quote.data.lateFee.percent })}
                            </dt>
                            <dd className="text-2xl font-bold text-foreground">{formatMoney(quote.data.lateFee.amount)}</dd>
                          </div>
                        )}
                        {quote.data.addOnsDue > 0 && (
                          <div className="flex items-baseline justify-between gap-3">
                            <dt className="text-sm text-foreground">{t('checkOut.addOns')}</dt>
                            <dd className="text-2xl font-bold text-foreground">{formatMoney(quote.data.addOnsDue)}</dd>
                          </div>
                        )}
                      </dl>
                    ) : (
                      <p className="mt-1 text-base font-semibold text-emerald-700">{t('checkOut.nothingDue')}</p>
                    )}
                    {owes && (
                      <p className="mt-2 text-xs text-muted-foreground">
                        {t('checkOut.collectHint')}
                      </p>
                    )}
                  </div>

                  <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted p-3 text-sm">
                    <div>
                      <dt className="text-xs text-muted-foreground">{t('checkOut.scheduledAt')}</dt>
                      <dd className="font-semibold text-foreground">{formatDateTime(quote.data.scheduledAt)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">{t('checkOut.amountPaid')}</dt>
                      <dd className="font-semibold text-foreground">{formatMoney(quote.data.amountPaid)}</dd>
                    </div>
                  </dl>

                  {quote.data.early && (
                    <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                      {t('checkOut.early', { count: quote.data.releasedNights.length })}
                    </p>
                  )}

                  {quote.data.lateFee && adjusting && (
                    <div className="space-y-3 rounded-lg border border-border p-3">
                      <p className="text-sm font-semibold text-foreground">{t('checkOut.reduceFee')}</p>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="space-y-1">
                          <span className="text-xs font-semibold text-muted-foreground">
                            {t('checkOut.reducedAmount', { max: formatMoney(computedFee) })}
                          </span>
                          <Input
                            type="number"
                            inputMode="numeric"
                            min={0}
                            max={computedFee}
                            value={lateFeeAmount}
                            onChange={(event) => setLateFeeAmount(event.target.value)}
                            aria-invalid={amountInvalid}
                            className="h-10 text-sm"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-xs font-semibold text-muted-foreground">{t('checkOut.reasonRequired')}</span>
                          <Input
                            value={lateFeeReason}
                            onChange={(event) => setLateFeeReason(event.target.value)}
                            aria-invalid={reasonMissing}
                            className="h-10 text-sm"
                          />
                        </label>
                      </div>
                      {amountInvalid && (
                        <p className="text-xs text-destructive">{t('checkOut.amountRange', { max: formatMoney(computedFee) })}</p>
                      )}
                      {reasonMissing && <p className="text-xs text-destructive">{t('checkOut.reasonMissing')}</p>}
                      {fieldErrors['lateFee.amount'] && (
                        <p className="text-xs text-destructive">{fieldErrors['lateFee.amount']}</p>
                      )}
                    </div>
                  )}
                </div>
              ) : null}
            </section>
          ) : (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900" role="status">
              {t('checkOut.wrongStatus', { status: bookingStatusLabels[booking.status].label })}
            </p>
          )}

          {checkOut.error && !confirmOpen && (
            <ErrorState
              title={t('checkOut.failed')}
              error={checkOut.error}
              fallback={t('checkOut.failedFallback')}
              className="py-5"
            />
          )}

          <StickyActionBar info={canCheckOut && quote.data && owes ? t('checkOut.rememberCollect') : undefined}>
            <ActionBar
              primary={
                done || !canCheckOut ? (
                  <Button onClick={reset} className="h-11 px-6">
                    {t('checkOut.next')}
                  </Button>
                ) : (
                  <Button
                    className="h-11 gap-2 px-6"
                    disabled={checkOut.isPending || quote.isLoading || !!quote.error || !adjustmentValid}
                    onClick={() => setConfirmOpen(true)}
                  >
                    <LogOut className="size-4" /> {t('checkOut.submit')}
                  </Button>
                )
              }
              menu={[
                ...(canCheckOut && quote.data?.lateFee && !adjusting
                  ? [
                      {
                        label: t('checkOut.reduceFee'),
                        description: t('checkOut.reduceFeeDescription'),
                        onSelect: () => setAdjusting(true),
                      },
                    ]
                  : []),
                ...(canCheckOut && adjusting
                  ? [
                      {
                        label: t('checkOut.cancelReduce'),
                        description: t('checkOut.cancelReduceDescription'),
                        onSelect: () => {
                          setAdjusting(false);
                          setLateFeeAmount('');
                          setLateFeeReason('');
                        },
                      },
                    ]
                  : []),
                { label: t('checkOut.viewBooking'), href: `/staff/bookings/${booking.id}` },
                ...(done || !canCheckOut ? [] : [{ label: t('checkOut.another'), onSelect: reset }]),
              ]}
            />
          </StickyActionBar>

          <Dialog open={confirmOpen} onOpenChange={(open) => !checkOut.isPending && setConfirmOpen(open)}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{t('checkOut.confirmTitle', { name: booking.guestName })}</DialogTitle>
                <DialogDescription>
                  {t('checkOut.confirmDescription', {
                    code: booking.code,
                    rooms: booking.assignedRooms.map((room) => room.roomNumber).join(', '),
                  })}
                </DialogDescription>
              </DialogHeader>
              {owes && quote.data && (
                <div className="space-y-1 rounded-lg bg-muted p-3 text-sm">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('checkOut.collected')}</p>
                  {quote.data.lateFee && (
                    <p>
                      {t('checkOut.lateFeeLabel')}{' '}
                      <strong>{hasAdjustment ? formatMoney(Math.round(enteredFee)) : formatMoney(quote.data.lateFee.amount)}</strong>
                    </p>
                  )}
                  {quote.data.addOnsDue > 0 && (
                    <p>
                      {t('checkOut.addOnsLabel')} <strong>{formatMoney(quote.data.addOnsDue)}</strong>
                    </p>
                  )}
                </div>
              )}
              {checkOut.error && (
                <p className="text-sm text-destructive" role="alert">
                  {getApiErrorMessage(checkOut.error, t('checkOut.failedFallback'))}
                </p>
              )}
              <DialogFooter>
                <Button variant="outline" className="h-10" disabled={checkOut.isPending} onClick={() => setConfirmOpen(false)}>
                  {t('checkOut.cancel')}
                </Button>
                <Button className="h-10 gap-2" disabled={checkOut.isPending} onClick={doCheckOut}>
                  {checkOut.isPending && <Loader2 className="size-4 animate-spin" />}
                  {t('checkOut.submit')}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      )}
    </div>
  );
}

/** `?code=SR-…` (from the booking list and detail) opens the booking straight away; a new code remounts the form. */
function CodeParamPage() {
  const code = useSearchParams().get('code')?.trim() ?? '';
  return <StaffCheckOutPageContent key={code} initialCode={code} />;
}

export default function StaffCheckOutPage() {
  return (
    <Suspense fallback={null}>
      <CodeParamPage />
    </Suspense>
  );
}
