import { TRAVEL_PARTIES } from "@stayreco/shared";
import type { Preferences } from "@/services/rewards.service";

/**
 * The travel preferences as one set of answers, shared by `/account/preferences` and the first-login dialog (plan
 * "Sở thích du lịch và gợi ý", Q1–Q8). Stored in `customer_preference` (docs/api/customer-wallet.md "Preferences"): the
 * backend does not interpret the keys, the recommender reads the same names. Lists are comma-separated.
 *
 * Three answers are required, together or not at all (Q1, Q3): a destination, who the guest travels with and a price
 * range. Who they travel with replaced the travel style: a trip's purpose changes from one stay to the next.
 * Amenities, views and liked hotels are optional (C4).
 */
export const PREFERENCE_KEYS = {
  party: "travelParty",
  /** Hotel styles an older version of this screen saved; removed on the next save, as the screen no longer asks. */
  legacyStyles: "travelStyles",
  amenities: "roomAmenities",
  views: "preferredViews",
  hotels: "likedHotels",
  // Onboarding saves every city in `preferredCities` and the first in `favouriteCity`; the recommender reads
  // `preferredCities` first, so both are written or a change here would be ignored.
  cities: "preferredCities",
  city: "favouriteCity",
  /** Top of the price range, whole dong. The recommender, onboarding and the assistant already read it as "at most". */
  budgetMax: "budgetPerNight",
  /** Bottom of the price range, whole dong; absent when the range starts at the cheapest stay (plan step 2). */
  budgetMin: "budgetMin",
} as const;

/** Destinations one customer may pick (a longer list saved by onboarding is kept). */
export const MAX_CITIES = 5;

export type PreferenceForm = {
  cities: string[];
  /** One of `TRAVEL_PARTIES`, '' when not answered. */
  party: string;
  /** Whole dong as strings, '' when not set. `budgetMax` set means the price range is answered. */
  budgetMin: string;
  budgetMax: string;
  amenities: string[];
  views: string[];
  hotels: string[];
};

export type RequiredAnswer = "cities" | "party" | "budget";

export const EMPTY_FORM: PreferenceForm = {
  cities: [],
  party: "",
  budgetMin: "",
  budgetMax: "",
  amenities: [],
  views: [],
  hotels: [],
};

const splitList = (value: string | undefined) =>
  value
    ? value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean)
    : [];

const amount = (value: string | undefined) => (value && Number(value) > 0 ? String(Math.round(Number(value))) : "");

export function toForm(preferences: Preferences): PreferenceForm {
  const cities = splitList(preferences[PREFERENCE_KEYS.cities]);
  return {
    cities: cities.length ? cities : splitList(preferences[PREFERENCE_KEYS.city]),
    party: (TRAVEL_PARTIES as readonly string[]).includes(preferences[PREFERENCE_KEYS.party] ?? "")
      ? preferences[PREFERENCE_KEYS.party]!
      : "",
    budgetMin: amount(preferences[PREFERENCE_KEYS.budgetMin]),
    budgetMax: amount(preferences[PREFERENCE_KEYS.budgetMax]),
    amenities: splitList(preferences[PREFERENCE_KEYS.amenities]),
    views: splitList(preferences[PREFERENCE_KEYS.views]),
    hotels: splitList(preferences[PREFERENCE_KEYS.hotels]),
  };
}

/** Every key this screen owns; an empty value is sent as `null`, which removes the key. */
export function toPayload(form: PreferenceForm): Record<string, string | null> {
  const list = (items: string[]) => (items.length ? items.join(",") : null);
  return {
    [PREFERENCE_KEYS.cities]: list(form.cities),
    [PREFERENCE_KEYS.city]: form.cities[0] ?? null,
    [PREFERENCE_KEYS.party]: form.party || null,
    [PREFERENCE_KEYS.legacyStyles]: null,
    [PREFERENCE_KEYS.budgetMax]: form.budgetMax || null,
    [PREFERENCE_KEYS.budgetMin]: form.budgetMax && form.budgetMin ? form.budgetMin : null,
    [PREFERENCE_KEYS.amenities]: list(form.amenities),
    [PREFERENCE_KEYS.views]: list(form.views),
    [PREFERENCE_KEYS.hotels]: list(form.hotels),
  };
}

/** "Xoá hết sở thích": every key this screen owns removed. */
export function clearPayload(): Record<string, null> {
  return Object.fromEntries(Object.values(PREFERENCE_KEYS).map((key) => [key, null]));
}

/** The required answers still missing, in the order the screens ask them. */
export function missingAnswers(form: PreferenceForm): RequiredAnswer[] {
  return [
    !form.cities.length && ("cities" as const),
    !form.party && ("party" as const),
    !form.budgetMax && ("budget" as const),
  ].filter((item): item is RequiredAnswer => Boolean(item));
}

/** Nothing at all is chosen: the "skip everything" side of Q1. */
export function isEmptyForm(form: PreferenceForm) {
  return Object.values(form).every((value) => (Array.isArray(value) ? value.length === 0 : value === ""));
}

/** Lists compared as sets (the same picks in another order are not a change); cities keep their order. */
export function sameForm(a: PreferenceForm, b: PreferenceForm) {
  const sameSet = (x: string[], y: string[]) => x.length === y.length && x.every((item) => y.includes(item));
  return (
    a.cities.join(",") === b.cities.join(",") &&
    a.party === b.party &&
    sameSet(a.amenities, b.amenities) &&
    sameSet(a.views, b.views) &&
    sameSet(a.hotels, b.hotels) &&
    a.budgetMin === b.budgetMin &&
    a.budgetMax === b.budgetMax
  );
}

export const toggleItem = (list: string[], id: string) =>
  list.includes(id) ? list.filter((item) => item !== id) : [...list, id];

/**
 * The hotel styles a party asks for: a family wants family hotels (backend onboarding-taste.ts `TRAVEL_PARTY_STYLES`).
 * Used to warn about a city with no hotel of that style.
 */
export const partyStyles = (party: string): string[] => (party === "family" ? ["family"] : []);
