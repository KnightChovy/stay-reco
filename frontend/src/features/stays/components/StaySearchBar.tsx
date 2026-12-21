'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { addDays, differenceInCalendarDays, format, isSameDay, parseISO } from 'date-fns';
import { enUS, vi } from 'date-fns/locale';
import { useTranslation } from 'react-i18next';
import type { DateRange } from 'react-day-picker';
import type { HotelSearchResult } from '@stayreco/shared';
import { CalendarDays, MapPin, Minus, Plus, Search, Users } from 'lucide-react';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  buildSearchHref,
  dateInput,
  defaultStay,
  nightsBetween,
} from '../lib/params';
import { useBookingLimits } from '../api/stays-queries';
import { DestinationCombobox } from './DestinationCombobox';

type StaySearchParams = {
  destination: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  rooms: number;
};

type StaySearchBarProps = {
  initialDestination?: string;
  initialCheckIn?: string;
  initialCheckOut?: string;
  initialGuests?: number;
  initialRooms?: number;
  onSearch?: (params: StaySearchParams) => void;
  /** Hotel and room type pages change only the stay, so they hide the destination. */
  showDestination?: boolean;
  submitLabel?: string;
  /** One field under another whatever the screen width: for narrow places like the assistant chat. */
  stacked?: boolean;
  /** Offer hotels by name under the destination, picking one opening its page. Off where that would leave a flow. */
  suggestHotels?: boolean;
};

// text-base on phones keeps iOS from zooming into the field on focus.
const inputClass =
  'w-full min-w-0 border-0 bg-transparent p-0 text-base font-semibold text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-0 sm:text-sm';

const fieldLabel = 'flex items-center gap-1 text-xs font-semibold text-muted-foreground';

