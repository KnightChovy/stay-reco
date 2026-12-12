import { Injectable } from '@nestjs/common';
import {
  type RecommendationProfile,
  type RecommendedHotel,
  TRAVEL_PARTIES,
} from '@stayreco/shared';
import { toNumber } from '../../common/http/decimal';
import { PrismaService } from '../../prisma/prisma.service';
import {
  fold,
  HOTEL_STYLES,
  wantedStyles,
} from '../onboarding/onboarding-taste';
import { HotelStyles } from './hotel-styles';

/** The recommender's shrinkage constant for the history part (recommender/weights.py K_USER). */
const K_USER = 5;
/** How fast a customer who gave no preferences moves from their group to the content part (weights.py K_CONTENT). */
const K_CONTENT = 3;
/** A stay rated at least this is one the customer liked (recommender LIKED_AGAIN). */
const LIKED = 4;
/** Below this many liked stays the history says too little to name a style. */
const LEARNED_MIN = 3;
/**
 * From this many rated stays the list follows the history more than the answers (n / (n + K_USER) reaches 0.5, and
 * the recommender orders by the score), so the box says what the stays show instead of what was chosen.
 */
const REGULAR = 5;
/** A hotel this far over the budget per night still counts as within it (recommender BUDGET_SLACK). */
const BUDGET_SLACK = 1.2;

const split = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

/**
 * What a customer's list is built from, for the "Hệ thống hiểu bạn thế nào" box: how many stays the model knows, the
 * share of the score that came from their history against their preferences, what they said they like, and what was
 * left out (hotels they rated below 3, hotels where their next stay is). The history share is the customer's side of
 * the recommender's own weights (n / (n + k)): 0 for a new customer, most of it for a regular.
 */
