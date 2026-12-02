import { z } from 'zod';
import { repeatedQuery } from './common';

/** What onboarding asks for (docs/design/onboarding-welcome-voucher.md, W2; plan "Sở thích du lịch và gợi ý", Q1/Q3). */
export const ONBOARDING_LIMITS = {
  /**
   * Picks in total under the former rule (any 3). Finishing now needs the three required answers instead
   * (`requiredPreferenceAnswers`); kept for screens not yet moved to that rule.
   */
  minPicks: 3,
  /** At most this many of each list. */
  maxPerList: 20,
  /** Hotels offered to pick from. */
  hotelsOffered: 12,
} as const;

/** A short identifier from the frontend's own lists (travel styles, room amenities), as `/account/preferences` writes them. */
const listId = z.string().trim().regex(/^[a-z0-9-]{1,40}$/, 'lowercase letters, digits and hyphens');

const unique = <T extends z.ZodType>(item: T) =>
  z
    .array(item)
    .max(ONBOARDING_LIMITS.maxPerList)
    .refine((v) => new Set(v).size === v.length, 'items must be different')
    .optional();

/** A price per night in whole dong, as the budget is stored. */
const amount = z.number().int().positive().max(1_000_000_000);

/**
 * The answers travel preferences cannot do without, all three or none (plan Q1/Q3): at least one destination, at
 * least one travel style, and the top of the price range. Returns the ones missing from these answers, in the order
 * the screens ask them.
 */
export function requiredPreferenceAnswers(answers: {
  cities: number;
  travelStyles: number;
  budgetPerNight: boolean;
}): ('cities' | 'travelStyles' | 'budgetPerNight')[] {
  return [
    answers.cities === 0 && ('cities' as const),
    answers.travelStyles === 0 && ('travelStyles' as const),
    !answers.budgetPerNight && ('budgetPerNight' as const),
  ].filter((v): v is 'cities' | 'travelStyles' | 'budgetPerNight' => Boolean(v));
}

/**
 * `POST /me/onboarding`: what the customer picked on their first sign-in. A destination, a travel style and the top
 * of the price range are required (`requiredPreferenceAnswers`); the bottom of the range, room amenities, views and
 * hotels are optional. Skipping everything is `POST /me/onboarding/skip`.
 *
 * Cities, hotels and views are checked against what `GET /me/onboarding` offered. Travel styles and room amenities are
 * the frontend's own lists, the same ones `/account/preferences` saves, so they are only checked for shape.
 */
export const completeOnboardingSchema = z
  .strictObject({
    cities: unique(z.string().trim().min(1).max(100)),
    hotelIds: unique(z.uuid()),
    viewIds: unique(z.uuid()),
    travelStyles: unique(listId),
    roomAmenities: unique(listId),
    /** The top of the price range: the most the customer wants to pay a night, in whole dong. */
    budgetPerNight: amount.optional(),
    /** The bottom of the price range, in whole dong; left out when it starts at the cheapest stay. */
    budgetMin: amount.optional(),
  })
  .superRefine((v, ctx) => {
    for (const field of requiredPreferenceAnswers({
      cities: v.cities?.length ?? 0,
      travelStyles: v.travelStyles?.length ?? 0,
      budgetPerNight: v.budgetPerNight !== undefined,
    })) {
      ctx.addIssue({ code: 'custom', path: [field], message: 'required' });
    }
    if (v.budgetMin !== undefined && v.budgetPerNight !== undefined && v.budgetMin >= v.budgetPerNight) {
      ctx.addIssue({ code: 'custom', path: ['budgetMin'], message: 'must be below budgetPerNight' });
    }
  });
export type CompleteOnboardingInput = z.infer<typeof completeOnboardingSchema>;

const atMost = (n: number) => (v: unknown[]) => v.length <= n;
const tooMany = `at most ${ONBOARDING_LIMITS.maxPerList}`;

/**
 * `GET /me/onboarding/hotels`: the answers given so far (the earlier steps of the screen), so the hotel step offers
 * only hotels that fit them. Every field is optional; lists may be repeated (`?cities=Đà Lạt&cities=Hà Nội`).
 */
export const onboardingHotelsQuerySchema = z.object({
  cities: repeatedQuery(z.string().trim().min(1).max(100))
    .refine(atMost(ONBOARDING_LIMITS.maxPerList), tooMany)
    .optional(),
  travelStyles: repeatedQuery(listId).refine(atMost(ONBOARDING_LIMITS.maxPerList), tooMany).optional(),
  roomAmenities: repeatedQuery(listId).refine(atMost(ONBOARDING_LIMITS.maxPerList), tooMany).optional(),
  viewIds: repeatedQuery(z.uuid()).refine(atMost(ONBOARDING_LIMITS.maxPerList), tooMany).optional(),
  budgetPerNight: z.coerce.number().int().positive().max(1_000_000_000).optional(),
});
export type OnboardingHotelsQuery = z.infer<typeof onboardingHotelsQuerySchema>;
