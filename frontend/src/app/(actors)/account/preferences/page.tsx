'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  Check,
  Compass,
  Loader2,
  MapPin,
  Plus,
  Save,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import AppBreadcrumb from '@/components/common/breadcrumb/AppBreadcrumb';
import { ErrorState, LoadingState } from '@/components/common/StateViews';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { cn } from '@/lib/utils';
import { getApiErrorMessage } from '@/lib/api-error';
import { AccountPageHeader, accountContainer, notify } from '@/features/account/AccountShell';
import { useMyPreferences, useUpdatePreferences } from '@/features/account/api/rewards-queries';
import type { Preferences } from '@/services/rewards.service';
import { AMENITIES, BUDGETS, STYLES } from '@/features/account/lib/preference-options';
import { OnboardingOffer } from '@/features/recommendations/components/OnboardingGate';

/**
 * Keys this screen owns in `customer_preference` (docs/api/customer-wallet.md "Preferences"). The backend does not
 * interpret them; the phase 5 recommender reads the same names. Lists are stored comma-separated.
 */
const KEYS = {
  styles: 'travelStyles',
  amenities: 'roomAmenities',
  // Onboarding saves every city picked in `preferredCities` and the first one in `favouriteCity`; the recommender
  // and the ranking read `preferredCities` first, so this screen edits both or a change here would be ignored.
  cities: 'preferredCities',
  city: 'favouriteCity',
  budget: 'budgetPerNight',
} as const;

/** Cities this screen lets a customer add; a longer list saved by onboarding is kept and shown in full. */
const MAX_CITIES = 5;

type FormState = { styles: string[]; amenities: string[]; cities: string[]; budget: string };

const splitList = (value: string | undefined) =>
  value ? value.split(',').map((item) => item.trim()).filter(Boolean) : [];

function toForm(preferences: Preferences): FormState {
  const cities = splitList(preferences[KEYS.cities]);
  return {
    styles: splitList(preferences[KEYS.styles]),
    amenities: splitList(preferences[KEYS.amenities]),
    cities: cities.length ? cities : splitList(preferences[KEYS.city]),
    budget: preferences[KEYS.budget] ?? '',
  };
}

/** Empty values are sent as `null`, which removes the key instead of storing an empty string. */
function toPayload(form: FormState): Record<string, string | null> {
  return {
    [KEYS.styles]: form.styles.length ? form.styles.join(',') : null,
    [KEYS.amenities]: form.amenities.length ? form.amenities.join(',') : null,
    [KEYS.cities]: form.cities.length ? form.cities.join(',') : null,
    [KEYS.city]: form.cities[0] ?? null,
    [KEYS.budget]: form.budget || null,
  };
}

const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]);

function SectionTitle({ id, icon: Icon, title, hint }: { id: string; icon: typeof Compass; title: string; hint: string }) {
  return (
    <div>
      <h2 id={id} className="flex items-center gap-2 text-lg font-bold text-foreground">
        <Icon className="size-5 text-primary" aria-hidden /> {title}
      </h2>
      <p className="mt-0.5 text-sm text-muted-foreground">{hint}</p>
    </div>
  );
}

