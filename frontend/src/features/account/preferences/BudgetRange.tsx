'use client';

import { useState } from 'react';
import { Slider as SliderPrimitive } from '@base-ui/react/slider';
import { useTranslation } from 'react-i18next';
import { formatMoney } from '@/features/stays/lib/format';
import { cn } from '@/lib/utils';
import type { PriceBounds } from '@/services/stays.service';

/**
 * The price range per night (plan Q4): a slider with two thumbs plus two amount fields, the ends being the cheapest
 * and dearest stay on StayReco (at least 10,000,000 ₫ at the top); an amount typed above the top widens the slider to
 * it. The scale is a square curve so the cheap end, where most stays are, gets most of the track. Not answered until the customer moves a thumb, types an amount or picks a preset (Q2: there is no "any price").
 * Emits whole dong as strings; the bottom is '' when it sits at the cheapest stay.
 */

const POSITIONS = 1000;
const ROUND = 10_000;

const toValue = (position: number, bounds: PriceBounds) =>
  Math.round((bounds.min + (bounds.max - bounds.min) * (position / POSITIONS) ** 2) / ROUND) * ROUND;

const toPosition = (value: number, bounds: PriceBounds) => {
  const share = (Math.min(Math.max(value, bounds.min), bounds.max) - bounds.min) / (bounds.max - bounds.min || 1);
  return Math.round(Math.sqrt(share) * POSITIONS);
};

const groupDigits = (value: number) => value.toLocaleString('vi-VN');
const parseDigits = (text: string) => Number(text.replace(/\D/g, '')) || 0;

const PRESETS = [
  { key: 'budget', from: 0, to: 500_000 },
  { key: 'mid', from: 500_000, to: 1_500_000 },
  { key: 'premium', from: 1_500_000, to: Infinity },
] as const;

