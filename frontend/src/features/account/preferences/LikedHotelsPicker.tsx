'use client';

import Image from 'next/image';
import { useQueries } from '@tanstack/react-query';
import type { TravelParty } from '@stayreco/shared';
import { useTranslation } from 'react-i18next';
import { Building2, Check, Loader2, MapPin, Plus, X } from 'lucide-react';
import { getHotelListing } from '@/services/stays.service';
import { formatMoney } from '@/features/stays/lib/format';
import { useOnboardingHotels } from '@/features/recommendations/api/recommendation-queries';
import { cn } from '@/lib/utils';
import type { PreferenceForm } from './preference-model';

const SUGGESTIONS_SHOWN = 6;

/**
 * "Khách sạn yêu thích" (`likedHotels`, optional): the hotels ticked at onboarding, seen and removed here, and more
 * picked from the hotels that fit the other answers (`GET /me/onboarding/hotels`, the list the onboarding hotel step
 * shows). Each saved hotel's name and picture come from its public listing.
 */
export function LikedHotelsPicker({
  value,
  onChange,
  answers,
  labelledBy,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  answers: PreferenceForm;
  labelledBy: string;
}) {
  const { t } = useTranslation('account');
  const saved = useQueries({
    queries: value.map((id) => ({
      queryKey: ['stays', 'hotel-card', id] as const,
      queryFn: () => getHotelListing(id),
      staleTime: 10 * 60_000,
      retry: false,
    })),
  });
  const hasAnswers = answers.cities.length > 0 || answers.party !== '';
  const suggestions = useOnboardingHotels(
    {
      cities: answers.cities.length ? answers.cities : undefined,
      travelParty: (answers.party || undefined) as TravelParty | undefined,
      roomAmenities: answers.amenities.length ? answers.amenities : undefined,
      viewIds: answers.views.length ? answers.views : undefined,
      budgetPerNight: Number(answers.budgetMax) || undefined,
    },
    hasAnswers,
  );
  const offered = (suggestions.data ?? []).filter((hotel) => !value.includes(hotel.id)).slice(0, SUGGESTIONS_SHOWN);

  return (
    <div className="space-y-5">
      {value.length > 0 ? (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-labelledby={labelledBy}>
          {value.map((id, index) => {
            const query = saved[index];
            const hotel = query?.data?.hotel;
            const cover = hotel?.images.find((image) => image.isCover) ?? hotel?.images[0];
            return (
              <li key={id} className="flex items-center gap-3 rounded-xl border border-primary/40 bg-primary/5 p-2.5">
                {cover ? (
                  <Image src={cover.url} alt="" width={48} height={48} className="size-12 shrink-0 rounded-lg object-cover" />
                ) : (
                  <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                    {query?.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Building2 className="size-5" aria-hidden />}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-foreground">
                    {hotel?.name ?? (query?.isError ? t('preferences.hotels.unavailable') : t('preferences.hotels.loading'))}
                  </span>
                  {hotel && (
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                      <MapPin className="size-3" aria-hidden /> {hotel.city}
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => onChange(value.filter((item) => item !== id))}
                  aria-label={t('preferences.hotels.remove', { name: hotel?.name ?? '' })}
                  className="flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="size-4" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t('preferences.hotels.none')}</p>
      )}

      <div className="space-y-2.5">
        <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t('preferences.hotels.suggestedTitle')}</p>
        {!hasAnswers ? (
          <p className="text-sm text-muted-foreground">{t('preferences.hotels.answerFirst')}</p>
        ) : suggestions.isPending ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden /> {t('preferences.hotels.searching')}
          </p>
        ) : suggestions.isError ? (
          <p className="text-sm text-muted-foreground">{t('preferences.hotels.loadError')}</p>
        ) : offered.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('preferences.hotels.noSuggestions')}</p>
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {offered.map((hotel) => (
              <li key={hotel.id}>
                <button
                  type="button"
                  onClick={() => onChange([...value, hotel.id])}
                  className="flex w-full items-center gap-3 rounded-xl border border-border bg-card p-2.5 text-left transition-colors hover:border-primary/40 hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  {hotel.imageUrl ? (
                    <Image src={hotel.imageUrl} alt="" width={48} height={48} className="size-12 shrink-0 rounded-lg object-cover" />
                  ) : (
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                      <Building2 className="size-5" aria-hidden />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-foreground">{hotel.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {hotel.city}
                      {hotel.pricePerNightFrom !== null && ` · ${t('preferences.hotels.from', { price: formatMoney(hotel.pricePerNightFrom) })}`}
                    </span>
                  </span>
                  <span
                    className={cn(
                      'flex size-8 shrink-0 items-center justify-center rounded-full border border-dashed border-primary/50 text-primary',
                    )}
                    aria-hidden
                  >
                    <Plus className="size-4" />
                  </span>
                  <span className="sr-only">{t('preferences.hotels.add')}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {value.length > 0 && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Check className="size-3.5 text-primary" aria-hidden /> {t('preferences.hotels.count', { count: value.length })}
        </p>
      )}
    </div>
  );
}