@Injectable()
export class RecommendationProfiles {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hotelStyles: HotelStyles,
  ) {}

  async of(
    customerId: string,
    items: RecommendedHotel[],
    /** The list was ranked from their answers alone, until the model rescores them. */
    fromAnswers = false,
  ): Promise<RecommendationProfile> {
    const [prefs, ratings, upcoming] = await Promise.all([
      this.prisma.customerPreference.findMany({
        where: { customerId },
        select: { preferenceKey: true, preferenceValue: true },
      }),
      this.prisma.review.groupBy({
        by: ['hotelId'],
        where: { customerId, isVisible: true },
        _avg: { overallRating: true },
      }),
      this.prisma.booking.findMany({
        where: {
          customerId,
          status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] },
        },
        distinct: ['hotelId'],
        select: { hotelId: true },
      }),
    ]);
    const pref = Object.fromEntries(
      prefs.map((p) => [p.preferenceKey, p.preferenceValue]),
    ) as Record<string, string | undefined>;
    const explained = items.flatMap((item) =>
      item.explanation ? [item.explanation] : [],
    );
    // The stays the customer really has. A list ranked from their answers alone (they just changed them, and the
    // model has not rescored them yet) says 0 stays, which would tell a regular "you have no trips yet".
    const stays = Math.max(explained[0]?.stays ?? 0, ratings.length);
    // The customer's side of the formula (weights.py): how far the model trusts their history, n / (n + k). Read per
    // hotel it is lower on a new hotel, which has no history of its own; that is shown on the hotel's "Vì sao?". An
    // interim list leans on the answers only, whatever the history.
    const history = fromAnswers ? 0 : stays / (stays + K_USER);
    // What is not history goes to their preferences; when they gave none, it moves from their group to the content
    // part (the hotels like those they liked) as stays come, n / (n + K_CONTENT), as weights.py splits it.
    const stated = explained.some((e) => e.weights.group === 0);
    const contentShare =
      stated || !explained.length ? 1 : stays / (stays + K_CONTENT);
    const round = (value: number) => Math.round(value * 1000) / 1000;
    const cities = split(pref.preferredCities).length
      ? split(pref.preferredCities)
      : split(pref.favouriteCity);
    const budget = Number(pref.budgetPerNight) || null;

    return {
      stays,
      weights: {
        history: round(history),
        content: round((1 - history) * contentShare),
        group: round((1 - history) * (1 - contentShare)),
      },
      preferences: {
        cities,
        travelStyles: split(pref.travelStyles).filter((s) => s in HOTEL_STYLES),
        travelParty: TRAVEL_PARTIES.find((p) => p === pref.travelParty) ?? null,
        roomAmenities: split(pref.roomAmenities),
        budgetPerNight: budget,
        pickedHotels: split(pref.likedHotels).length,
      },
      // Only a customer with no stay is ordered budget first; with stays it is a nudge, so there is nothing to explain.
      budgetConflict:
        stays > 0
          ? null
          : await this.budgetConflict(
              wantedStyles(split(pref.travelStyles), pref.travelParty),
              cities,
              budget,
            ),
      learned:
        stays >= REGULAR
          ? await this.learned(
              customerId,
              ratings.flatMap((r) =>
                (toNumber(r._avg.overallRating ?? null) ?? 0) >= LIKED
                  ? [r.hotelId]
                  : [],
              ),
            )
          : null,
      excluded: {
        disliked: ratings.filter(
          (r) => (toNumber(r._avg.overallRating ?? null) ?? 5) < 3,
        ).length,
        upcoming: upcoming.length,
      },
    };
  }

  /**
   * What a regular's own stays say they like, shown in place of what they chose (the list follows the history by then):
   * the styles of at least half the hotels they rated 4 or more (read by the same rule as the badges and the
   * recommender), the cities they went back to, who they usually travel with, and the middle half of what they paid a
   * night. Null when fewer than three stays were liked, or no style stands out.
   */
  private async learned(
    customerId: string,
    likedIds: string[],
  ): Promise<RecommendationProfile['learned']> {
    if (likedIds.length < LEARNED_MIN) return null;
    const [styles, hotels, stays] = await Promise.all([
      this.hotelStyles.of(likedIds),
      this.prisma.hotel.findMany({
        where: { hotelId: { in: likedIds } },
        select: { city: true },
      }),
      this.prisma.booking.findMany({
        where: { customerId, status: 'COMPLETED' },
        select: {
          numGuests: true,
          totalAmount: true,
          checkInDate: true,
          checkOutDate: true,
        },
      }),
    ]);
    const ranked = (values: string[], min: number) =>
      [
        ...values.reduce(
          (m, v) => m.set(v, (m.get(v) ?? 0) + 1),
          new Map<string, number>(),
        ),
      ]
        .filter(([, n]) => n >= min)
        .sort((a, b) => b[1] - a[1])
        .map(([v]) => v);
    const learnedStyles = ranked(
      likedIds.flatMap((id) => styles.get(id) ?? []),
      Math.ceil(likedIds.length / 2),
    );
    if (!learnedStyles.length) return null;

    const party = ranked(
      stays.map((b) =>
        (b.numGuests ?? 1) <= 1
          ? 'SOLO'
          : b.numGuests === 2
            ? 'COUPLE'
            : 'GROUP',
      ),
      1,
    )[0] as 'SOLO' | 'COUPLE' | 'GROUP' | undefined;
    const nightly = stays
      .map((b) => {
        const nights = Math.max(
          1,
          Math.round(
            (b.checkOutDate.getTime() - b.checkInDate.getTime()) / 86_400_000,
          ),
        );
        return (toNumber(b.totalAmount) ?? 0) / nights;
      })
      .filter((p) => p > 0)
      .sort((a, b) => a - b);
    const at = (q: number) =>
      Math.round(nightly[Math.floor(q * (nightly.length - 1))] / 100_000) *
      100_000;

    return {
      liked: likedIds.length,
      styles: learnedStyles,
      cities: ranked(
        hotels.map((h) => h.city),
        2,
      ).slice(0, 3),
      party: party ?? null,
      priceRange: nightly.length ? { from: at(0.25), to: at(0.75) } : null,
    };
  }

  /**
   * When no hotel of a chosen style in the cities picked is within the budget, the list leads with hotels within
   * budget of other styles (the recommender ranks budget before style), and the customer should be told why, with
   * the cheapest hotel of their style there. Null when the list can honour both.
   */
  private async budgetConflict(
    styles: string[],
    cities: string[],
    budget: number | null,
  ): Promise<RecommendationProfile['budgetConflict']> {
    if (!budget || !styles.length) return null;
    const picked = new Set(cities.map(fold));
    const ofStyle = (await this.hotelStyles.catalogue()).filter(
      (h) =>
        h.styles.some((s) => styles.includes(s)) &&
        (!picked.size || picked.has(fold(h.city))),
    );
    if (
      ofStyle.some((h) => h.from !== null && h.from <= budget * BUDGET_SLACK)
    ) {
      return null;
    }
    const prices = ofStyle.flatMap((h) => (h.from === null ? [] : [h.from]));
    return {
      styles,
      cities,
      budgetPerNight: budget,
      cheapest: prices.length ? Math.min(...prices) : null,
    };
  }
}