function PreferencesForm({ initial }: { initial: FormState }) {
  const { t } = useTranslation('account');
  const [form, setForm] = useState<FormState>(initial);
  const [justSaved, setJustSaved] = useState(false);
  const [cityDraft, setCityDraft] = useState('');
  const update = useUpdatePreferences();
  // Lists compared as sets: picking the same items in another order is not a change. Cities keep their order, the
  // first one is the favourite.
  const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((item) => b.includes(item));
  const dirty =
    !sameList(form.styles, initial.styles) ||
    !sameList(form.amenities, initial.amenities) ||
    form.cities.join(',') !== initial.cities.join(',') ||
    form.budget !== initial.budget;

  const edit = (next: (prev: FormState) => FormState) => {
    setJustSaved(false);
    setForm(next);
  };

  // A comma would split one city into two when stored, so it is dropped; the same city twice (any case) is ignored.
  const draft = cityDraft.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
  const canAddCity =
    draft.length > 0 &&
    form.cities.length < MAX_CITIES &&
    !form.cities.some((city) => city.toLocaleLowerCase('vi') === draft.toLocaleLowerCase('vi'));
  const addCity = () => {
    if (!canAddCity) return;
    edit((prev) => ({ ...prev, cities: [...prev.cities, draft] }));
    setCityDraft('');
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    update.mutate(toPayload(form), {
      onSuccess: () => {
        setJustSaved(true);
        notify.success(t('preferences.savedToast'), t('preferences.savedToastHint'));
      },
    });
  };

  return (
    <form onSubmit={submit} className="space-y-6 pb-24">
      {justSaved && !dirty && (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 sm:flex-row sm:items-center sm:justify-between"
        >
          <span className="flex items-center gap-2 font-semibold">
            <Check className="size-4" aria-hidden /> {t('preferences.savedBanner')}
          </span>
          <Link
            href="/recommendations"
            className={cn(buttonVariants({ variant: 'outline' }), 'h-10 shrink-0 gap-1.5 px-4')}
          >
            <Sparkles className="size-4" aria-hidden /> {t('preferences.viewRecommendations')}
          </Link>
        </div>
      )}

      <Card className="space-y-5 rounded-2xl border border-border bg-card p-6 shadow-xs sm:p-8">
        <SectionTitle id="styles-title" icon={Compass} title={t('preferences.stylesTitle')} hint={t('preferences.multiSelect')} />
        <div role="group" aria-labelledby="styles-title" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {STYLES.map((item) => {
            const Icon = item.icon;
            const active = form.styles.includes(item.id);
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => edit((prev) => ({ ...prev, styles: toggle(prev.styles, item.id) }))}
                className={cn(
                  'relative min-h-10 space-y-2 rounded-xl border-2 p-4 text-left transition-all',
                  active ? 'border-primary bg-primary/5 shadow-xs' : 'border-border bg-muted/40 hover:bg-card',
                )}
              >
                {active && (
                  <span className="absolute top-3 right-3 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                    <Check className="size-3" aria-hidden />
                  </span>
                )}
                <Icon className={cn('size-6', active ? 'text-primary' : 'text-muted-foreground')} aria-hidden />
                <span className="block text-sm font-bold text-foreground">{item.title}</span>
                <span className="block text-xs leading-relaxed text-muted-foreground">{item.desc}</span>
              </button>
            );
          })}
        </div>
      </Card>

      <Card className="space-y-5 rounded-2xl border border-border bg-card p-6 shadow-xs sm:p-8">
        <SectionTitle id="amenities-title" icon={Sparkles} title={t('preferences.amenitiesTitle')} hint={t('preferences.multiSelect')} />
        <div role="group" aria-labelledby="amenities-title" className="flex flex-wrap gap-2.5">
          {AMENITIES.map((item) => {
            const active = form.amenities.includes(item.id);
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => edit((prev) => ({ ...prev, amenities: toggle(prev.amenities, item.id) }))}
                className={cn(
                  'flex min-h-10 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold transition-all',
                  active
                    ? 'border-primary bg-primary text-primary-foreground shadow-2xs'
                    : 'border-border bg-muted/40 text-muted-foreground hover:bg-muted',
                )}
              >
                {active && <Check className="size-3.5" aria-hidden />} {item.label}
              </button>
            );
          })}
        </div>
      </Card>

      <Card className="grid grid-cols-1 gap-6 rounded-2xl border border-border bg-card p-6 shadow-xs sm:grid-cols-2 sm:p-8">
        <div className="space-y-2">
          <Label htmlFor="favouriteCity" className="flex items-center gap-1.5 text-sm font-bold text-foreground">
            <MapPin className="size-4 text-primary" aria-hidden /> {t('preferences.citiesTitle')}
          </Label>
          {form.cities.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label={t('preferences.citiesSelected')}>
              {form.cities.map((city) => (
                <li
                  key={city}
                  className="flex min-h-10 items-center gap-1 rounded-full border border-primary bg-primary/5 pr-1 pl-3.5 text-sm font-semibold text-foreground"
                >
                  {city}
                  <button
                    type="button"
                    aria-label={t('preferences.removeCity', { city })}
                    onClick={() => edit((prev) => ({ ...prev, cities: prev.cities.filter((item) => item !== city) }))}
                    className="flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {form.cities.length < MAX_CITIES && (
            <div className="flex gap-2">
              <Input
                id="favouriteCity"
                value={cityDraft}
                maxLength={100}
                onChange={(event) => setCityDraft(event.target.value)}
                onKeyDown={(event) => {
                  // Enter adds the city instead of submitting the whole form.
                  if (event.key !== 'Enter') return;
                  event.preventDefault();
                  addCity();
                }}
                placeholder={form.cities.length ? t('preferences.addAnotherCity') : t('preferences.cityExample')}
                aria-describedby="favouriteCity-hint"
                className="h-11 text-base sm:text-sm"
              />
              <Button
                type="button"
                variant="outline"
                disabled={!canAddCity}
                onClick={addCity}
                className="h-11 shrink-0 gap-1.5 px-4"
              >
                <Plus className="size-4" aria-hidden /> {t('preferences.add')}
              </Button>
            </div>
          )}
          <p id="favouriteCity-hint" className="text-xs text-muted-foreground">
            {t('preferences.citiesHint', { max: MAX_CITIES })}
          </p>
        </div>
        <div className="space-y-2">
          <span id="budget-title" className="flex items-center gap-1.5 text-sm font-bold text-foreground">
            <Wallet className="size-4 text-primary" aria-hidden /> {t('preferences.budgetTitle')}
          </span>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-labelledby="budget-title">
            {BUDGETS.map((item) => (
              <button
                key={item.id || 'none'}
                type="button"
                role="radio"
                aria-checked={form.budget === item.id}
                onClick={() => edit((prev) => ({ ...prev, budget: item.id }))}
                className={cn(
                  'min-h-10 rounded-full border px-3.5 text-sm font-semibold transition-all',
                  form.budget === item.id
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-muted/40 text-muted-foreground hover:bg-muted',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {update.error && (
        <Alert variant="destructive" className="bg-red-50">
          <AlertDescription className="text-sm">{getApiErrorMessage(update.error)}</AlertDescription>
        </Alert>
      )}

      {/* The save bar follows the page only while something changed, so it is always one tap away. */}
      {dirty && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 shadow-[0_-4px_16px_rgb(40_48_54/8%)] backdrop-blur">
          <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <p className="hidden text-sm text-muted-foreground sm:block">{t('preferences.unsaved')}</p>
            <div className="flex w-full shrink-0 items-center gap-2 sm:w-auto">
              <Button
                type="button"
                variant="ghost"
                disabled={update.isPending}
                onClick={() => setForm(initial)}
                className="h-10 px-4 whitespace-nowrap"
              >
                {t('preferences.discard')}
              </Button>
              <Button type="submit" disabled={update.isPending} className="h-10 flex-1 gap-2 px-6 whitespace-nowrap sm:flex-none">
                {update.isPending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                {t('preferences.save')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}

export default function PreferencesPage() {
  const { t } = useTranslation('account');
  const query = useMyPreferences();

  return (
    <div className={cn(accountContainer.narrow, 'space-y-6')}>
      <AppBreadcrumb
        items={[
          { label: t('shell.breadcrumbAccount'), href: '/account/profile' },
          { label: t('preferences.title'), active: true },
        ]}
      />

      <AccountPageHeader
        eyebrow={t('preferences.eyebrow')}
        title={t('preferences.title')}
        description={t('preferences.description')}
      />

      <OnboardingOffer />

      {query.isLoading ? (
        <LoadingState rows={3} label={t('preferences.loading')} />
      ) : query.error || !query.data ? (
        <ErrorState title={t('preferences.loadError')} error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        // A save writes the stored values back to the cache, so `initial` then equals the form and it is clean.
        // Keyed by the stored values: finishing onboarding here rewrites them, and the form starts again from those.
        <PreferencesForm key={JSON.stringify(query.data)} initial={toForm(query.data)} />
      )}
    </div>
  );
}
