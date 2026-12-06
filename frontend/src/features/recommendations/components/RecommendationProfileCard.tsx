"use client";

import Link from "next/link";
import { Trans, useTranslation } from "react-i18next";
import { EyeOff, History, Sparkles, TriangleAlert } from "lucide-react";
import type { RecommendationProfile, Recommendations } from "@stayreco/shared";
import { buttonVariants } from "@/components/ui/button";
import { useMyPreferences } from "@/features/account/api/rewards-queries";
import { AMENITIES, STYLES } from "@/features/account/lib/preference-options";
import { PREFERENCE_KEYS } from "@/features/account/preferences/preference-model";
import { formatMoney } from "@/features/stays/lib/format";
import { cn } from "@/lib/utils";

const styleLabel = (id: string) => STYLES.find((s) => s.id === id)?.title ?? id;
const amenityLabel = (id: string) => AMENITIES.find((a) => a.id === id)?.label ?? id;
const PARTY = {
  SOLO: "profile.partySolo",
  COUPLE: "profile.partyCouple",
  GROUP: "profile.partyGroup",
} as const;

/**
 * "Hệ thống hiểu bạn thế nào": what the customer's list is built from (`profile` of `GET /me/recommendations`): how
 * many stays the model knows, the share of the score from their history against their preferences (the model's own
 * weights, so a new customer reads 0% history and a regular most of it), what they said they like, and what was left
 * out of the list on purpose.
 */
