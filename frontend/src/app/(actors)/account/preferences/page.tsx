'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import {
  Building2,
  Check,
  ChevronRight,
  Compass,
  Eye,
  Loader2,
  MapPin,
  Save,
  Sparkles,
  Trash2,
  TriangleAlert,
  Wallet,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import AppBreadcrumb from '@/components/common/breadcrumb/AppBreadcrumb';
import { ErrorState, LoadingState } from '@/components/common/StateViews';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { cn } from '@/lib/utils';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatMoney } from '@/features/stays/lib/format';
import { AccountPageHeader, accountContainer, notify } from '@/features/account/AccountShell';
import { useMyPreferences, useUpdatePreferences } from '@/features/account/api/rewards-queries';
import { AMENITIES, PARTIES } from '@/features/account/lib/preference-options';
import { BudgetRange } from '@/features/account/preferences/BudgetRange';
import { DestinationPicker } from '@/features/account/preferences/DestinationPicker';
import { LikedHotelsPicker } from '@/features/account/preferences/LikedHotelsPicker';
import { MatchSummary } from '@/features/account/preferences/MatchSummary';
import { ChipPicker, PartyPicker, useViewOptions } from '@/features/account/preferences/PreferencePickers';
import {
  MAX_CITIES,
  clearPayload,
  isEmptyForm,
  missingAnswers,
  partyStyles,
  sameForm,
  toForm,
  toPayload,
  type PreferenceForm,
  type RequiredAnswer,
} from '@/features/account/preferences/preference-model';
import { useBudgetMatches, useCitiesWithoutStyle, usePriceBounds, type BudgetMatches } from '@/features/account/preferences/price-queries';
import { useLeaveGuard } from '@/features/account/preferences/useLeaveGuard';
import { OnboardingOffer } from '@/features/recommendations/components/OnboardingGate';

const SECTION_IDS: Record<RequiredAnswer, string> = {
  cities: 'cities-title',
  party: 'party-title',
  budget: 'budget-title',
};

