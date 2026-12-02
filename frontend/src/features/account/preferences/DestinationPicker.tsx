'use client';

import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import Image from 'next/image';
import { useTranslation } from 'react-i18next';
import { placeKey, type Destination } from '@stayreco/shared';
import { Building2, Loader2, MapPin, Plus, Search, Star, TriangleAlert, X } from 'lucide-react';
import { useDebounce } from '@/hooks/use-debounce';
import { cn } from '@/lib/utils';
import { useDestinations } from '@/features/stays/api/stays-queries';
import { usePlaceSuggestions } from '@/features/account/api/places-queries';
import type { PlaceSuggestion } from '@/types/places.type';

/**
 * "Điểm đến": up to `max` cities in order, the first one preferred. Only cities with hotels on StayReco can be picked
 * (plan step 4: no free text, a typo used to be saved as a city). Typing filters them and, from VietMap, suggests
 * tourist places; a place is offered only when it lies in one of those cities and is saved as that city (Bà Nà Hills →
 * Đà Nẵng), because the recommender matches each hotel's `city`. Without VietMap (no key, quota) the cities still work.
 * A city saved before this rule that is no longer in the list stays as a chip until removed.
 */

type Option = {
  key: string;
  kind: 'stay' | 'place';
  label: string;
  detail: string;
  /** What is added to the list when this option is picked. */
  city: string;
  imageUrl?: string | null;
  taken: boolean;
};

/** The StayReco city a VietMap place lies in (the longest name found in it, or its province); null when none. */
function cityOf(place: PlaceSuggestion, stayCities: string[]) {
  const haystack = ` ${placeKey(`${place.name} ${place.address}`)} `;
  const province = place.province ? placeKey(place.province) : '';
  return (
    stayCities
      .filter((city) => {
        const key = placeKey(city);
        return haystack.includes(` ${key} `) || (province !== '' && key === province);
      })
      .sort((a, b) => b.length - a.length)[0] ?? null
  );
}

const QUICK_PICKS = 6;

