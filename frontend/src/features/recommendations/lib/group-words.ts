import type { TFunction } from "i18next";
import type { RecommendationExplanation } from "@stayreco/shared";

type GroupReview = NonNullable<RecommendationExplanation["groupReview"]>;

/**
 * A demographic group in the page's language ("nữ 25–34 tuổi người Việt Nam", "women aged 25–34 from Việt Nam"): the
 * recommender sends the fields, the page puts them in words. The nationality stays as the guests typed it.
 */
export function groupWords(group: Pick<GroupReview, "gender" | "ageGroup" | "nationality">, t: TFunction) {
  return [
    t(`group.gender.${group.gender}`),
    t(`group.age.${group.ageGroup}`),
    t("group.from", { nationality: group.nationality }),
  ]
    .filter(Boolean)
    .join(" ");
}

/** The hotel styles as the amenities that make them ("hồ bơi, spa & massage"), never the style's name. */
export function styleAmenities(styles: readonly string[], t: TFunction) {
  return styles.map((id) => t(`why.styleAmenities.${id}`, { defaultValue: id })).join(", ");
}
