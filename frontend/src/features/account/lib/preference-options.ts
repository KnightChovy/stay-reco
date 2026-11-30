import { Briefcase, Coffee, Palmtree, Trees, Users, Utensils } from "lucide-react";
import i18n from "@/i18n";

const t = (key: string) => i18n.t(`account:preferences.${key}`);

/**
 * The frontend's own preference lists, shared by /account/preferences and first-login onboarding. Their ids are what
 * both save (`travelStyles`, `roomAmenities`, comma-separated) and what the recommender reads: never rename one.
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

export const STYLES = [
  style("resort", Palmtree),
  style("nature", Trees),
  style("foodie", Utensils),
  style("business", Briefcase),
  style("family", Users),
  style("chill", Coffee),
];

const amenity = (id: string) => ({
  id,
  get label() {
    return t(`amenities.${id}`);
  },
});

export const AMENITIES = ["pool", "view", "breakfast", "spa", "quiet", "tub", "shuttle", "parking"].map(amenity);

const budget = (id: string, key: string) => ({
  id,
  get label() {
    return t(`budgets.${key}`);
  },
});

export const BUDGETS = [
  budget("", "none"),
  budget("150000", "under150k"),
  budget("200000", "under200k"),
  budget("250000", "under250k"),
  budget("350000", "under350k"),
];
