'use client';

import { Check } from 'lucide-react';
import { useAmenities } from '@/features/stays/api/stays-queries';
import { STYLES } from '@/features/account/lib/preference-options';
import { cn } from '@/lib/utils';
import { toggleItem } from './preference-model';

/** The amenity category whose items are views ("Hướng biển"…), as onboarding offers them (docs/api/onboarding.md). */
const VIEW_CATEGORY = 'Tầm nhìn';

/** The six travel styles as cards with their icon and a line of what they mean; several may be picked. */
export function StylePicker({
  value,
  onChange,
  labelledBy,
  className,
}: {
  value: string[];
  onChange: (styles: string[]) => void;
  labelledBy: string;
  className?: string;
}) {
  return (
    <div role="group" aria-labelledby={labelledBy} className={cn('grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3', className)}>
      {STYLES.map((item) => {
        const Icon = item.icon;
        const active = value.includes(item.id);
        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(toggleItem(value, item.id))}
            className={cn(
              'group relative flex min-h-10 items-start gap-3 rounded-xl border p-4 text-left transition-all',
              'focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
              active ? 'border-primary bg-primary/6 ring-1 ring-primary' : 'border-border bg-card hover:border-primary/40 hover:bg-muted/40',
            )}
          >
            <span
              className={cn(
                'flex size-10 shrink-0 items-center justify-center rounded-lg transition-colors',
                active ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground group-hover:text-primary',
              )}
            >
              <Icon className="size-5" aria-hidden />
            </span>
            <span className="min-w-0 flex-1 pr-5">
              <span className="block text-sm font-bold text-foreground">{item.title}</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{item.desc}</span>
            </span>
            <span
              className={cn(
                'absolute top-3 right-3 flex size-5 items-center justify-center rounded-full border transition-colors',
                active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-transparent',
              )}
              aria-hidden
            >
              <Check className="size-3" />
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Toggle chips for a list of `{ id, label }` (room amenities, views). */
export function ChipPicker({
  items,
  value,
  onChange,
  labelledBy,
}: {
  items: { id: string; label: string }[];
  value: string[];
  onChange: (ids: string[]) => void;
  labelledBy: string;
}) {
  return (
    <div role="group" aria-labelledby={labelledBy} className="flex flex-wrap gap-2">
      {items.map((item) => {
        const active = value.includes(item.id);
        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(toggleItem(value, item.id))}
            className={cn(
              'flex min-h-10 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold transition-all',
              'focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
              active
                ? 'border-primary bg-primary text-primary-foreground shadow-2xs'
                : 'border-border bg-card text-foreground hover:border-primary/40 hover:bg-muted/40',
            )}
          >
            {active && <Check className="size-3.5" aria-hidden />} {item.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * The views of the amenity catalog (`GET /amenities`, category "Tầm nhìn"), the same list onboarding offers; read from
 * the catalog because `GET /me/onboarding` stops sending options once onboarding is completed.
 */
export function useViewOptions() {
  const amenities = useAmenities();
  return {
    isLoading: amenities.isLoading,
    items: (amenities.data ?? [])
      .filter((amenity) => amenity.category.trim().toLocaleLowerCase('vi') === VIEW_CATEGORY.toLocaleLowerCase('vi'))
      .map((amenity) => ({ id: amenity.id, label: amenity.name })),
  };
}