export function RecommendationProfileCard({
  profile,
  source,
}: {
  profile: RecommendationProfile;
  source: Recommendations["source"];
}) {
  const { t } = useTranslation("recommendations");
  const { stays, weights, preferences, excluded, budgetConflict, learned } = profile;
  // The bottom of the price range is a preference the profile does not carry (yet): read from the saved preferences.
  const budgetMin = Number(useMyPreferences().data?.[PREFERENCE_KEYS.budgetMin]) || null;
  const budget = preferences.budgetPerNight
    ? budgetMin
      ? t("profile.priceRange", { from: formatMoney(budgetMin), to: formatMoney(preferences.budgetPerNight) })
      : t("profile.under", { price: formatMoney(preferences.budgetPerNight) })
    : null;
  const liked = [
    ...preferences.travelStyles.map(styleLabel),
    ...preferences.cities,
    ...preferences.roomAmenities.map(amenityLabel),
    ...(budget ? [budget] : []),
  ];
  // Hotels ticked at onboarding are a choice too: someone who only ticked hotels has chosen something.
  const choseAnything = liked.length > 0 || preferences.pickedHotels > 0;
  const left = [
    excluded.disliked > 0 && t("profile.disliked", { count: excluded.disliked }),
    excluded.upcoming > 0 && t("profile.upcoming", { count: excluded.upcoming }),
  ].filter(Boolean) as string[];
  // In words, not shares: what the list leans on. A new customer has only their answers; a regular mostly their trips;
  // a customer who chose nothing only their trips and guests like them.
  const basis =
    stays === 0
      ? choseAnything
        ? t("profile.basisNewWithPrefs")
        : t("profile.basisNewNoPrefs")
      : weights.history >= 0.5
        ? t("profile.basisHistory", { count: stays })
        : choseAnything
          ? t("profile.basisMixed", { count: stays })
          : t("profile.basisNoPrefs", { count: stays });

  return (
    <section
      className="space-y-4 rounded-2xl border border-border bg-card p-4 shadow-xs sm:p-5"
      aria-labelledby="reco-profile"
    >
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <Sparkles className="size-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 id="reco-profile" className="text-base font-bold text-foreground">
            {t("profile.title")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {basis}
            {source === "PREFERENCES" && ` ${t("profile.updatingSoon")}`}
          </p>
        </div>
      </div>

      {budgetConflict && (
        <div
          role="status"
          className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
        >
          <p className="flex gap-2">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
            <span>
              {budgetConflict.cheapest === null ? (
                <Trans
                  ns="recommendations"
                  i18nKey="profile.conflictNone"
                  values={{
                    styles: budgetConflict.styles.map(styleLabel).join(", "),
                    where: budgetConflict.cities.length
                      ? t("profile.inCities", { cities: budgetConflict.cities.join(", ") })
                      : "",
                  }}
                  components={{ b: <strong /> }}
                />
              ) : (
                <Trans
                  ns="recommendations"
                  i18nKey="profile.conflictBudget"
                  values={{
                    styles: budgetConflict.styles.map(styleLabel).join(", "),
                    budget: formatMoney(budgetConflict.budgetPerNight),
                    where: budgetConflict.cities.length
                      ? t("profile.inCities", { cities: budgetConflict.cities.join(", ") })
                      : "",
                    cheapest: formatMoney(budgetConflict.cheapest),
                  }}
                  components={{ b: <strong /> }}
                />
              )}{" "}
              {t("profile.conflictNote")}
            </span>
          </p>
          <div className="flex flex-wrap gap-2 pl-6">
            <Link href="/account/preferences" className={cn(buttonVariants({ variant: "outline" }), "h-10 bg-card")}>
              {t("profile.editBudget")}
            </Link>
          </div>
        </div>
      )}

      <div className="grid gap-3 border-t border-border pt-4 text-sm sm:grid-cols-2">
        {learned ? (
          <div>
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase text-muted-foreground">
              <History className="size-3.5 text-primary" aria-hidden />
              {t("profile.learnedTitle", { count: stays })}
            </p>
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {[
                ...learned.styles.map(styleLabel),
                ...learned.cities,
                ...(learned.party ? [t(PARTY[learned.party])] : []),
                ...(learned.priceRange
                  ? [
                      learned.priceRange.from === learned.priceRange.to
                        ? t("profile.priceAbout", { price: formatMoney(learned.priceRange.from) })
                        : t("profile.priceRange", { from: formatMoney(learned.priceRange.from), to: formatMoney(learned.priceRange.to) }),
                    ]
                  : []),
              ].map((item) => (
                <li key={item} className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
                  {item}
                </li>
              ))}
            </ul>
            {/* What they chose still counts for a regular (a smaller nudge): shown so a change they save is visible. */}
            {choseAnything && (
              <p className="mt-1.5 text-xs text-foreground">
                <span className="font-semibold">{t("profile.chosenTitle")}:</span>{" "}
                {[
                  ...liked,
                  ...(preferences.pickedHotels > 0 ? [t("profile.pickedHotels", { count: preferences.pickedHotels })] : []),
                ].join(" · ")}
              </p>
            )}
            <p className="mt-1.5 text-xs text-muted-foreground">
              {t("profile.learnedBasis", { count: learned.liked })}{" "}
              <Link href="/account/preferences" className="font-semibold text-primary hover:underline">
                {t("profile.editPreferences")}
              </Link>
            </p>
          </div>
        ) : (
          <div>
            <p className="text-xs font-semibold uppercase text-muted-foreground">{t("profile.chosenTitle")}</p>
            {choseAnything ? (
              <ul className="mt-1.5 flex flex-wrap gap-1.5">
                {liked.map((item) => (
                  <li key={item} className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-foreground">
                    {item}
                  </li>
                ))}
                {preferences.pickedHotels > 0 && (
                  <li className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-foreground">
                    {t("profile.pickedHotels", { count: preferences.pickedHotels })}
                  </li>
                )}
              </ul>
            ) : (
              <p className="mt-1 text-xs text-muted-foreground">
                {t("profile.nothingChosen")}{" "}
                <Link href="/account/preferences" className="font-semibold text-primary hover:underline">
                  {t("profile.chooseNow")}
                </Link>
              </p>
            )}
          </div>
        )}
        <div>
          <p className="flex items-center gap-1 text-xs font-semibold uppercase text-muted-foreground">
            <EyeOff className="size-3.5" aria-hidden /> {t("profile.excludedTitle")}
          </p>
          <p className="mt-1.5 text-xs text-foreground">{left.length ? left.join(" · ") : t("profile.none")}</p>
        </div>
      </div>
    </section>
  );
}