const scrollToSection = (id: string) =>
  document.getElementById(`${id}-section`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

/**
 * One question of the form: its number (required ones), icon, title and hint, its state on the right ("Chưa chọn" for
 * a required answer still missing, what is chosen otherwise), then the controls.
 */
function PreferenceSection({
  id,
  step,
  icon: Icon,
  title,
  hint,
  required,
  status,
  children,
}: {
  id: string;
  /** 1–3 for the required questions. */
  step?: number;
  icon: typeof Compass;
  title: string;
  hint: ReactNode;
  required?: boolean;
  /** What is chosen, or null when nothing is. */
  status: string | null;
  children: ReactNode;
}) {
  const { t } = useTranslation('account');
  const answered = status !== null;
  return (
    // `overflow-visible`: Card clips by default, which cut off the destination suggestions list.
    <Card id={`${id}-section`} className="scroll-mt-24 gap-0 overflow-visible rounded-2xl border border-border bg-card p-0 shadow-xs">
      <div className="flex items-start gap-3.5 px-5 pt-5 sm:px-6">
        <span
          className={cn(
            'relative flex size-10 shrink-0 items-center justify-center rounded-xl',
            required && answered ? 'bg-primary text-primary-foreground' : 'bg-primary/10 text-primary',
          )}
        >
          {required && answered ? <Check className="size-5" aria-hidden /> : <Icon className="size-5" aria-hidden />}
          {step && (
            <span className="absolute -top-1.5 -left-1.5 flex size-5 items-center justify-center rounded-full border-2 border-card bg-foreground text-[0.6875rem] font-bold text-background tabular-nums" aria-hidden>
              {step}
            </span>
          )}
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base font-bold text-foreground">
            {title}
            {required ? (
              answered ? (
                <span className="inline-flex items-center rounded-full bg-primary/8 px-2 py-0.5 text-xs font-semibold text-primary">{status}</span>
              ) : (
                <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                  {t('preferences.notChosen')}
                </span>
              )
            ) : (
              <span className="text-xs font-medium text-muted-foreground">{status ?? t('preferences.optional')}</span>
            )}
          </h2>
          <p id={`${id}-hint`} className="mt-0.5 text-sm text-muted-foreground">
            {hint}
          </p>
        </div>
      </div>
      <div className="px-5 pt-4 pb-5 sm:px-6">{children}</div>
    </Card>
  );
}

/**
 * The side card on a wide screen: how far the required answers are, each one in words (a missing one jumps to its
 * question), how many hotels fit, and the one save action. Under `lg` it comes after the questions and the save bar
 * sticks to the bottom instead.
 */
function SummaryCard({
  form,
  matches,
  dirty,
  canSave,
  saving,
  missing,
  onDiscard,
  matchSlot,
  justSaved,
}: {
  form: PreferenceForm;
  matches: BudgetMatches;
  dirty: boolean;
  canSave: boolean;
  saving: boolean;
  missing: RequiredAnswer[];
  onDiscard: () => void;
  matchSlot: ReactNode;
  justSaved: boolean;
}) {
  const { t } = useTranslation('account');
  const done = 3 - missing.length;
  const partyName = PARTIES.find((item) => item.id === form.party)?.title ?? null;
  const rows: Array<{ key: RequiredAnswer; label: string; value: string | null }> = [
    { key: 'cities', label: t('preferences.answer.cities'), value: form.cities.length ? form.cities.join(', ') : null },
    { key: 'party', label: t('preferences.answer.party'), value: partyName },
    {
      key: 'budget',
      label: t('preferences.answer.budget'),
      value: !form.budgetMax
        ? null
        : form.budgetMin
          ? `${formatMoney(Number(form.budgetMin))} – ${formatMoney(Number(form.budgetMax))}`
          : t('preferences.summary.upTo', { price: formatMoney(Number(form.budgetMax)) }),
    },
  ];
  const extras = [
    form.amenities.length && t('preferences.summary.amenities', { count: form.amenities.length }),
    form.views.length && t('preferences.summary.views', { count: form.views.length }),
    form.hotels.length && t('preferences.summary.hotels', { count: form.hotels.length }),
  ].filter(Boolean) as string[];

  return (
    <Card className="gap-0 rounded-2xl border border-border bg-card p-0 shadow-xs">
      <div className="space-y-3 border-b border-border p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-foreground">{t('preferences.summary.title')}</h2>
          <span className="text-xs font-semibold text-muted-foreground tabular-nums">
            {t('preferences.summary.progress', { done })}
          </span>
        </div>
        <div className="flex gap-1.5" aria-hidden>
          {[0, 1, 2].map((index) => (
            <span key={index} className={cn('h-1.5 flex-1 rounded-full', index < done ? 'bg-primary' : 'bg-muted')} />
          ))}
        </div>
      </div>

      <dl className="divide-y divide-border">
        {rows.map((row) => (
          <div key={row.key}>
            <button
              type="button"
              onClick={() => scrollToSection(SECTION_IDS[row.key])}
              className="flex w-full items-start gap-3 px-5 py-3 text-left hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
            >
              <span
                className={cn(
                  'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full',
                  row.value ? 'bg-primary text-primary-foreground' : 'border-2 border-dashed border-amber-400',
                )}
                aria-hidden
              >
                {row.value && <Check className="size-3" />}
              </span>
              <span className="min-w-0 flex-1">
                <dt className="text-xs font-medium text-muted-foreground">{row.label}</dt>
                <dd className={cn('text-sm', row.value ? 'font-semibold text-foreground' : 'font-medium text-amber-800')}>
                  {row.value ?? t('preferences.notChosen')}
                </dd>
              </span>
              <ChevronRight className="mt-2 size-4 shrink-0 text-muted-foreground" aria-hidden />
            </button>
          </div>
        ))}
        <div className="px-5 py-3">
          <dt className="text-xs font-medium text-muted-foreground">{t('preferences.summary.optionalTitle')}</dt>
          <dd className="text-sm text-foreground">{extras.length ? extras.join(' · ') : t('preferences.summary.noExtras')}</dd>
        </div>
      </dl>

      <div className="space-y-3 border-t border-border p-5">
        {matches.state !== 'incomplete' && matchSlot}
        {dirty ? (
          <>
            {!canSave && (
              <p className="text-xs font-medium text-amber-800" aria-live="polite">
                {t('preferences.stillMissing', { items: missing.map((item) => t(`preferences.answer.${item}`)).join(', ') })}
              </p>
            )}
            <Button type="submit" disabled={!canSave || saving} className="h-11 w-full gap-2 font-bold">
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              {t('preferences.save')}
            </Button>
            <Button type="button" variant="ghost" disabled={saving} onClick={onDiscard} className="h-10 w-full">
              {t('preferences.discard')}
            </Button>
          </>
        ) : justSaved ? (
          <Link href="/recommendations" className={cn(buttonVariants(), 'h-11 w-full gap-2 font-bold')}>
            <Sparkles className="size-4" aria-hidden /> {t('preferences.viewRecommendations')}
          </Link>
        ) : (
          <p className="text-center text-xs text-muted-foreground">{t('preferences.summary.noChanges')}</p>
        )}
      </div>
    </Card>
  );
}

function PreferencesForm({ initial }: { initial: PreferenceForm }) {
  const { t } = useTranslation('account');
  const [form, setForm] = useState<PreferenceForm>(initial);
  const [justSaved, setJustSaved] = useState(false);
  const update = useUpdatePreferences();
  const bounds = usePriceBounds();
  const views = useViewOptions();
  const matches = useBudgetMatches(form);
  const missingStyle = useCitiesWithoutStyle(form);

  const dirty = !sameForm(form, initial);
  const missing = missingAnswers(form);
  const empty = isEmptyForm(form);
  // Q1: all three required answers, or nothing at all (the same as "Xoá hết sở thích").
  const canSave = missing.length === 0 || empty;
  const leaveDialog = useLeaveGuard(dirty && !update.isPending);

  const edit = (next: (prev: PreferenceForm) => PreferenceForm) => {
    setJustSaved(false);
    setForm(next);
  };
  const count = (n: number) => (n > 0 ? t('preferences.selectedCount', { count: n }) : null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSave || update.isPending) return;
    update.mutate(toPayload(form), {
      onSuccess: () => {
        setJustSaved(true);
        notify.success(t('preferences.savedToast'), t('preferences.savedToastHint'));
      },
    });
  };

  const matchSummary = (
    <MatchSummary
      matches={matches}
      onWidenMax={(value) => edit((prev) => ({ ...prev, budgetMax: String(Math.ceil(value / 10_000) * 10_000) }))}
      onWidenMin={(value) => {
        const bottom = Math.floor(value / 10_000) * 10_000;
        edit((prev) => ({ ...prev, budgetMin: bottom <= bounds.min ? '' : String(bottom) }));
      }}
      onChangeStyle={() => scrollToSection('party-title')}
      missingStyle={missingStyle}
      styles={partyStyles(form.party)}
      onRemoveCity={(city) => edit((prev) => ({ ...prev, cities: prev.cities.filter((item) => item !== city) }))}
    />
  );

  return (
    <form onSubmit={submit} className="pb-24 lg:pb-0" noValidate>
      {leaveDialog}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-5">
          {justSaved && !dirty && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-900"
            >
              <Check className="size-4 shrink-0" aria-hidden /> {t('preferences.savedBanner')}
            </div>
          )}

          <PreferenceSection
            id="cities-title"
            step={1}
            icon={MapPin}
            title={t('preferences.citiesTitle')}
            hint={t('preferences.citiesHint', { max: MAX_CITIES })}
            required
            status={form.cities.length ? t('preferences.citiesCount', { count: form.cities.length, max: MAX_CITIES }) : null}
          >
            <DestinationPicker
              value={form.cities}
              onChange={(cities) => edit((prev) => ({ ...prev, cities }))}
              max={Math.max(MAX_CITIES, initial.cities.length)}
              labelledBy="cities-title"
              describedBy="cities-title-hint"
              missingStyle={missingStyle}
              styles={partyStyles(form.party)}
            />
          </PreferenceSection>

          <PreferenceSection
            id="party-title"
            step={2}
            icon={Compass}
            title={t('preferences.partyTitle')}
            hint={t('preferences.partyHint')}
            required
            status={PARTIES.find((item) => item.id === form.party)?.title ?? null}
          >
            <PartyPicker value={form.party} onChange={(party) => edit((prev) => ({ ...prev, party }))} labelledBy="party-title" />
          </PreferenceSection>

          <PreferenceSection
            id="budget-title"
            step={3}
            icon={Wallet}
            title={t('preferences.budgetTitle')}
            hint={t('preferences.budgetHint')}
            required
            status={form.budgetMax ? t('preferences.budget.set') : null}
          >
            <div className="space-y-4">
              <BudgetRange
                min={form.budgetMin}
                max={form.budgetMax}
                onChange={(budgetMin, budgetMax) => edit((prev) => ({ ...prev, budgetMin, budgetMax }))}
                bounds={bounds}
                labelledBy="budget-title"
                describedBy="budget-title-hint"
              />
              {/* On a wide screen the count sits in the summary card instead. */}
              <div className="lg:hidden">{matchSummary}</div>
            </div>
          </PreferenceSection>

          <div className="space-y-1 pt-3">
            <h2 className="text-lg font-bold text-foreground">{t('preferences.extrasTitle')}</h2>
            <p className="text-sm text-muted-foreground">{t('preferences.extrasHint')}</p>
          </div>

          {/* Stretched (the grid default): the two cards of a row are as tall as each other. */}
          <div className="grid gap-5 xl:grid-cols-2">
            <PreferenceSection
              id="amenities-title"
              icon={Sparkles}
              title={t('preferences.amenitiesTitle')}
              hint={t('preferences.amenitiesHint')}
              status={count(form.amenities.length)}
            >
              <ChipPicker
                items={AMENITIES}
                value={form.amenities}
                onChange={(amenities) => edit((prev) => ({ ...prev, amenities }))}
                labelledBy="amenities-title"
              />
            </PreferenceSection>

            <PreferenceSection
              id="views-title"
              icon={Eye}
              title={t('preferences.viewsTitle')}
              hint={t('preferences.viewsHint')}
              status={count(form.views.length)}
            >
              {views.isLoading ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" aria-hidden /> {t('preferences.viewsLoading')}
                </p>
              ) : views.items.length ? (
                <ChipPicker
                  items={views.items}
                  value={form.views}
                  onChange={(ids) => edit((prev) => ({ ...prev, views: ids }))}
                  labelledBy="views-title"
                />
              ) : (
                <p className="text-sm text-muted-foreground">{t('preferences.viewsEmpty')}</p>
              )}
            </PreferenceSection>
          </div>

          <PreferenceSection
            id="hotels-title"
            icon={Building2}
            title={t('preferences.hotelsTitle')}
            hint={t('preferences.hotelsHint')}
            status={count(form.hotels.length)}
          >
            <LikedHotelsPicker
              value={form.hotels}
              onChange={(hotels) => edit((prev) => ({ ...prev, hotels }))}
              answers={form}
              labelledBy="hotels-title"
            />
          </PreferenceSection>

          {update.error && (
            <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
              {getApiErrorMessage(update.error)}
            </p>
          )}
        </div>

        <aside className="hidden lg:sticky lg:top-24 lg:block">
          <SummaryCard
            form={form}
            matches={matches}
            dirty={dirty}
            canSave={canSave}
            saving={update.isPending}
            missing={missing}
            onDiscard={() => setForm(initial)}
            matchSlot={matchSummary}
            justSaved={justSaved}
          />
        </aside>
      </div>

      {/* Under `lg` there is no side card: the save bar follows the page while something changed. */}
      {dirty && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 shadow-[0_-4px_16px_rgb(40_48_54/8%)] backdrop-blur lg:hidden">
          <div className="mx-auto flex max-w-marketplace items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <p className={cn('hidden min-w-0 text-sm sm:block', canSave ? 'text-muted-foreground' : 'font-medium text-amber-800')} aria-live="polite">
              {canSave
                ? empty
                  ? t('preferences.willClear')
                  : t('preferences.unsaved')
                : t('preferences.stillMissing', { items: missing.map((item) => t(`preferences.answer.${item}`)).join(', ') })}
            </p>
            <div className="flex w-full shrink-0 items-center gap-2 sm:w-auto">
              <Button type="button" variant="ghost" disabled={update.isPending} onClick={() => setForm(initial)} className="h-10 px-4 whitespace-nowrap">
                {t('preferences.discard')}
              </Button>
              <Button type="submit" disabled={!canSave || update.isPending} className="h-10 flex-1 gap-2 px-6 whitespace-nowrap sm:flex-none">
                {update.isPending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                {canSave ? t('preferences.save') : t('preferences.missingShort', { count: missing.length })}
              </Button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}

/** "Xoá hết sở thích" (confirmed): every key this page owns removed, the same as skipping everything. */
function ClearAllButton() {
  const { t } = useTranslation('account');
  const [open, setOpen] = useState(false);
  const update = useUpdatePreferences();
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        onClick={() => setOpen(true)}
        className="h-10 gap-2 whitespace-nowrap text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
      >
        <Trash2 className="size-4" aria-hidden /> {t('preferences.clearAll.button')}
      </Button>
      <AlertDialog open={open} onOpenChange={(next) => !update.isPending && setOpen(next)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('preferences.clearAll.title')}</AlertDialogTitle>
            <AlertDialogDescription>{t('preferences.clearAll.description')}</AlertDialogDescription>
          </AlertDialogHeader>
          {update.error && <p className="text-sm text-destructive">{getApiErrorMessage(update.error)}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={update.isPending}>{t('preferences.clearAll.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={update.isPending}
              onClick={() =>
                update.mutate(clearPayload(), {
                  onSuccess: () => {
                    setOpen(false);
                    notify.success(t('preferences.clearAll.done'));
                  },
                })
              }
            >
              {update.isPending && <Loader2 className="size-4 animate-spin" />}
              {t('preferences.clearAll.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export default function PreferencesPage() {
  const { t } = useTranslation('account');
  const query = useMyPreferences();
  const stored = query.data ? toForm(query.data) : null;
  const storedMissing = stored ? missingAnswers(stored) : [];
  const storedEmpty = stored ? isEmptyForm(stored) : true;

  return (
    <div className={cn(accountContainer.wide, 'space-y-6')}>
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
        actions={!storedEmpty && <ClearAllButton />}
      />

      <OnboardingOffer />

      {/* C5: an account saved before the three required answers keeps its list and is only reminded. */}
      {!storedEmpty && storedMissing.length > 0 && (
        <p role="status" className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
          <span>
            <strong className="font-semibold">{t('preferences.incomplete.title')}</strong>{' '}
            {t('preferences.incomplete.detail', {
              items: storedMissing.map((item) => t(`preferences.answer.${item}`)).join(', '),
            })}
          </span>
        </p>
      )}

      {query.isLoading ? (
        <LoadingState rows={3} label={t('preferences.loading')} />
      ) : query.error || !stored ? (
        <ErrorState title={t('preferences.loadError')} error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        // A save writes the stored values back to the cache, so `initial` then equals the form and it is clean.
        // Keyed by the stored values: finishing onboarding or clearing everything rewrites them, and the form restarts.
        <PreferencesForm key={JSON.stringify(query.data)} initial={stored} />
      )}
    </div>
  );
}
