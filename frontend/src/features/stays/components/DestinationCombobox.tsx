'use client';

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import Image from 'next/image';
import { useTranslation } from 'react-i18next';
import { regionOf, type HotelSearchResult, type StayQuery } from '@stayreco/shared';
import { Building2, Loader2, MapPin, Star, X } from 'lucide-react';
import { useDebounce } from '@/hooks/use-debounce';
import { cn } from '@/lib/utils';
import { useDestinations, useHotelSuggestions } from '../api/stays-queries';
import { matchRank } from '../lib/destination-match';

type Option =
  | { key: string; kind: 'city'; city: string; hotelCount: number; imageUrl: string | null }
  | { key: string; kind: 'hotel'; hotel: HotelSearchResult };

const POPULAR = 8;
const MATCHES = 5;

/**
 * The destination box of the stay search, after Traveloka's: on focus it lists the popular cities (`GET
 * /destinations`); once the customer types, the cities whose name matches (filtered here, accents ignored, a match at
 * the start first), then the hotels with rooms free for the stay whose name or city matches (`GET /hotels`, ordered
 * by `hotelRank`). A city fills the box; a hotel opens its page through `onPickHotel`. Free text still works: Enter
 * without a highlighted row searches what was typed.
 */
export function DestinationCombobox({
  value,
  onValueChange,
  onPickHotel,
  onSubmit,
  stay,
  suggestHotels = true,
  label,
  inputClassName,
}: {
  value: string;
  onValueChange: (value: string) => void;
  onPickHotel: (hotel: HotelSearchResult) => void;
  /** Enter with no row highlighted. */
  onSubmit: () => void;
  /** The dates and guests chosen: hotels are offered only with rooms free then. */
  stay: StayQuery;
  /** Off where leaving the page for a hotel makes no sense (the assistant's trip form). */
  suggestHotels?: boolean;
  label: ReactNode;
  inputClassName?: string;
}) {
  const { t } = useTranslation('stays');
  const id = useId();
  const inputId = `${id}-input`;
  const listId = `${id}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  // Until the customer types, the box keeps the city it had and the list shows the popular ones.
  const [typed, setTyped] = useState(false);
  const [active, setActive] = useState(-1);

  const query = typed ? value.trim() : '';
  const debounced = useDebounce(query, 200);
  // Every city on sale (the endpoint's most), the most hotels first: the popular ones are its head.
  const destinations = useDestinations(20);
  const hotelMatches = useHotelSuggestions(debounced, stay, MATCHES, suggestHotels);
  // The hotels shown belong to the text typed, or to one typed just before while the next loads.
  const waiting = suggestHotels && query !== '' && (debounced !== query || hotelMatches.isFetching);

  const cityOption = (item: { city: string; hotelCount: number; coverImageUrl: string | null }): Option => ({
    key: `city:${item.city}`,
    kind: 'city',
    city: item.city,
    hotelCount: item.hotelCount,
    imageUrl: item.coverImageUrl,
  });
  const all = destinations.data ?? [];
  const options: Option[] = query
    ? [
        ...all
          .flatMap((item) => {
            const rank = matchRank(item.city, query);
            return rank === null ? [] : [{ item, rank }];
          })
          // Stable sort: within a rank, the most hotels first, as the endpoint lists them.
          .sort((a, b) => a.rank - b.rank)
          .slice(0, MATCHES)
          .map(({ item }) => cityOption(item)),
        ...(suggestHotels && query ? (hotelMatches.data ?? []) : []).map(
          (hotel): Option => ({ key: `hotel:${hotel.id}`, kind: 'hotel', hotel }),
        ),
      ]
    : all.slice(0, POPULAR).map(cityOption);
  const cities = options.filter((option) => option.kind === 'city');
  const hotels = options.filter((option) => option.kind === 'hotel');
  const noMatch = query !== '' && !waiting && !destinations.isLoading && options.length === 0;
  const failed = options.length === 0 && (query ? hotelMatches.isError : destinations.isError);
  const loading = options.length === 0 && (query ? waiting : destinations.isLoading);
  const expanded = open && (options.length > 0 || loading || noMatch || failed);

  const close = () => {
    setOpen(false);
    setActive(-1);
  };

  const pick = (option: Option) => {
    close();
    setTyped(false);
    if (option.kind === 'city') onValueChange(option.city);
    else onPickHotel(option.hotel);
  };

  const move = (step: 1 | -1) => {
    setOpen(true);
    if (options.length === 0) return;
    setActive((current) => (current < 0 && step < 0 ? options.length - 1 : (current + step + options.length) % options.length));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        move(1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        move(-1);
        break;
      case 'Enter':
        event.preventDefault();
        if (expanded && active >= 0 && options[active]) pick(options[active]);
        else {
          close();
          onSubmit();
        }
        break;
      case 'Escape':
        if (expanded) {
          event.preventDefault();
          close();
        }
        break;
    }
  };

  const renderOption = (option: Option) => {
    const index = options.indexOf(option);
    const isCity = option.kind === 'city';
    const name = isCity ? option.city : option.hotel.name;
    const imageUrl = isCity ? option.imageUrl : option.hotel.coverImageUrl;
    const Icon = isCity ? MapPin : Building2;
    const region = isCity ? regionOf(option.city) : null;
    return (
      <li
        key={option.key}
        id={`${listId}-${index}`}
        role="option"
        aria-selected={index === active}
        // Keeps the focus in the box, so the list does not close before the click lands.
        onMouseDown={(event) => event.preventDefault()}
        onMouseMove={() => index !== active && setActive(index)}
        onClick={() => pick(option)}
        className={cn(
          'flex min-h-12 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm',
          index === active && 'bg-primary/8',
        )}
      >
        {imageUrl ? (
          <Image src={imageUrl} alt="" width={40} height={40} className="size-10 shrink-0 rounded-md object-cover" />
        ) : (
          <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
            <Icon className="size-4" aria-hidden />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold text-foreground">
            <Highlight text={name} query={query} />
          </span>
          <span className="block truncate text-xs text-muted-foreground">
            {isCity
              ? `${t('searchBar.suggest.hotelCount', { count: option.hotelCount })} · ${t(`searchBar.suggest.regions.${region}`)}`
              : [option.hotel.city, option.hotel.address].filter(Boolean).join(' · ')}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          {/* The group heading says the same; on a phone the row needs the room. */}
          <span className="hidden rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary sm:inline">
            {isCity ? t('searchBar.suggest.cityBadge') : t('searchBar.suggest.hotelBadge')}
          </span>
          {!isCity && option.hotel.starRating ? (
            <span className="flex items-center gap-0.5 text-[11px] font-medium text-muted-foreground">
              {option.hotel.starRating}
              <Star className="size-3 fill-amber-400 text-amber-400" aria-hidden />
              <span className="sr-only">{t('searchBar.suggest.stars', { count: option.hotel.starRating })}</span>
            </span>
          ) : null}
        </span>
      </li>
    );
  };

  const group = (title: string, items: Option[]) =>
    items.length > 0 && (
      <li role="presentation">
        <p className="px-2.5 pt-2 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase" aria-hidden>
          {title}
        </p>
        <ul role="group" aria-label={title}>
          {items.map(renderOption)}
        </ul>
      </li>
    );

  return (
    <div className="relative min-w-0">
      <div className="group flex min-h-14 min-w-0 flex-col justify-center gap-1 rounded-xl px-3 py-2 transition-colors hover:bg-muted">
        <label htmlFor={inputId} className="flex items-center gap-1 text-xs font-semibold text-muted-foreground">
          {label}
        </label>
        <div className="flex min-w-0 items-center gap-1">
          <input
            ref={inputRef}
            id={inputId}
            type="text"
            role="combobox"
            aria-expanded={expanded}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
            autoComplete="off"
            maxLength={100}
            value={value}
            onChange={(event) => {
              onValueChange(event.target.value);
              setTyped(true);
              setActive(-1);
              setOpen(true);
            }}
            onFocus={(event) => {
              setTyped(false);
              setOpen(true);
              // Typing replaces the city already there, as on Traveloka.
              event.currentTarget.select();
            }}
            onClick={() => setOpen(true)}
            onBlur={close}
            onKeyDown={onKeyDown}
            className={inputClassName}
            placeholder={t('searchBar.destinationPlaceholder')}
          />
          {waiting && <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden />}
          {/* Only while the box has focus, so the city is not cut short the rest of the time. */}
          {value && (
            <button
              type="button"
              aria-label={t('searchBar.suggest.clear')}
              // Keeps the focus in the box while clearing it.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                onValueChange('');
                setTyped(true);
                setActive(-1);
                setOpen(true);
                inputRef.current?.focus();
              }}
              className="-my-2 -mr-2 hidden size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground group-focus-within:flex hover:bg-background hover:text-foreground"
            >
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>
      </div>

      <div
        className={cn(
          'absolute top-full left-0 z-40 mt-2 w-full overflow-y-auto overscroll-contain rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg sm:w-[26rem]',
          'max-h-[min(26rem,60vh)]',
          !expanded && 'hidden',
        )}
      >
        <ul id={listId} role="listbox" aria-label={t('searchBar.destination')}>
          {query ? (
            <>
              {group(t('searchBar.suggest.cities'), cities)}
              {group(t('searchBar.suggest.hotels'), hotels)}
            </>
          ) : (
            group(t('searchBar.suggest.popular'), cities)
          )}
          {(loading || noMatch || failed) && (
            <li role="presentation">
              <p className="flex items-center gap-2 px-2.5 py-3 text-sm text-muted-foreground" role="status">
                {loading ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden /> {t('searchBar.suggest.loading')}
                  </>
                ) : failed ? (
                  t('searchBar.suggest.error')
                ) : (
                  t('searchBar.suggest.noMatch', { query })
                )}
              </p>
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}

/** One character without its Vietnamese marks, lowercase; `đ` → `d`. Keeps one output per input character. */
function fold(char: string) {
  return char.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();
}

/** `text` with the first part matching `query` (accents ignored) in bold, as Traveloka marks what was typed. */
function Highlight({ text, query }: { text: string; query: string }) {
  const needle = [...query].map(fold).join('');
  if (!needle) return <>{text}</>;
  const chars = [...text];
  const folded = chars.map(fold);
  // Start of each original character in the folded string.
  const starts: number[] = [];
  let length = 0;
  for (const part of folded) {
    starts.push(length);
    length += part.length;
  }
  const at = folded.join('').indexOf(needle);
  if (at < 0) return <>{text}</>;
  const from = starts.findIndex((start) => start >= at);
  let to = from;
  while (to < chars.length && starts[to] < at + needle.length) to += 1;
  if (from < 0) return <>{text}</>;
  return (
    <>
      {chars.slice(0, from).join('')}
      <mark className="bg-transparent font-bold text-primary">{chars.slice(from, to).join('')}</mark>
      {chars.slice(to).join('')}
    </>
  );
}
