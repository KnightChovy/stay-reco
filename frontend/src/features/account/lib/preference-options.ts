import { Baby, Briefcase, Heart, Palmtree, User, Users } from "lucide-react";
import i18n from "@/i18n";

const t = (key: string) => i18n.t(`account:preferences.${key}`);

/**
 * The frontend's own preference lists, shared by /account/preferences and first-login onboarding. Their ids are what
 * both save (`travelParty`, `roomAmenities`, comma-separated) and what the recommender reads: never rename one.
 * Labels are getters so they follow the current language each time they are read.
 */
const style = (id: string, icon: typeof Palmtree) => ({
  id,
  icon,
  get title() {
    return t(`styles.${id}.title`);
  },
  get desc() {
    return t(`styles.${id}.desc`);
  },
});

/**
 * The hotel styles (shared `TRAVEL_STYLES`), each read from the amenities a hotel lists, for badges, the search filter
 * and the labels of older answers. Onboarding no longer asks for one: it asks who the guest travels with (`PARTIES`).
 */
export const STYLES = [style("resort", Palmtree), style("business", Briefcase), style("family", Baby)];

const party = (id: string, icon: typeof Palmtree) => ({
  id,
  icon,
  get title() {
    return t(`party.${id}.title`);
  },
  get desc() {
    return t(`party.${id}.desc`);
  },
});

/** Who the guest usually travels with (shared `TRAVEL_PARTIES`), one of them, saved as `travelParty`. */
export const PARTIES = [party("solo", User), party("couple", Heart), party("family", Baby), party("group", Users)];

const amenity = (id: string) => ({
  id,
  get label() {
    return t(`amenities.${id}`);
  },
});

export const AMENITIES = ["pool", "view", "breakfast", "spa", "quiet", "tub", "shuttle", "parking"].map(amenity);

// The budget is a price range picked on a slider (`BudgetRange` in @/features/account/preferences), not a fixed list.
