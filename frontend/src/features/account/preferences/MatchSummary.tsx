'use client';

import { useTranslation } from 'react-i18next';
import { CheckCircle2, Info, Loader2, TriangleAlert } from 'lucide-react';
import { formatMoney } from '@/features/stays/lib/format';
import { cn } from '@/lib/utils';
import type { BudgetMatches } from './price-queries';

/**
 * Q7: how many hotels fit the three answers together, said while choosing. None fits: a warning with "Nới khoảng giá
 * tới X" (the nearest hotel of the style outside the range) and "Đổi phong cách". Saving stays allowed (C1).
 */
export function MatchSummary({
  matches,
  onWidenMax,
  onWidenMin,
  onChangeStyle,
  missingStyle = [],
  styles = [],
  onRemoveCity,
  className,
}: {
  matches: BudgetMatches;
  onWidenMax: (value: number) => void;
  onWidenMin: (value: number) => void;
  onChangeStyle: () => void;
  /** Picked cities with no hotel of any chosen style (`useCitiesWithoutStyle`). */
  missingStyle?: string[];
  /** The chosen style ids. */
  styles?: string[];
  onRemoveCity?: (city: string) => void;
  className?: string;
}) {
  const { t } = useTranslation('account');
  const box = 'flex items-start gap-2 rounded-xl border p-3 text-sm';
  const summary = <Summary matches={matches} onWidenMax={onWidenMax} onWidenMin={onWidenMin} onChangeStyle={onChangeStyle} className={className} />;
  // Every city missing is `noStyleHere` already: one warning, not two.
  if (!missingStyle.length || (matches.state === 'ready' && matches.noStyleHere)) return summary;
  const styleNames = styles.map((id) => t(`preferences.styles.${id}.title`)).join(t('preferences.styleJoin'));
  return (
    <div className={cn('space-y-2', className)}>
      {summary}
      {missingStyle.map((city) => (
        <div key={city} className={cn(box, 'flex-col gap-2 border-amber-300 bg-amber-50 text-amber-950')} role="status">
          <p className="flex items-start gap-2">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
            {t('preferences.matches.cityMissingStyle', { city, styles: styleNames })}
          </p>
          <div className="flex flex-wrap gap-2 pl-6">
            {onRemoveCity && (
              <button
                type="button"
                onClick={() => onRemoveCity(city)}
                className="min-h-10 rounded-lg bg-amber-600 px-3 text-xs font-semibold text-white hover:bg-amber-700"
              >
                {t('preferences.matches.removeCity', { city })}
              </button>
            )}
            <button
              type="button"
              onClick={onChangeStyle}
              className="min-h-10 rounded-lg border border-amber-400 bg-card px-3 text-xs font-semibold text-amber-950 hover:bg-amber-100"
            >
              {t('preferences.matches.changeStyle')}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

function Summary({
  matches,
  onWidenMax,
  onWidenMin,
  onChangeStyle,
  className,
}: {
  matches: BudgetMatches;
  onWidenMax: (value: number) => void;
  onWidenMin: (value: number) => void;
  onChangeStyle: () => void;
  className?: string;
}) {
  const { t } = useTranslation('account');
  const box = 'flex items-start gap-2 rounded-xl border p-3 text-sm';

  if (matches.state === 'incomplete') {
    return (
      <p className={cn(box, 'border-border bg-muted/40 text-muted-foreground', className)}>
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden /> {t('preferences.matches.incomplete')}
      </p>
    );
  }
  if (matches.state === 'loading') {
    return (
      <p className={cn(box, 'border-border bg-muted/40 text-muted-foreground', className)} role="status">
        <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin" aria-hidden /> {t('preferences.matches.loading')}
      </p>
    );
  }
  if (matches.state === 'error') {
    return (
      <p className={cn(box, 'border-border bg-muted/40 text-muted-foreground', className)}>
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden /> {t('preferences.matches.error')}
      </p>
    );
  }
  if (matches.count > 0) {
    return (
      <p className={cn(box, 'border-emerald-200 bg-emerald-50 text-emerald-900', className)} role="status">
        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
        {matches.capped
          ? t('preferences.matches.manyFound', { count: matches.count })
          : t('preferences.matches.found', { count: matches.count })}
      </p>
    );
  }

  return (
    <div className={cn(box, 'flex-col gap-3 border-amber-300 bg-amber-50 text-amber-950', className)} role="status">
      <p className="flex items-start gap-2">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
        {matches.noStyleHere ? t('preferences.matches.noStyleHere') : t('preferences.matches.noneInRange')}
      </p>
      <div className="flex flex-wrap gap-2 pl-6">
        {matches.widenMaxTo !== null && (
          <button
            type="button"
            onClick={() => onWidenMax(matches.widenMaxTo!)}
            className="min-h-10 rounded-lg bg-amber-600 px-3 text-xs font-semibold text-white hover:bg-amber-700"
          >
            {t('preferences.matches.widenMax', { price: formatMoney(matches.widenMaxTo) })}
          </button>
        )}
        {matches.widenMinTo !== null && (
          <button
            type="button"
            onClick={() => onWidenMin(matches.widenMinTo!)}
            className="min-h-10 rounded-lg bg-amber-600 px-3 text-xs font-semibold text-white hover:bg-amber-700"
          >
            {t('preferences.matches.widenMin', { price: formatMoney(matches.widenMinTo) })}
          </button>
        )}
        <button
          type="button"
          onClick={onChangeStyle}
          className="min-h-10 rounded-lg border border-amber-400 bg-card px-3 text-xs font-semibold text-amber-950 hover:bg-amber-100"
        >
          {t('preferences.matches.changeStyle')}
        </button>
      </div>
      <p className="pl-6 text-xs text-amber-900/80">{t('preferences.matches.canStillSave')}</p>
    </div>
  );
}
