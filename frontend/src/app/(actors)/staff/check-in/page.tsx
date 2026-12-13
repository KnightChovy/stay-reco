'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Loader2, Lock, UserCheck } from 'lucide-react';
import type { RoomOption } from '@stayreco/shared';
import { ActionBar } from '@/components/common/ActionBar';
import { ErrorState, LoadingState } from '@/components/common/StateViews';
import { Button } from '@/components/ui/button';
import { getApiErrorCode } from '@/lib/api-error';
import { cn } from '@/lib/utils';
import { useStaffHotel } from '@/features/staff/components/StaffHotelProvider';
import { useBookingLookup, useCheckIn, useHotelBookings, useRoomOptions, useRoomTypes } from '@/features/staff/api/staff-queries';
import {
  bookingStatusLabels,
  formatCalendarDate,
  formatDateTime,
  formatMoney,
  paymentStatusLabels,
  roomStatusLabels,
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
} from '@/features/staff/front-desk/DeskParts';

function StaffCheckInPageContent({ initialCode }: { initialCode: string }) {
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
  const [chosenRooms, setChosenRooms] = useState<string[] | null>(null);

  const lookup = useBookingLookup(hotelId, lookupQuery ?? {}, !!lookupQuery);
  const booking = lookup.data;
  const arrivals = useHotelBookings(hotelId, { status: ['CONFIRMED'], checkInTo: today, pageSize: 50, sort: 'check-in-asc' });

  const canCheckIn = booking?.status === 'CONFIRMED' && booking.paymentStatus === 'PAID';
  const checkIn = useCheckIn();
  const done = booking?.status === 'CHECKED_IN';
  // Once the mutation succeeded the booking is CHECKED_IN; do not refetch room options (they would 409).
  const roomOptions = useRoomOptions(booking?.id, !!canCheckIn && !checkIn.isSuccess);

  // Each booked room type needs exactly as many rooms as it booked (BR-10).
  const quotas = new Map<string, number>((booking?.items ?? []).map((item) => [item.roomType.id, item.rooms]));
  const multiType = quotas.size > 1;
  const typeName = (id: string) => booking?.items.find((item) => item.roomType.id === id)?.roomType.name ?? '';
  const held = roomOptions.data?.held ?? [];
  const available = roomOptions.data?.available ?? [];
  // Backend offers free upgrades only for a booked type short of rooms (decision 13/12); they fill the rooms it lacks.
  const upgrades = roomOptions.data?.upgrades ?? [];
  const roomTypes = useRoomTypes(upgrades.length > 0 ? hotelId : undefined);
  const upgradeTypeIds = [...new Set(upgrades.map((room) => room.roomTypeId))];

  // Prefer held rooms that are physically AVAILABLE (a held room may still be CLEANING), then other free rooms.
  const defaultRooms = [...quotas.entries()].flatMap(([typeId, quota]) =>
    [...held.filter((room) => room.status === 'AVAILABLE'), ...available]
      .filter((room) => room.roomTypeId === typeId)
      .slice(0, quota)
      .map((room) => room.id),
  );
  const selectedRooms = chosenRooms ?? defaultRooms;
  const countOf = (typeId: string) =>
    [...held, ...available].filter((room) => room.roomTypeId === typeId && selectedRooms.includes(room.id)).length;
  const roomsReady =
    !!booking &&
    selectedRooms.length === booking.rooms &&
    [...quotas.entries()].every(([typeId, quota]) => countOf(typeId) <= quota);

  const submitLookup = (raw: string = input) => {
    const value = raw.trim();
    if (!value) return;
    setChosenRooms(null);
    checkIn.reset();
    if (isPhoneSearch(value)) {
      setPhone(value);
      setLookupQuery(null);
    } else {
      setPhone(null);
      setLookupQuery(value.includes('.') ? { qrToken: value } : { code: value });
    }
  };

  const reset = () => {
    setInput('');
    setLookupQuery(null);
    setPhone(null);
    setChosenRooms(null);
    checkIn.reset();
  };

  const toggleRoom = (room: RoomOption) => {
    if (selectedRooms.includes(room.id)) {
      setChosenRooms(selectedRooms.filter((id) => id !== room.id));
      return;
    }
    const full = selectedRooms.length >= (booking?.rooms ?? 0);
    const quota = quotas.get(room.roomTypeId);
    if (quota === undefined) {
      // An upgrade room: only while a booked room is still missing.
      if (!full) setChosenRooms([...selectedRooms, room.id]);
      return;
    }
    if (quota === 1 && countOf(room.roomTypeId) === 1) {
      // One room of this type: tapping another replaces it, one tap instead of two.
      const others = selectedRooms.filter(
        (id) => ![...held, ...available].some((o) => o.id === id && o.roomTypeId === room.roomTypeId),
      );
      setChosenRooms([...others, room.id]);
      return;
    }
    if (countOf(room.roomTypeId) >= quota || full) return;
    setChosenRooms([...selectedRooms, room.id]);
  };

  const errorCode = checkIn.error ? getApiErrorCode(checkIn.error) : undefined;

  // Arrivals today, late ones first.
  const lateRows = (arrivals.data?.bookings ?? []).filter((row) => row.checkIn < today && row.checkOut > today);
  const todayRows = (arrivals.data?.bookings ?? []).filter((row) => row.checkIn === today);

  return (
    <div className="space-y-5">
      <DeskHeader
        icon={UserCheck}
        title={t('checkIn.title')}
        description={t('checkIn.description')}
        hotelName={hotel?.summary.name}
      />

      <LookupBar
        value={input}
        onChange={setInput}
        onSubmit={submitLookup}
        loading={lookup.isFetching}
        placeholder={t('checkIn.lookupPlaceholder')}
      />

      {lookup.error && (
        <ErrorState
          title={t('checkIn.notFound')}
          error={lookup.error}
          fallback={t('checkIn.notFoundFallback')}
          onRetry={() => void lookup.refetch()}
          action={
            <Button variant="ghost" className="h-10" onClick={reset}>
              {t('checkIn.pickFromList')}
            </Button>
          }
        />
      )}

      {phone && (
        <PhoneResults
          hotelId={hotelId}
          phone={phone}
          status={['CONFIRMED']}
          onPick={(row) => {
            setInput(row.code);
            submitLookup(row.code);
          }}
        />
      )}

      {!lookupQuery && !phone && (
        <DeskListShell
          title={t('checkIn.arrivalsTitle')}
          loading={arrivals.isLoading || !hotelId}
          error={arrivals.error}
          onRetry={() => void arrivals.refetch()}
          empty={{ title: t('checkIn.arrivalsEmpty'), description: t('checkIn.arrivalsEmptyDescription') }}
          groups={[
            { title: t('checkIn.groupLate'), rows: lateRows, tone: 'warning' },
            { title: t('checkIn.groupToday'), rows: todayRows, tone: 'info' },
          ]}
          renderPill={(row, group) =>
            row.paymentStatus !== 'PAID' ? (
              <TonePillText tone={paymentStatusLabels[row.paymentStatus].tone}>
                {paymentStatusLabels[row.paymentStatus].label}
              </TonePillText>
            ) : (
              <TonePillText tone={group.tone}>
                {row.checkIn < today ? t('checkIn.lateDays', { count: daysBetween(row.checkIn, today) }) : t('checkIn.paid')}
              </TonePillText>
            )
          }
          onPick={(row) => {
            setInput(row.code);
            submitLookup(row.code);
          }}
        />
      )}

      {booking && (
        <div className="mx-auto max-w-3xl space-y-4">
          <section className="rounded-xl border border-border bg-card p-4 sm:p-5" aria-label={t('checkIn.bookingInfo')}>
            <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
              <div className="min-w-0">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('checkIn.guestLabel')}</span>
                <p className="truncate text-xl font-bold text-foreground">{booking.guestName}</p>
                <p className="text-sm text-muted-foreground">
                  <span className="font-mono">{booking.code}</span> · {booking.contactPhone}
                </p>
              </div>
              {booking.status === 'CONFIRMED' ? (
                <TonePillText tone={paymentStatusLabels[booking.paymentStatus].tone}>
                  {bookingStatusLabels[booking.status].label} · {paymentStatusLabels[booking.paymentStatus].label}
                </TonePillText>
              ) : (
                <TonePillText tone={bookingStatusLabels[booking.status].tone}>
                  {bookingStatusLabels[booking.status].label}
                </TonePillText>
              )}
            </div>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field label={t('checkIn.fields.rooms')} hint={t('checkIn.fields.guests', { count: booking.guests })}>
                {booking.items.map((item) => `${item.rooms} × ${item.roomType.name}`).join(', ')}
              </Field>
              <Field label={t('checkIn.fields.stay')} hint={t('checkIn.fields.nights', { count: booking.nights })}>
                {formatCalendarDate(booking.checkIn)} → {formatCalendarDate(booking.checkOut)}
              </Field>
              <Field label={t('checkIn.fields.payment')} hint={booking.paidAt ? t('checkIn.fields.paidAt', { time: formatDateTime(booking.paidAt) }) : undefined}>
                {formatMoney(booking.totalAmount)}
              </Field>
            </div>
            {(booking.arrivalTime || booking.specialRequests) && (
              <div className="mt-4 space-y-1 rounded-lg bg-muted p-3 text-sm text-foreground">
                {booking.arrivalTime && <p>{t('checkIn.arrivalTime')} <strong>{booking.arrivalTime}</strong></p>}
                {booking.specialRequests && <p>{t('checkIn.requests', { text: booking.specialRequests })}</p>}
              </div>
            )}
          </section>

          {done ? (
            <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 sm:p-5" role="status">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-emerald-700" aria-hidden />
                <div>
                  <h2 className="text-base font-bold text-emerald-900">{t('checkIn.doneTitle')}</h2>
                  <p className="mt-1 text-sm text-emerald-900">
                    {t('checkIn.assigned')}{' '}
                    <strong>
                      {booking.assignedRooms.length > 0 ? booking.assignedRooms.map((room) => room.roomNumber).join(', ') : '—'}
                    </strong>
                    {t('checkIn.doneHint')}
                  </p>
                </div>
              </div>
            </section>
          ) : canCheckIn ? (
            <section className="rounded-xl border border-border bg-card p-4 sm:p-5" aria-label={t('checkIn.assignTitle')}>
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-bold text-foreground">{t('checkIn.assignTitle')}</h2>
                <span className="text-sm text-muted-foreground">
                  {t('checkIn.selected')} <strong className="text-foreground">{selectedRooms.length}</strong>/{booking.rooms}
                </span>
              </div>
              {roomOptions.isLoading ? (
                <LoadingState rows={2} className="mt-3" label={t('checkIn.loadingRooms')} />
              ) : roomOptions.error ? (
                <ErrorState
                  className="mt-3"
                  title={t('checkIn.roomsError')}
                  error={roomOptions.error}
                  onRetry={() => void roomOptions.refetch()}
                />
              ) : (
                <div className="mt-3 space-y-4">
                  {[...quotas.entries()].map(([typeId, quota]) => {
                    const options = [...held, ...available].filter((room) => room.roomTypeId === typeId);
                    return (
                      <div key={typeId}>
                        {multiType && (
                          <p className="mb-2 text-xs font-semibold text-muted-foreground">
                            {t('checkIn.pickQuota', { type: typeName(typeId), count: quota })}
                          </p>
                        )}
                        {options.length === 0 ? (
                          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                            {t('checkIn.noRoomsForType')}
                          </p>
                        ) : (
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                            {options.map((room) => {
                              const isHeld = held.some((h) => h.id === room.id);
                              const blocked = room.status !== 'AVAILABLE';
                              return (
                                <RoomChoice
                                  key={room.id}
                                  room={room}
                                  held={isHeld}
                                  selected={selectedRooms.includes(room.id)}
                                  disabled={blocked}
                                  onClick={() => toggleRoom(room)}
                                />
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {upgrades.length > 0 && (
                    <div>
                      <p className="text-sm font-bold text-foreground">{t('checkIn.upgradesTitle')}</p>
                      <p className="mb-2 text-xs text-muted-foreground">{t('checkIn.upgradesHint')}</p>
                      {upgradeTypeIds.map((typeId) => (
                        <div key={typeId} className="mb-2">
                          <p className="mb-2 text-xs font-semibold text-muted-foreground">
                            {roomTypes.data?.find((type) => type.id === typeId)?.name ?? ''}
                          </p>
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                            {upgrades
                              .filter((room) => room.roomTypeId === typeId)
                              .map((room) => (
                                <RoomChoice
                                  key={room.id}
                                  room={room}
                                  held={false}
                                  upgrade
                                  selected={selectedRooms.includes(room.id)}
                                  disabled={room.status !== 'AVAILABLE'}
                                  onClick={() => toggleRoom(room)}
                                />
                              ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {upgrades.length === 0 && held.some((room) => room.status !== 'AVAILABLE') && (
                    <p className="text-xs text-muted-foreground">
                      {t('checkIn.heldNotReady')}
                    </p>
                  )}
                </div>
              )}
            </section>
          ) : (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900" role="status">
              {booking.status === 'CONFIRMED'
                ? t('checkIn.unpaid')
                : t('checkIn.wrongStatus', { status: bookingStatusLabels[booking.status].label })}
            </p>
          )}

          {checkIn.error && (
            <ErrorState
              title={t('checkIn.failed')}
              error={checkIn.error}
              fallback={t('checkIn.failedFallback')}
              className="py-5"
            />
          )}
          {errorCode === 'CHECK_IN_NOT_OPEN' && (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900" role="status">
              {t('checkIn.notOpen', { date: formatCalendarDate(booking.checkIn) })}
            </p>
          )}
          {errorCode === 'ROOM_NOT_ASSIGNABLE' && (
            <p className="text-sm text-muted-foreground">{t('checkIn.reselect')}</p>
          )}

          <StickyActionBar
            info={
              done
                ? t('checkIn.info.done')
                : canCheckIn
                  ? roomsReady
                    ? t('checkIn.info.ready')
                    : t('checkIn.info.pick', { count: booking.rooms })
                  : undefined
            }
          >
            <ActionBar
              primary={
                done ? (
                  <Button onClick={reset} className="h-11 px-6">
                    {t('checkIn.next')}
                  </Button>
                ) : canCheckIn ? (
                  <Button
                    className="h-11 gap-2 px-6"
                    disabled={!roomsReady || checkIn.isPending}
                    onClick={() => checkIn.mutate({ bookingId: booking.id, roomIds: selectedRooms })}
                  >
                    {checkIn.isPending ? <Loader2 className="size-4 animate-spin" /> : <UserCheck className="size-4" />}
                    {t('checkIn.submit')}
                  </Button>
                ) : (
                  <Button variant="outline" onClick={reset} className="h-11 px-6">
                    {t('checkIn.another')}
                  </Button>
                )
              }
              menu={[
                { label: t('checkIn.viewBooking'), href: `/staff/bookings/${booking.id}` },
                ...(done || !canCheckIn ? [] : [{ label: t('checkIn.another'), description: t('checkIn.anotherDescription'), onSelect: reset }]),
              ]}
            />
          </StickyActionBar>
        </div>
      )}
    </div>
  );
}

function RoomChoice({
  room,
  held,
  upgrade,
  selected,
  disabled,
  onClick,
}: {
  room: RoomOption;
  held: boolean;
  upgrade?: boolean;
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  const { t } = useTranslation('staff');
  const label = roomStatusLabels[room.status].label;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      className={cn(
        'flex min-h-14 items-center justify-between gap-2 rounded-lg border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring',
        selected
          ? 'border-primary bg-primary/5'
          : disabled
            ? 'cursor-not-allowed border-border bg-muted opacity-70'
            : 'border-border bg-card hover:bg-muted',
      )}
    >
      <span className="min-w-0">
        <span className="block text-sm font-bold text-foreground">{t('checkIn.room', { number: room.roomNumber })}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {held ? t('checkIn.heldPrefix') : ''}
          {upgrade ? t('checkIn.upgradePrefix') : ''}
          {label}
        </span>
      </span>
      {disabled ? (
        <Lock className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      ) : (
        <span
          className={cn(
            'flex size-6 shrink-0 items-center justify-center rounded-full border',
            selected ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-transparent',
          )}
          aria-hidden
        >
          <CheckCircle2 className="size-4" />
        </span>
      )}
    </button>
  );
}

/** `?code=SR-…` (from the booking list and detail) opens the booking straight away; a new code remounts the form. */
function CodeParamPage() {
  const code = useSearchParams().get('code')?.trim() ?? '';
  return <StaffCheckInPageContent key={code} initialCode={code} />;
}

export default function StaffCheckInPage() {
  return (
    <Suspense fallback={null}>
      <CodeParamPage />
    </Suspense>
  );
}