export function DestinationPicker({
  value,
  onChange,
  max,
  labelledBy,
  describedBy,
  inline = false,
  missingStyle = [],
  styles = [],
}: {
  value: string[];
  onChange: (cities: string[]) => void;
  max: number;
  labelledBy: string;
  describedBy?: string;
  /**
   * The list always shown under the search box instead of a dropdown, every city when nothing is typed. For a
   * scrolling container (the onboarding dialog), where a floating list would be cut off.
   */
  inline?: boolean;
  /** Picked cities with no hotel of any chosen style (`useCitiesWithoutStyle`): marked, with the reason in words. */
  missingStyle?: string[];
  /** The chosen style ids, named in that reason. */
  styles?: string[];
}) {
  const { t } = useTranslation('account');
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const debounced = useDebounce(query.trim(), 300);
  const destinations = useDestinations(20);
  const places = usePlaceSuggestions(debounced);

  const full = value.length >= max;
  const selectedKeys = useMemo(() => new Set(value.map(placeKey)), [value]);
  const stayList = useMemo<Destination[]>(() => destinations.data ?? [], [destinations.data]);
  const stayCities = useMemo(() => stayList.map((item) => item.city), [stayList]);
  const typedKey = placeKey(query);
  const missingKeys = new Set(missingStyle.map(placeKey));
  const styleNames = styles.map((id) => t(`preferences.styles.${id}.title`)).join(t('preferences.styleJoin'));
  const missingText = (city: string) => t('preferences.destinations.noStyleInCity', { styles: styleNames, city });

  const groups = useMemo(() => {
    const stay: Option[] = stayList
      .filter((item) => !typedKey || placeKey(item.city).includes(typedKey))
      .slice(0, inline ? undefined : typedKey ? 5 : 8)
      .map((item) => ({
        key: `stay:${item.city}`,
        kind: 'stay',
        label: item.city,
        detail: t('preferences.destinations.hotelCount', { count: item.hotelCount }),
        city: item.city,
        imageUrl: item.coverImageUrl,
        taken: selectedKeys.has(placeKey(item.city)),
      }));
    const shown = new Set(stay.map((option) => placeKey(option.label)));
    const place: Option[] =
      typedKey.length >= 2 && debounced === query.trim()
        ? (places.data ?? []).flatMap((item): Option[] => {
            const city = cityOf(item, stayCities);
            if (!city || shown.has(placeKey(item.name))) return [];
            return [
              {
                key: `place:${item.id}`,
                kind: 'place',
                label: item.name,
                detail: item.address,
                city,
                taken: selectedKeys.has(placeKey(city)),
              },
            ];
          })
        : [];
    return { stay, place };
  }, [debounced, inline, places.data, query, selectedKeys, stayCities, stayList, t, typedKey]);

  const options = [...groups.stay, ...groups.place];
  const pickable = options.filter((option) => !option.taken);
  const activeOption = active >= 0 ? options[active] : undefined;
  const searchingPlaces = typedKey.length >= 2 && (debounced !== query.trim() || places.isFetching);

  const add = (city: string) => {
    if (full || selectedKeys.has(placeKey(city))) return;
    onChange([...value, city]);
    setQuery('');
    setActive(-1);
    // Inline, a click far down the list would otherwise scroll the dialog back up to the search box.
    if (!inline) inputRef.current?.focus();
  };
  const remove = (city: string) => onChange(value.filter((item) => item !== city));
  const makeFirst = (city: string) => onChange([city, ...value.filter((item) => item !== city)]);

  const move = (step: 1 | -1) => {
    if (pickable.length === 0) return;
    let index = active;
    for (let i = 0; i < options.length; i += 1) {
      index = (index + step + options.length) % options.length;
      if (!options[index].taken) break;
    }
    setActive(index);
    setOpen(true);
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
      case 'Enter': {
        // Enter picks a suggestion instead of submitting the whole form.
        event.preventDefault();
        const option =
          activeOption && !activeOption.taken
            ? activeOption
            : (pickable.find((item) => placeKey(item.city) === typedKey) ?? (pickable.length === 1 ? pickable[0] : undefined));
        if (option && !option.taken) add(option.city);
        break;
      }
      case 'Escape':
        if (open) {
          event.preventDefault();
          setOpen(false);
          setActive(-1);
        }
        break;
      case 'Backspace':
        if (!query && value.length > 0) remove(value[value.length - 1]);
        break;
    }
  };

  const renderOption = (option: Option) => {
    const index = options.indexOf(option);
    const Icon = option.kind === 'stay' ? Building2 : MapPin;
    return (
      <li
        key={option.key}
        id={`${listId}-${index}`}
        role="option"
        aria-selected={index === active}
        aria-disabled={option.taken}
        // Keeps the focus in the input, so the list does not close before the click lands.
        onMouseDown={(event) => event.preventDefault()}
        onMouseEnter={() => !option.taken && setActive(index)}
        onClick={() => !option.taken && add(option.city)}
        className={cn(
          'flex min-h-12 items-center gap-3 rounded-lg px-2.5 py-2 text-sm',
          option.taken ? 'cursor-not-allowed opacity-55' : 'cursor-pointer',
          index === active && !option.taken && 'bg-primary/8',
        )}
      >
        {option.imageUrl ? (
          <Image src={option.imageUrl} alt="" width={36} height={36} className="size-9 shrink-0 rounded-md object-cover" />
        ) : (
          <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
            <Icon className="size-4" aria-hidden />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold text-foreground">{option.label}</span>
          {option.detail && <span className="block truncate text-xs text-muted-foreground">{option.detail}</span>}
        </span>
        {option.taken ? (
          <span className="shrink-0 text-xs font-semibold text-muted-foreground">{t('preferences.destinations.taken')}</span>
        ) : (
          option.kind === 'place' &&
          placeKey(option.city) !== placeKey(option.label) && (
            <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
              {t('preferences.destinations.savedAs', { city: option.city })}
            </span>
          )
        )}
      </li>
    );
  };

  const quickPicks = stayList.filter((item) => !selectedKeys.has(placeKey(item.city))).slice(0, QUICK_PICKS);
  // Typed text that matches nothing says so, instead of an empty list or a silently saved typo.
  const noMatch = typedKey.length >= 2 && !searchingPlaces && options.length === 0;
  // Inline the list is always there (until the picks are full); as a dropdown only while the box has focus.
  const showList = !full && (inline || (open && (options.length > 0 || searchingPlaces || places.isError || noMatch)));
  const stayLabel = typedKey ? t('preferences.destinations.groupStay') : t('preferences.destinations.groupPopular');

  const listContent = (
    <ul id={listId} role="listbox" aria-labelledby={labelledBy}>
      {inline && destinations.isLoading && (
        <li role="presentation">
          <p className="flex items-center gap-2 px-2.5 py-3 text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden /> {t('preferences.destinations.loading')}
          </p>
        </li>
      )}
      {groups.stay.length > 0 && (
        <li role="presentation">
          <GroupLabel>{stayLabel}</GroupLabel>
          <ul role="group" aria-label={stayLabel} className={cn(inline && 'grid gap-x-2 sm:grid-cols-2')}>
            {groups.stay.map(renderOption)}
          </ul>
        </li>
      )}
      {(groups.place.length > 0 || searchingPlaces || places.isError) && typedKey.length >= 2 && (
        <li role="presentation">
          <GroupLabel>{t('preferences.destinations.groupPlaces')}</GroupLabel>
          {groups.place.length > 0 ? (
            <ul role="group" aria-label={t('preferences.destinations.groupPlaces')}>
              {groups.place.map(renderOption)}
            </ul>
          ) : (
            <p className="px-2.5 py-2 text-xs text-muted-foreground" role="status">
              {searchingPlaces
                ? t('preferences.destinations.searching')
                : places.isError
                  ? t('preferences.destinations.placesUnavailable')
                  : null}
            </p>
          )}
        </li>
      )}
      {noMatch && !places.isError && (
        <li role="presentation">
          <p className="px-2.5 py-3 text-sm text-muted-foreground" role="status">
            {t('preferences.destinations.noMatch')}
          </p>
        </li>
      )}
    </ul>
  );

  return (
    <div className="space-y-3">
      {value.length > 0 && (
        <ol className="flex flex-wrap gap-2" aria-label={t('preferences.citiesSelected')}>
          {value.map((city, index) => (
            <li
              key={city}
              className={cn(
                'flex min-h-10 items-center gap-1.5 rounded-full border pr-1 pl-1.5 text-sm font-semibold',
                index === 0 ? 'border-primary bg-primary/8 text-foreground' : 'border-border bg-card text-foreground',
              )}
            >
              <span
                className={cn(
                  'flex size-7 items-center justify-center rounded-full text-xs font-bold tabular-nums',
                  index === 0 ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                )}
                aria-hidden
              >
                {index === 0 ? <Star className="size-3.5 fill-current" /> : index + 1}
              </span>
              {missingKeys.has(placeKey(city)) && (
                <TriangleAlert className="size-4 shrink-0 text-amber-600" aria-hidden>
                  <title>{missingText(city)}</title>
                </TriangleAlert>
              )}
              <span>{city}</span>
              {index === 0 ? (
                <span className="sr-only">{t('preferences.destinations.firstChoice')}</span>
              ) : (
                <button
                  type="button"
                  onClick={() => makeFirst(city)}
                  aria-label={t('preferences.destinations.makeFirst', { city })}
                  title={t('preferences.destinations.makeFirst', { city })}
                  className="flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-primary"
                >
                  <Star className="size-3.5" aria-hidden />
                </button>
              )}
              <button
                type="button"
                aria-label={t('preferences.removeCity', { city })}
                onClick={() => remove(city)}
                className="flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-4" aria-hidden />
              </button>
            </li>
          ))}
        </ol>
      )}
      {value.some((city) => missingKeys.has(placeKey(city))) && (
        <ul className="space-y-1 text-xs text-amber-800">
          {value
            .filter((city) => missingKeys.has(placeKey(city)))
            .map((city) => (
              <li key={city} className="flex items-start gap-1.5">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-amber-600" aria-hidden />
                {missingText(city)}
              </li>
            ))}
        </ul>
      )}

      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
          aria-labelledby={labelledBy}
          aria-describedby={describedBy}
          value={query}
          maxLength={100}
          disabled={full}
          autoComplete="off"
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(-1);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            setOpen(false);
            // Inline the list stays, so the highlighted row may as well stay too.
            if (!inline) setActive(-1);
          }}
          onKeyDown={onKeyDown}
          placeholder={
            full
              ? t('preferences.destinations.full', { max })
              : value.length
                ? t('preferences.addAnotherCity')
                : t('preferences.destinations.placeholder')
          }
          className="h-12 w-full rounded-xl border border-input bg-background pr-10 pl-10 text-base outline-none transition-[color,box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:bg-muted sm:text-sm"
        />
        {searchingPlaces && (
          <Loader2 className="absolute top-1/2 right-3.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" aria-hidden />
        )}

        {showList && !inline && (
          <div className="absolute inset-x-0 top-full z-30 mt-1.5 max-h-96 overflow-y-auto rounded-xl border border-border bg-popover p-1.5 shadow-lg">
            {listContent}
          </div>
        )}
      </div>

      {showList && inline && <div className="rounded-xl border border-border bg-card p-1.5">{listContent}</div>}

      {!inline && !full && quickPicks.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">{t('preferences.destinations.quickPicks')}</span>
          {quickPicks.map((item) => (
            <button
              key={item.city}
              type="button"
              onClick={() => add(item.city)}
              className="inline-flex min-h-10 items-center gap-1 rounded-full border border-dashed border-border px-3 text-xs font-semibold text-muted-foreground transition-colors hover:border-primary hover:text-primary"
            >
              <Plus className="size-3.5" aria-hidden /> {item.city}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function GroupLabel({ children }: { children: string }) {
  return (
    <p className="px-2.5 pt-2 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase" aria-hidden>
      {children}
    </p>
  );
}