export function BudgetRange({
  min,
  max,
  onChange,
  bounds,
  labelledBy,
  describedBy,
}: {
  min: string;
  max: string;
  onChange: (min: string, max: string) => void;
  bounds: PriceBounds;
  labelledBy: string;
  describedBy?: string;
}) {
  const { t } = useTranslation('account');
  const answered = max !== '';
  // An amount typed above the slider's top widens the slider to it (and a saved one above it too), so the thumb and
  // the field always agree. Kept in state and only ever raised: shrinking it while dragging back would make the scale
  // move under the thumb.
  const [extendedTop, setExtendedTop] = useState(() => Number(max) || 0);
  // Also when the top is raised from outside ("Nới khoảng giá tới X"): adjusted while rendering, React's pattern for
  // state derived from a prop.
  if (answered && Number(max) > Math.max(bounds.max, extendedTop)) setExtendedTop(Number(max));
  const scale: PriceBounds = { min: bounds.min, max: Math.max(bounds.max, extendedTop) };
  const low = answered ? Math.max(Number(min) || bounds.min, bounds.min) : bounds.min;
  const high = answered ? Number(max) : scale.max;

  const emit = (from: number, to: number) => {
    const bottom = Math.max(bounds.min, Math.min(from, to));
    const top = Math.max(bottom, to);
    if (top > scale.max) setExtendedTop(top);
    onChange(bottom <= bounds.min ? '' : String(bottom), String(top));
  };

  const presets = PRESETS.map((preset) => ({
    ...preset,
    from: Math.max(preset.from, bounds.min),
    to: Math.min(preset.to, bounds.max),
  })).filter((preset) => preset.to > preset.from);

  return (
    <div className="space-y-4">
      <div aria-live="polite">
        {answered ? (
          <p className="flex flex-wrap items-baseline gap-x-1.5 text-xl font-bold tracking-tight text-foreground tabular-nums sm:text-2xl">
            {formatMoney(low)} – {formatMoney(high)}
            <span className="text-sm font-medium text-muted-foreground">{t('preferences.budget.perNight')}</span>
          </p>
        ) : (
          <p className="text-sm font-semibold text-muted-foreground">{t('preferences.budget.unset')}</p>
        )}
      </div>

      <SliderPrimitive.Root
        value={[toPosition(low, scale), toPosition(high, scale)]}
        min={0}
        max={POSITIONS}
        step={1}
        minStepsBetweenValues={1}
        onValueChange={(next) => {
          const [a, b] = Array.isArray(next) ? next : [next, next];
          // The thumb at the very end means the top of the scale exactly (a typed amount is not rounded away).
          emit(toValue(a, scale), b >= POSITIONS ? scale.max : toValue(b, scale));
        }}
        aria-labelledby={labelledBy}
        thumbAlignment="edge"
      >
        <SliderPrimitive.Control className="relative flex h-10 w-full touch-none items-center select-none">
          <SliderPrimitive.Track className="relative h-2 w-full grow rounded-full bg-muted">
            <SliderPrimitive.Indicator className={cn('rounded-full', answered ? 'bg-primary' : 'bg-primary/25')} />
          </SliderPrimitive.Track>
          {[0, 1].map((index) => (
            <SliderPrimitive.Thumb
              key={index}
              index={index}
              getAriaLabel={(i) => (i === 0 ? t('preferences.budget.fromLabel') : t('preferences.budget.toLabel'))}
              getAriaValueText={(_formatted, position) => formatMoney(toValue(position, scale))}
              aria-describedby={describedBy}
              className={cn(
                'relative block size-6 shrink-0 rounded-full border-2 bg-background shadow-md transition-shadow select-none after:absolute after:-inset-2',
                'hover:ring-6 hover:ring-primary/15 focus-visible:ring-6 focus-visible:ring-primary/25 focus-visible:outline-hidden active:ring-8 active:ring-primary/20',
                answered ? 'border-primary' : 'border-muted-foreground/50',
              )}
            />
          ))}
        </SliderPrimitive.Control>
      </SliderPrimitive.Root>

      <div className="-mt-2 flex justify-between text-xs text-muted-foreground tabular-nums" aria-hidden>
        <span>{formatMoney(scale.min)}</span>
        <span>{formatMoney(scale.max)}</span>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {/* Words, not amounts, as placeholders: a grey "100.000" read as a value already chosen. */}
        <AmountField
          id={`${labelledBy}-from`}
          label={t('preferences.budget.fromLabel')}
          value={answered ? low : null}
          placeholder={t('preferences.budget.fromPlaceholder')}
          onCommit={(value) => emit(value, answered ? high : Math.max(value, scale.max))}
        />
        <AmountField
          id={`${labelledBy}-to`}
          label={t('preferences.budget.toLabel')}
          value={answered ? high : null}
          placeholder={t('preferences.budget.toPlaceholder')}
          onCommit={(value) => emit(answered ? low : bounds.min, value)}
        />
      </div>

      {presets.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">{t('preferences.budget.presets')}</span>
          {presets.map((preset) => {
            const active = answered && low === preset.from && high === preset.to;
            return (
              <button
                key={preset.key}
                type="button"
                aria-pressed={active}
                onClick={() => emit(preset.from, preset.to)}
                className={cn(
                  'min-h-10 rounded-full border px-3.5 text-xs font-semibold transition-colors',
                  active
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-card text-foreground hover:border-primary/40 hover:bg-muted/40',
                )}
              >
                {t(`preferences.budget.preset.${preset.key}`)}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** An amount in dong, grouped as it is typed ("1.500.000"); committed on blur or Enter. */
function AmountField({
  id,
  label,
  value,
  placeholder,
  onCommit,
}: {
  id: string;
  label: string;
  value: number | null;
  placeholder: string;
  onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (value === null ? '' : groupDigits(value));
  const commit = () => {
    if (draft === null) return;
    const parsed = parseDigits(draft);
    setDraft(null);
    if (parsed > 0) onCommit(parsed);
  };

  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-xs font-semibold text-muted-foreground">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={shown}
          placeholder={placeholder}
          onChange={(event) => {
            const digits = parseDigits(event.target.value);
            setDraft(digits ? groupDigits(digits) : '');
          }}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            // Enter commits the amount instead of submitting the form.
            event.preventDefault();
            commit();
          }}
          className="h-11 w-full rounded-lg border border-input bg-background pr-8 pl-3 text-base tabular-nums outline-none transition-[color,box-shadow] placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:text-sm"
        />
        <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-muted-foreground" aria-hidden>
          ₫
        </span>
      </div>
    </div>
  );
}
