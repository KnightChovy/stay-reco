'use client';

import { Heart, Lightbulb } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { HotelSearchResult } from '@stayreco/shared';

/**
 * Why a hotel sits where it does in a search sorted "Phù hợp nhất" for a signed-in customer, on one quiet line:
 * "Hợp với bạn" for the hotels their recommendations page shows, then the same reason sentence as that page.
 */
export default function PersonalNote({ personal }: { personal: HotelSearchResult['personal'] }) {
  const { t } = useTranslation('stays');
  if (!personal || (!personal.topPick && !personal.reason)) return null;
  return (
    <p className="flex min-w-0 items-center gap-1.5 text-xs text-amber-900" title={personal.reason ?? undefined}>
      {personal.topPick ? (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 font-semibold text-rose-700">
          <Heart className="size-3 fill-current" aria-hidden />
          {t('search.forYou')}
        </span>
      ) : (
        <Lightbulb className="size-3.5 shrink-0 text-amber-600" aria-hidden />
      )}
      {personal.reason && <span className="truncate">{personal.reason}</span>}
    </p>
  );
}
