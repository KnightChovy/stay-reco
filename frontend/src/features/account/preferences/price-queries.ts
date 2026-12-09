"use client";

import { useQueries, useQuery } from "@tanstack/react-query";
import type { OnboardingHotelSuggestion, TravelParty } from "@stayreco/shared";
import { getPriceBounds, type PriceBounds } from "@/services/stays.service";
import { recommendationKeys, useOnboardingHotels } from "@/features/recommendations/api/recommendation-queries";
import { getOnboardingHotels } from "@/services/recommendations.service";
import { partyStyles, type PreferenceForm } from "./preference-model";

/** The slider's ends while `GET /destinations/price-range` is not served (or fails, or has nothing on sale). */
export const FALLBACK_BOUNDS: PriceBounds = { min: 100_000, max: 10_000_000 };

/** The top of the slider is never below this, even when the dearest stay on sale is cheaper. */
const MIN_TOP = 10_000_000;

/** A price this far outside the range still counts as within it (the recommender's BUDGET_SLACK, C3). */
export const BUDGET_SLACK = 1.2;

/** The cheapest and dearest stay on StayReco, rounded outwards so the ends read as round amounts. */
export function usePriceBounds(): PriceBounds {
  const query = useQuery({
    queryKey: ["stays", "price-bounds"] as const,
    queryFn: getPriceBounds,
    staleTime: 60 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const bounds = query.data && query.data.max > query.data.min ? query.data : FALLBACK_BOUNDS;
  return {
    min: Math.max(0, Math.floor(bounds.min / 50_000) * 50_000),
    max: Math.max(MIN_TOP, Math.ceil(bounds.max / 100_000) * 100_000),
  };
}

export type BudgetMatches =
  | { state: "incomplete" }
  | { state: "loading" }
  | { state: "error" }
  | {
      state: "ready";
      /** Hotels of a chosen style, in a chosen city, within the range. */
      count: number;
      /** The list holds at most 12 hotels, so a full one means "12 or more". */
      capped: boolean;
      /** No hotel of the style there at all: only "Đổi phong cách" helps. */
      noStyleHere: boolean;
      /** Raising the top to this would bring the nearest dearer hotel in (null when there is none). */
      widenMaxTo: number | null;
      /** Lowering the bottom to this would bring the nearest cheaper hotel in. */
      widenMinTo: number | null;
    };

const LIST_SIZE = 12;

/**
 * Q7: how many hotels fit the destinations, styles and price range together, and how to widen the range when none
 * does. Read from `GET /me/onboarding/hotels` (hotels of a chosen style in the cities picked, at most 12, those more
 * than 20% over `budgetPerNight` last with `overBudget`); the bottom of the range is checked here, with the same slack.
 * A dedicated count endpoint would lift the cap of 12 (see the backend notes of the plan).
 */
export function useBudgetMatches(form: PreferenceForm, enabled = true): BudgetMatches {
  const complete = form.cities.length > 0 && form.party !== "" && form.budgetMax !== "";
  const query = useOnboardingHotels(
    { cities: form.cities, travelParty: form.party as TravelParty, budgetPerNight: Number(form.budgetMax) || undefined },
    enabled && complete,
  );
  if (!complete) return { state: "incomplete" };
  if (query.isPending) return { state: "loading" };
  if (query.isError) return { state: "error" };

  const min = Number(form.budgetMin) || 0;
  const hotels = query.data;
  const price = (hotel: OnboardingHotelSuggestion) => hotel.pricePerNightFrom;
  const under = (hotel: OnboardingHotelSuggestion) => {
    const p = price(hotel);
    return min > 0 && p !== null && p * BUDGET_SLACK < min;
  };
  const inRange = hotels.filter((hotel) => !hotel.overBudget && !under(hotel));
  const dearer = hotels.flatMap((hotel) => (hotel.overBudget && price(hotel) !== null ? [price(hotel)!] : []));
  const cheaper = hotels.flatMap((hotel) => (under(hotel) ? [price(hotel)!] : []));
  return {
    state: "ready",
    count: inRange.length,
    capped: hotels.length >= LIST_SIZE && inRange.length === hotels.length,
    noStyleHere: hotels.length === 0,
    widenMaxTo: dearer.length ? Math.min(...dearer) : null,
    widenMinTo: cheaper.length ? Math.max(...cheaper) : null,
  };
}

const MAX_CITY_CHECKS = 5;

/**
 * The chosen cities with no hotel of any chosen style at all (Hà Nội has no resort): ranking puts style before city, so
 * such a city never shows on the list. One `GET /me/onboarding/hotels` per city, without a price: a single call holds
 * at most 12 hotels and one city's resorts could fill it. Nothing is asked before a style is chosen.
 */
export function useCitiesWithoutStyle(form: Pick<PreferenceForm, "cities" | "party">, enabled = true): string[] {
  const cities = form.cities.slice(0, MAX_CITY_CHECKS);
  const on = enabled && partyStyles(form.party).length > 0;
  const results = useQueries({
    queries: cities.map((city) => {
      const query = { cities: [city], travelParty: form.party as TravelParty };
      return {
        queryKey: recommendationKeys.onboardingHotels(query),
        queryFn: () => getOnboardingHotels(query),
        enabled: on,
        staleTime: 5 * 60 * 1000,
      };
    }),
  });
  if (!on) return [];
  return cities.filter((_, index) => results[index]?.data?.length === 0);
}