/** Compact stay search used on the landing page and the search results page (public customer area). */
export function StaySearchBar({
  initialDestination = 'Đà Nẵng',
  initialCheckIn,
  initialCheckOut,
  initialGuests,
  initialRooms,
  onSearch,
  showDestination = true,
  submitLabel,
  stacked = false,
  suggestHotels = true,
}: StaySearchBarProps) {
  const { t, i18n } = useTranslation('stays');
  const limits = useBookingLimits();
  const router = useRouter();
  const fallback = defaultStay(1, 2);
  const checkInStart = initialCheckIn ?? fallback.checkIn;
  const checkOutStart = initialCheckOut ?? fallback.checkOut;
  const [destination, setDestination] = useState(initialDestination);
  const [checkIn, setCheckIn] = useState(checkInStart);
  const [checkOut, setCheckOut] = useState(checkOutStart);
  const [guests, setGuests] = useState(initialGuests ?? fallback.guests);
  const [rooms, setRooms] = useState(initialRooms ?? fallback.rooms);
  const [range, setRange] = useState<DateRange | undefined>({
    from: parseISO(checkInStart),
    to: parseISO(checkOutStart),
  });

  const nights = nightsBetween(checkIn, checkOut);
  const disabled = nights <= 0 || (showDestination && !destination.trim());

  const handleRangeSelect = (next: DateRange | undefined) => {
    // A click after a complete range normally extends it; treat it as a new check-in instead.
    if (
      range?.from &&
      range.to &&
      next?.from &&
      next.to &&
      isSameDay(next.from, range.from) &&
      !isSameDay(next.to, range.to)
    ) {
      const start = next.to;
      setRange({ from: start });
      setCheckIn(format(start, 'yyyy-MM-dd'));
      setCheckOut(format(addDays(start, 1), 'yyyy-MM-dd'));
      return;
    }
    // A day picked far before the check-in makes a range longer than the backend takes: start again from that day.
    if (next?.from && next.to && differenceInCalendarDays(next.to, next.from) > limits.maxNights) {
      setRange({ from: next.from });
      setCheckIn(format(next.from, 'yyyy-MM-dd'));
      setCheckOut(format(addDays(next.from, 1), 'yyyy-MM-dd'));
      return;
    }
    setRange(next);
    if (!next?.from) return;
    setCheckIn(format(next.from, 'yyyy-MM-dd'));
    setCheckOut(format(next.to ?? addDays(next.from, 1), 'yyyy-MM-dd'));
  };

  // Same limits as the backend (`GET /booking-limits`, stays/offer.ts) and the mobile app: check-in from today to
  // `maxDaysAhead` days ahead; once a check-in is picked, check-out at most `maxNights` nights after it.
  const today = parseISO(dateInput(0));
  const disabledDays =
    range?.from && !range.to
      ? [{ before: today }, { after: addDays(range.from, limits.maxNights) }]
      : [{ before: today }, { after: addDays(today, limits.maxDaysAhead) }];

  const dateLabel = range?.from
    ? range.to
      ? `${format(range.from, 'dd/MM')} – ${format(range.to, 'dd/MM')}`
      : t('searchBar.pickCheckOut', { date: format(range.from, 'dd/MM/yyyy') })
    : t('searchBar.pickDates');

  const handleSearch = () => {
    if (disabled) return;
    const params: StaySearchParams = {
      destination: destination.trim(),
      checkIn,
      checkOut,
      guests,
      rooms,
    };
    if (onSearch) {
      onSearch(params);
      return;
    }
    router.push(buildSearchHref(params));
  };

  const handlePickHotel = (hotel: HotelSearchResult) => {
    const stay = new URLSearchParams({ guests: String(guests), rooms: String(rooms) });
    if (nights > 0) {
      stay.set('checkIn', checkIn);
      stay.set('checkOut', checkOut);
    }
    router.push(`/hotels/${hotel.id}?${stay}`);
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-1.5 shadow-[0_8px_30px_rgba(20,45,66,0.08)]">
      <div
        className={cn(
          'grid grid-cols-1 divide-y divide-border',
          stacked
            ? ''
            : showDestination
            ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1.1fr)_auto]'
              : 'lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1.1fr)_auto]',
          !stacked && 'sm:grid-cols-2 sm:divide-y-0 lg:divide-x',
        )}
      >
        {showDestination && (
          <DestinationCombobox
            value={destination}
            onValueChange={setDestination}
            onPickHotel={handlePickHotel}
            onSubmit={handleSearch}
            stay={{ checkIn, checkOut, guests, rooms }}
            suggestHotels={suggestHotels}
            inputClassName={inputClass}
            label={
              <>
                <MapPin className="size-3.5" aria-hidden /> {t('searchBar.destination')}
              </>
            }
          />
        )}

        <Popover>
          <PopoverTrigger className="group flex min-h-14 min-w-0 flex-col justify-center gap-1 rounded-xl px-3 py-2 text-left transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary">
            <span className={fieldLabel}>
              <CalendarDays className="size-3.5 shrink-0" aria-hidden /> {t('searchBar.dates')}
            </span>
            <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-foreground">
              <span className="truncate">{dateLabel}</span>
              {nights > 0 && (
                <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                  {t('units.nights', { count: nights })}
                </span>
              )}
            </span>
          </PopoverTrigger>
          <PopoverContent align="start" sideOffset={8} className="w-auto rounded-xl p-2">
            <Calendar
              mode="range"
              selected={range}
              onSelect={handleRangeSelect}
              locale={i18n.language === 'en' ? enUS : vi}
              numberOfMonths={1}
              disabled={disabledDays}
              className="[--cell-size:--spacing(8)]"
            />
          </PopoverContent>
        </Popover>

        <Popover>
          <PopoverTrigger className="group flex min-h-14 min-w-0 flex-col justify-center gap-1 rounded-xl px-3 py-2 text-left transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary">
            <span className={cn(fieldLabel, 'whitespace-nowrap')}>
              <Users className="size-3.5 shrink-0" aria-hidden /> {t('searchBar.guestsAndRooms')}
            </span>
            <span className="truncate text-sm font-semibold text-foreground">
              {t('units.guests', { count: guests })} · {t('units.rooms', { count: rooms })}
            </span>
          </PopoverTrigger>
          <PopoverContent align="end" sideOffset={8} className="w-64 rounded-xl p-3">
            <div className="flex flex-col gap-3">
              {/* At least one guest per room, as the backend checks (stayQuerySchema) and the mobile app enforces. */}
              <Stepper label={t('searchBar.guests')} value={guests} min={rooms} max={limits.maxGuests} onChange={setGuests} />
              <Stepper label={t('searchBar.rooms')} value={rooms} min={1} max={Math.min(limits.maxRooms, guests)} onChange={setRooms} />
            </div>
          </PopoverContent>
        </Popover>

        <div className={cn('flex min-w-0 items-center p-1', !stacked && 'sm:col-span-2 lg:col-span-1')}>
          <Button
            type="button"
            onClick={handleSearch}
            disabled={disabled}
            className="h-full min-h-11 w-full gap-2 rounded-xl px-5 text-sm font-semibold whitespace-nowrap shadow-xs"
          >
            <Search className="size-4 shrink-0" aria-hidden />
            <span>{submitLabel ?? t('searchBar.submit')}</span>
          </Button>
        </div>
      </div>
    </div>
  );
}

function Stepper({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const { t } = useTranslation('stays');
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm font-medium text-foreground">{label}</span>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-8 rounded-full"
          disabled={value <= min}
          onClick={() => onChange(Math.max(min, value - 1))}
          aria-label={t('searchBar.decrease', { label: label.toLowerCase() })}
        >
          <Minus className="size-4" aria-hidden />
        </Button>
        <span className="w-6 text-center text-sm font-semibold tabular-nums" aria-live="polite">
          {value}
        </span>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-8 rounded-full"
          disabled={value >= max}
          onClick={() => onChange(Math.min(max, value + 1))}
          aria-label={t('searchBar.increase', { label: label.toLowerCase() })}
        >
          <Plus className="size-4" aria-hidden />
        </Button>
      </div>
    </div>
  );
}
