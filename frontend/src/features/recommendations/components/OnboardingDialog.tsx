"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import Image from "next/image";
import Link from "next/link";
import {
  Building2,
  Check,
  Copy,
  Gift,
  Loader2,
  MapPin,
  Sparkles,
  Star,
  UserRound,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import {
  type CompleteOnboardingInput,
  type Onboarding,
  type OnboardingHotelsQuery,
  type TravelParty,
  type Voucher,
} from "@stayreco/shared";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { getApiErrorMessage } from "@/lib/api-error";
import { formatMoney } from "@/features/stays/lib/format";
import { AMENITIES, PARTIES } from "@/features/account/lib/preference-options";
import { describeVoucherDiscount } from "@/features/account/lib/rewards-labels";
import { useUpdatePreferences } from "@/features/account/api/rewards-queries";
import { BudgetRange } from "@/features/account/preferences/BudgetRange";
import { DestinationPicker } from "@/features/account/preferences/DestinationPicker";
import { MatchSummary } from "@/features/account/preferences/MatchSummary";
import { ChipPicker, PartyPicker } from "@/features/account/preferences/PreferencePickers";
import {
  EMPTY_FORM,
  MAX_CITIES,
  PREFERENCE_KEYS,
  partyStyles,
  toggleItem,
  type PreferenceForm,
} from "@/features/account/preferences/preference-model";
import { useBudgetMatches, useCitiesWithoutStyle, usePriceBounds } from "@/features/account/preferences/price-queries";
import {
  useCompleteOnboarding,
  useSkipOnboarding,
  useOnboardingHotels,
} from "../api/recommendation-queries";
import { ProfileStep } from "./ProfileStep";

const FALLBACK_IMAGE =
  "https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=600&q=80";

type StepKey = "profile" | "destinations" | "party" | "budget" | "extras" | "hotels";

const STEPS: StepKey[] = ["profile", "destinations", "party", "budget", "extras", "hotels"];

/** The three preference answers that lock "Tiếp tục" (Q3); the profile step has its own required fields. */
const REQUIRED_STEPS: StepKey[] = ["destinations", "party", "budget"];

const STEP_ICONS: Record<StepKey, LucideIcon> = {
  profile: UserRound,
  destinations: MapPin,
  party: Users,
  budget: Wallet,
  extras: Sparkles,
  hotels: Building2,
};

const TITLE_KEYS: Record<StepKey, string> = {
  profile: "onboarding.titleProfile",
  destinations: "onboarding.titleDestinations",
  party: "onboarding.titleParty",
  budget: "onboarding.titleBudget",
  extras: "onboarding.titleExtras",
  hotels: "onboarding.titleHotels",
};

const DESC_KEYS: Record<StepKey, string> = {
  profile: "onboarding.descProfile",
  destinations: "onboarding.descDestinations",
  party: "onboarding.descParty",
  budget: "onboarding.descBudget",
  extras: "onboarding.descExtras",
  hotels: "onboarding.descHotels",
};

/** The answers the hotel step is chosen from: everything but the hotels themselves. */
function toHotelsQuery(picks: PreferenceForm): OnboardingHotelsQuery {
  const list = (items: string[]) => (items.length ? items : undefined);
  return {
    cities: list(picks.cities),
    travelParty: (picks.party || undefined) as TravelParty | undefined,
    roomAmenities: list(picks.amenities),
    viewIds: list(picks.views),
    budgetPerNight: picks.budgetMax ? Number(picks.budgetMax) : undefined,
  };
}

/**
 * Lists left empty are left out, so the backend keeps whatever the customer had saved before. `POST /me/onboarding`
 * takes the top of the price range only (`budgetPerNight`); the bottom is saved right after with `PUT /me/preferences`.
 */
function toInput(picks: PreferenceForm): CompleteOnboardingInput {
  const list = (items: string[]) => (items.length ? items : undefined);
  return {
    cities: list(picks.cities),
    hotelIds: list(picks.hotels),
    viewIds: list(picks.views),
    travelParty: (picks.party || undefined) as TravelParty | undefined,
    roomAmenities: list(picks.amenities),
    budgetPerNight: picks.budgetMax ? Number(picks.budgetMax) : undefined,
  };
}

/**
 * First-login profile and preferences (docs/api/onboarding.md; plan "Sở thích du lịch và gợi ý", Q1–Q8), the same
 * questions as /account/preferences: the profile (`ProfileStep`: phone and date of birth required, saved at once with
 * `PATCH /me/profile`), then one step per required answer, each locking "Tiếp tục" until it is given: destinations,
 * who they travel with, the price range (with how many hotels fit, Q7). Then amenities and views and last the hotels that fit
 * the answers (`GET /me/onboarding/hotels`), both optional. Hotels come last so a customer cannot pick one that
 * contradicts what they just said: changing an earlier answer clears the hotels picked. Finishing earns the platform's
 * welcome voucher, shown at once. A new customer sees it on sign-in (`required`): Escape does not close it, "Bỏ qua"
 * skips every question (`POST /me/onboarding/skip`, Q1); opened again from /account/preferences it closes with "Để sau".
 */
export function OnboardingDialog({
  onboarding,
  open,
  onClose,
  required = false,
}: {
  onboarding: Onboarding;
  open: boolean;
  onClose: () => void;
  /** "Bỏ qua" (records SKIPPED) instead of "Để sau", and Escape does not close it. */
  required?: boolean;
}) {
  const options = onboarding.options;
  const { t } = useTranslation("recommendations");
  const { t: tAccount } = useTranslation("account");
  const [stepIndex, setStepIndexState] = useState(0);
  // The furthest step reached: the rail lets the customer jump back to any step up to it.
  const [furthest, setFurthest] = useState(0);
  const setStepIndex = (next: number | ((index: number) => number)) =>
    setStepIndexState((index) => {
      const value = typeof next === "function" ? next(index) : next;
      setFurthest((reached) => Math.max(reached, value));
      return value;
    });
  const [picks, setPicks] = useState<PreferenceForm>(EMPTY_FORM);
  const [voucher, setVoucher] = useState<Voucher | null>(null);
  const [done, setDone] = useState(false);
  const complete = useCompleteOnboarding();
  const skip = useSkipOnboarding();
  const savePreferences = useUpdatePreferences();
  const bounds = usePriceBounds();

  const step = STEPS[Math.min(stepIndex, STEPS.length - 1)];
  const isLast = stepIndex >= STEPS.length - 1;
  const busy = complete.isPending || skip.isPending || savePreferences.isPending;
  const matches = useBudgetMatches(picks, open && step === "budget");
  const missingStyle = useCitiesWithoutStyle(picks, open);
  const suggestions = useOnboardingHotels(toHotelsQuery(picks), open && step === "hotels");

  // Q3: a step with a required answer locks "Tiếp tục" until it is given.
  const blocker =
    step === "destinations" && !picks.cities.length
      ? t("onboarding.needDestination")
      : step === "party" && !picks.party
        ? t("onboarding.needParty")
        : step === "budget" && !picks.budgetMax
          ? t("onboarding.needBudget")
          : null;

  // Opened again from /account/preferences: closing records nothing.
  const later = () => {
    if (!busy) onClose();
  };
  // On sign-in: records SKIPPED, so the screen is not shown again; the account page still offers it.
  const skipNow = () => {
    if (!busy) skip.mutate(undefined, { onSuccess: onClose });
  };

  const showDone = (result: { voucher: Voucher | null }) => {
    setVoucher(result.voucher);
    setDone(true);
  };
  const finish = () => {
    complete.mutate(toInput(picks), {
      onSuccess: (result) => {
        if (!picks.budgetMin) return showDone(result);
        // The bottom of the range: a free-form preference the onboarding endpoint does not take. Its failure does not
        // undo the onboarding; the range then starts at the cheapest stay and the account page can set it again.
        savePreferences.mutate(
          { [PREFERENCE_KEYS.budgetMin]: picks.budgetMin },
          { onSettled: () => showDone(result) },
        );
      },
    });
  };

  const edit = (next: (prev: PreferenceForm) => PreferenceForm) => {
    complete.reset();
    setPicks(next);
  };
  /** An earlier answer changed: the hotels picked were offered for the old answers, so they go. */
  const answer = (next: (prev: PreferenceForm) => PreferenceForm) =>
    edit((prev) => ({ ...next(prev), hotels: [] }));
  const goTo = (key: StepKey) => setStepIndex(STEPS.indexOf(key));

  /** Whether each step's question is answered, and what was answered, for the rail. */
  const answered: Record<StepKey, boolean> = {
    profile: furthest > 0,
    destinations: picks.cities.length > 0,
    party: picks.party !== "",
    budget: picks.budgetMax !== "",
    extras: picks.amenities.length + picks.views.length > 0,
    hotels: picks.hotels.length > 0,
  };
  const summaries: Partial<Record<StepKey, string>> = {
    destinations: picks.cities.join(", "),
    party: PARTIES.find((item) => item.id === picks.party)?.title ?? "",
    budget: picks.budgetMax
      ? picks.budgetMin
        ? `${formatMoney(Number(picks.budgetMin))} – ${formatMoney(Number(picks.budgetMax))}`
        : t("onboarding.upTo", { price: formatMoney(Number(picks.budgetMax)) })
      : "",
    extras: picks.amenities.length + picks.views.length
      ? t("onboarding.pickedCount", { count: picks.amenities.length + picks.views.length })
      : "",
    hotels: picks.hotels.length ? t("onboarding.pickedCount", { count: picks.hotels.length }) : "",
  };
  /** A step can be opened from the rail once reached, and only while every required answer before it is given. */
  const canOpen = (index: number) =>
    index <= furthest &&
    STEPS.slice(1, index).every((key) => !REQUIRED_STEPS.includes(key) || answered[key]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) return;
        if (done) onClose();
        else if (!required) later();
      }}
      disablePointerDismissal
    >
      <DialogContent
        showCloseButton={false}
        // A fixed height so the frame does not jump between steps; only the step's own content scrolls.
        className={cn(
          "gap-0 overflow-hidden p-0",
          done
            ? "sm:max-w-lg"
            : "grid h-[min(44rem,calc(100dvh-2rem))] grid-rows-1 sm:max-w-4xl md:grid-cols-[17rem_minmax(0,1fr)]",
        )}
      >
        {done ? (
          <WelcomeDone voucher={voucher} onClose={onClose} />
        ) : (
          <>
            {/* The steps, on a wide screen: where the customer is, what is required, what they answered. */}
            <aside className="hidden min-h-0 flex-col border-r border-border bg-muted/40 md:flex">
              <div className="flex items-center gap-2.5 px-5 pt-5 pb-4">
                <span className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                  <Sparkles className="size-4.5" aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-foreground">{t("onboarding.railTitle")}</p>
                  <p className="text-xs text-muted-foreground">{t("onboarding.railSubtitle")}</p>
                </div>
              </div>
              <ol className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3" aria-label={t("onboarding.stepsAria")}>
                {STEPS.map((key, index) => {
                  const Icon = STEP_ICONS[key];
                  const current = index === stepIndex;
                  const isDone = index !== stepIndex && answered[key] && index <= furthest;
                  const isRequired = REQUIRED_STEPS.includes(key) || key === "profile";
                  const openable = !current && canOpen(index) && !busy;
                  return (
                    <li key={key}>
                      <button
                        type="button"
                        disabled={!openable}
                        aria-current={current ? "step" : undefined}
                        onClick={() => setStepIndex(index)}
                        className={cn(
                          "flex w-full items-start gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors",
                          current ? "bg-card shadow-xs ring-1 ring-border" : openable ? "hover:bg-card/70" : "",
                          !openable && !current && "cursor-default",
                        )}
                      >
                        <span
                          className={cn(
                            "flex size-8 shrink-0 items-center justify-center rounded-full border text-xs font-bold",
                            isDone
                              ? "border-primary bg-primary text-primary-foreground"
                              : current
                                ? "border-primary bg-primary/10 text-primary"
                                : "border-border bg-card text-muted-foreground",
                          )}
                          aria-hidden
                        >
                          {isDone ? <Check className="size-4" /> : <Icon className="size-4" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span
                            className={cn(
                              "block text-sm font-semibold",
                              current || isDone ? "text-foreground" : "text-muted-foreground",
                            )}
                          >
                            {t(`onboarding.stepLabel.${key}`)}
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {summaries[key] ||
                              (isRequired ? tAccount("preferences.required") : tAccount("preferences.optional"))}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
              <div className="m-3 flex items-start gap-2.5 rounded-xl border border-primary/25 bg-primary/5 p-3">
                <Gift className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <p className="text-xs leading-relaxed text-foreground">
                  <span className="font-semibold">{t("onboarding.voucherTitle")}</span>{" "}
                  <span className="text-muted-foreground">{t("onboarding.voucherHint")}</span>
                </p>
              </div>
            </aside>

            <section className="flex min-h-0 min-w-0 flex-col">
            <DialogHeader className="gap-1 px-5 pt-5 pb-4 sm:px-6">
              {/* On a small screen the rail is hidden: a segmented bar says where the customer is. */}
              <div className="mb-2 flex gap-1 md:hidden" aria-hidden>
                {STEPS.map((key, index) => (
                  <span
                    key={key}
                    className={cn("h-1.5 flex-1 rounded-full", index <= stepIndex ? "bg-primary" : "bg-muted")}
                  />
                ))}
              </div>
              <p className="flex items-center gap-2 text-xs font-semibold text-primary">
                {t("onboarding.step", { current: stepIndex + 1, total: STEPS.length })}
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-xs font-semibold",
                    REQUIRED_STEPS.includes(step) || step === "profile"
                      ? "bg-amber-100 text-amber-900"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  {REQUIRED_STEPS.includes(step) || step === "profile"
                    ? tAccount("preferences.required")
                    : tAccount("preferences.optional")}
                </span>
              </p>
              {/* `leading-snug`: the title's default `leading-none` clips Vietnamese marks at this size. */}
              <DialogTitle className="text-xl leading-snug font-bold tracking-tight">{t(TITLE_KEYS[step])}</DialogTitle>
              <DialogDescription className="text-sm">{t(DESC_KEYS[step])}</DialogDescription>
            </DialogHeader>

            {step === "profile" ? (
              <ProfileStep onDone={() => setStepIndex((index) => index + 1)} />
            ) : (
              <>
                <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6">
                  {step === "destinations" && (
                    <>
                      <span id="onboarding-destinations" className="sr-only">
                        {t("onboarding.destinationsAria")}
                      </span>
                      {/* The same search as /account/preferences (cities with hotels, VietMap places), its list shown
                          inline because a dropdown would be cut off by this scrolling area. */}
                      <DestinationPicker
                        inline
                        value={picks.cities}
                        onChange={(cities) => answer((prev) => ({ ...prev, cities }))}
                        max={MAX_CITIES}
                        labelledBy="onboarding-destinations"
                        missingStyle={missingStyle}
                        styles={partyStyles(picks.party)}
                      />
                    </>
                  )}

                  {step === "party" && (
                    <>
                      <span id="onboarding-party" className="sr-only">
                        {t("onboarding.travelParty")}
                      </span>
                      <PartyPicker
                        value={picks.party}
                        onChange={(party) => answer((prev) => ({ ...prev, party }))}
                        labelledBy="onboarding-party"
                      />
                    </>
                  )}

                  {step === "budget" && (
                    <div className="space-y-4">
                      <span id="onboarding-budget" className="sr-only">
                        {t("onboarding.budget")}
                      </span>
                      <BudgetRange
                        min={picks.budgetMin}
                        max={picks.budgetMax}
                        onChange={(budgetMin, budgetMax) => answer((prev) => ({ ...prev, budgetMin, budgetMax }))}
                        bounds={bounds}
                        labelledBy="onboarding-budget"
                      />
                      <MatchSummary
                        matches={matches}
                        onWidenMax={(value) =>
                          answer((prev) => ({ ...prev, budgetMax: String(Math.ceil(value / 10_000) * 10_000) }))
                        }
                        onWidenMin={(value) => {
                          const bottom = Math.floor(value / 10_000) * 10_000;
                          answer((prev) => ({ ...prev, budgetMin: bottom <= bounds.min ? "" : String(bottom) }));
                        }}
                        onChangeStyle={() => goTo("party")}
                        missingStyle={missingStyle}
                        styles={partyStyles(picks.party)}
                        onRemoveCity={(city) =>
                          answer((prev) => ({ ...prev, cities: prev.cities.filter((item) => item !== city) }))
                        }
                      />
                    </div>
                  )}

                  {step === "extras" && (
                    <div className="space-y-5">
                      <div className="space-y-2">
                        <h3 id="onboarding-amenities" className="text-sm font-bold text-foreground">
                          {t("onboarding.amenities")}
                        </h3>
                        <ChipPicker
                          items={AMENITIES}
                          value={picks.amenities}
                          onChange={(amenities) => answer((prev) => ({ ...prev, amenities }))}
                          labelledBy="onboarding-amenities"
                        />
                      </div>
                      {!!options?.views.length && (
                        <div className="space-y-2">
                          <h3 id="onboarding-views" className="text-sm font-bold text-foreground">
                            {t("onboarding.views")}
                          </h3>
                          <ChipPicker
                            items={options.views.map((view) => ({ id: view.id, label: view.name }))}
                            value={picks.views}
                            onChange={(views) => answer((prev) => ({ ...prev, views }))}
                            labelledBy="onboarding-views"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {step === "hotels" &&
                    (suggestions.isPending ? (
                      <div
                        className="flex min-h-40 items-center justify-center gap-2 text-sm text-muted-foreground"
                        role="status"
                      >
                        <Loader2 className="size-4 animate-spin" aria-hidden />{" "}
                        {t("onboarding.searchingHotels")}
                      </div>
                    ) : suggestions.isError ? (
                      <div className="flex min-h-40 flex-col items-center justify-center gap-3 text-center text-sm text-muted-foreground">
                        <p role="alert">
                          {getApiErrorMessage(suggestions.error)}
                        </p>
                        <Button
                          type="button"
                          variant="outline"
                          className="h-10 px-4"
                          onClick={() => void suggestions.refetch()}
                        >
                          {t("onboarding.retry")}
                        </Button>
                      </div>
                    ) : !suggestions.data.length ? (
                      <p className="flex min-h-40 items-center justify-center px-4 text-center text-sm text-muted-foreground">
                        {t("onboarding.noHotels")}
                      </p>
                    ) : (
                      <div
                        className="grid grid-cols-2 gap-3 sm:grid-cols-3"
                        role="group"
                        aria-label={t("onboarding.hotelsAria")}
                      >
                        {suggestions.data.map((hotel) => {
                          const active = picks.hotels.includes(hotel.id);
                          return (
                            <PickTile
                              key={hotel.id}
                              active={active}
                              onClick={() =>
                                edit((prev) => ({
                                  ...prev,
                                  hotels: toggleItem(prev.hotels, hotel.id),
                                }))
                              }
                              image={hotel.imageUrl}
                              title={hotel.name}
                              subtitle={
                                <span className="flex flex-col gap-1">
                                  <span className="flex items-center gap-1">
                                    <MapPin className="size-3" aria-hidden />{" "}
                                    {hotel.city}
                                    {hotel.rating !== null && (
                                      <>
                                        <Star
                                          className="ml-1 size-3 fill-amber-400 text-amber-400"
                                          aria-hidden
                                        />
                                        {hotel.rating.toFixed(1)}
                                      </>
                                    )}
                                  </span>
                                  {hotel.pricePerNightFrom !== null && (
                                    <span
                                      className={cn(
                                        hotel.overBudget &&
                                          "font-semibold text-amber-700",
                                      )}
                                    >
                                      {t("onboarding.priceFrom", { price: formatMoney(hotel.pricePerNightFrom) })}
                                      {hotel.overBudget && ` · ${t("onboarding.overBudget")}`}
                                    </span>
                                  )}
                                  {hotel.matches.length > 0 && (
                                    <span className="line-clamp-2 text-primary">
                                      {t("onboarding.matches", { matches: hotel.matches.join(" · ") })}
                                    </span>
                                  )}
                                </span>
                              }
                            />
                          );
                        })}
                      </div>
                    ))}
                </div>

                <div className="border-t border-border px-5 py-3 sm:px-6">
                  {(complete.error ?? skip.error) && (
                    <p role="alert" className="mb-2 text-sm text-destructive">
                      {getApiErrorMessage(complete.error ?? skip.error)}
                    </p>
                  )}
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-10 px-3"
                      onClick={required ? skipNow : later}
                      disabled={busy}
                    >
                      {required ? t("onboarding.skip") : t("onboarding.later")}
                    </Button>
                    <span
                      className="ml-auto hidden text-xs text-muted-foreground sm:inline"
                      aria-live="polite"
                    >
                      {blocker ?? (step === "extras" || step === "hotels" ? tAccount("preferences.optional") : null)}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      className="ml-auto h-10 px-4 sm:ml-0"
                      onClick={() => setStepIndex((index) => index - 1)}
                      disabled={busy}
                    >
                      {t("onboarding.back")}
                    </Button>
                    {isLast ? (
                      <Button
                        type="button"
                        className="h-10 gap-1.5 px-4"
                        onClick={finish}
                        disabled={busy}
                      >
                        {busy ? (
                          <Loader2
                            className="size-4 animate-spin"
                            aria-hidden
                          />
                        ) : (
                          <Gift className="size-4" aria-hidden />
                        )}
                        {t("onboarding.finish")}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        className="h-10 px-5"
                        onClick={() => setStepIndex((index) => index + 1)}
                        disabled={busy || blocker !== null}
                      >
                        {t("onboarding.continue")}
                      </Button>
                    )}
                  </div>
                  {blocker && (
                    <p className="mt-2 text-right text-xs text-muted-foreground sm:hidden" aria-hidden>
                      {blocker}
                    </p>
                  )}
                </div>
              </>
            )}
            </section>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function PickTile({
  active,
  onClick,
  image,
  title,
  subtitle,
}: {
  active: boolean;
  onClick: () => void;
  image: string | null;
  title: string;
  subtitle: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={title}
      onClick={onClick}
      className={cn(
        "group relative overflow-hidden rounded-xl border-2 text-left transition-all focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
        active
          ? "border-primary shadow-sm"
          : "border-transparent ring-1 ring-border hover:ring-primary/40",
      )}
    >
      <div className="relative aspect-4/3 bg-muted">
        <Image
          src={image ?? FALLBACK_IMAGE}
          alt=""
          fill
          sizes="(min-width: 640px) 200px, 45vw"
          className="object-cover"
        />
        {active && (
          <span className="absolute top-2 right-2 flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground shadow">
            <Check className="size-3.5" aria-hidden />
          </span>
        )}
      </div>
      <div className={cn("p-2.5", active && "bg-primary/5")}>
        <p className="line-clamp-1 text-sm font-bold text-foreground">
          {title}
        </p>
        <div className="mt-0.5 text-xs text-muted-foreground">{subtitle}</div>
      </div>
    </button>
  );
}

function WelcomeDone({
  voucher,
  onClose,
}: {
  voucher: Voucher | null;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation("recommendations");
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!voucher) return;
    try {
      await navigator.clipboard.writeText(voucher.code);
      setCopied(true);
    } catch {
      // Clipboard blocked: the code is on screen and in /account/rewards.
    }
  };

  return (
    <div className="flex flex-col items-center gap-4 p-6 text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
        <Gift className="size-7" aria-hidden />
      </span>
      <DialogHeader className="items-center gap-1">
        <DialogTitle className="text-xl font-bold">{t("welcome.title")}</DialogTitle>
        <DialogDescription className="text-sm">
          {t("welcome.description")}
        </DialogDescription>
      </DialogHeader>

      {voucher && (
        <div className="w-full rounded-2xl border-2 border-dashed border-primary/40 bg-primary/5 p-4">
          <p className="text-xs font-semibold text-muted-foreground uppercase">
            {t("welcome.voucher")}
          </p>
          <div className="mt-1 flex items-center justify-center gap-2">
            <span className="font-mono text-2xl font-bold tracking-wider text-primary">
              {voucher.code}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-10"
              onClick={copy}
              aria-label={t("welcome.copy")}
            >
              {copied ? (
                <Check className="size-4 text-emerald-600" />
              ) : (
                <Copy className="size-4" />
              )}
            </Button>
          </div>
          <p className="mt-1 text-sm font-semibold text-foreground">
            {describeVoucherDiscount(voucher)}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {voucher.minBookingAmount
              ? `${t("welcome.minOrder", { amount: formatMoney(voucher.minBookingAmount) })} · `
              : ""}
            {t("welcome.allHotels")}
            {voucher.expiresAt
              ? ` · ${t("welcome.expires", { date: new Date(voucher.expiresAt).toLocaleDateString(i18n.language === "en" ? "en-US" : "vi-VN") })}`
              : ""}
          </p>
          <p className="mt-2 text-xs text-muted-foreground">
            {t("welcome.hint")}
          </p>
        </div>
      )}

      <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="ghost"
          className="h-10 px-4"
          onClick={onClose}
        >
          {t("welcome.done")}
        </Button>
        <Link
          href="/recommendations"
          onClick={onClose}
          className={cn(buttonVariants(), "h-10 px-5")}
        >
          {t("welcome.viewRecommendations")}
        </Link>
      </div>
    </div>
  );
}
