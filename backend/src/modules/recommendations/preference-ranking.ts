import { Injectable } from '@nestjs/common';
import type { RecommendationExplanation, TravelParty } from '@stayreco/shared';
import { toNumber } from '../../common/http/decimal';
import { PrismaService } from '../../prisma/prisma.service';
import {
  fold,
  HOTEL_STYLES,
  PARTY_ROOM_WORDS,
  PARTY_ROOMS,
  partyPrice,
  tasteFit,
  wantedStyles,
} from '../onboarding/onboarding-taste';
import { basePriceWhere } from '../rooms/room.mapper';
import { bookableHotel, sellableRoomType } from '../stays/bookable';

/**
 * A hotel whose cheapest night is more than this over the top of the price range, or under its bottom by as much,
 * comes after the others (the recommender's).
 */
const BUDGET_SLACK = 1.2;

/** Whole dong as the screens write it: 120.000 đ. */
const formatDong = (amount: number) =>
  `${Math.round(amount).toLocaleString('vi-VN')} đ`;

/** The preference keys this ranking reads (written by onboarding and /account/preferences). */
const KEYS = [
  'travelStyles',
  'travelParty',
  'roomAmenities',
  'preferredViews',
  'preferredCities',
  'favouriteCity',
  'budgetPerNight',
  'budgetMin',
  'likedHotels',
] as const;

export interface PreferenceRank {
  hotelId: string;
  rank: number;
  /** On the model's 1-5 scale, so the field means the same whichever list it comes from. */
  score: number;
  reason: string;
  /** As the model writes it: everything from the preferences (content), no history yet. */
  explanation: RecommendationExplanation;
}

/**
 * Opens the reason of a hotel outside the cities a new customer picked, here and in `recommender/` (same words). It
 * explains the recommendations list only: a search names its own destination, so the search drops it.
 */
export const AWAY_SENTENCE = 'Ngoài điểm đến bạn chọn.';

const split = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

/**
 * Recommendations for a customer the newest training run does not know yet (they signed up, or gave their
 * preferences, after it ran), computed on the spot from those preferences, so the list fits them from their first
 * minute instead of the next night.
 *
 * For such a customer the model itself has nothing but the preferences: with no stays the paper's weights give
 * collaborative filtering nothing and content everything. So this uses what the model uses, in the order it uses it
 * (recommender/reco_pipeline.py `recommend`): hotels of a chosen travel style first, then in the cities picked, then
 * within the price range (outside it, the nearest to it first), then by how much of the preferences the hotel's own
 * text matches, then the hotels ticked at onboarding, then its guests' rating. Style and city come before the price
 * so that a range no hotel of the chosen style meets does not fill the list with hotels of styles never chosen. A hotel's
 * styles are read by the same phrases and rule as the onboarding hotel step and recommender/styles.py. Measured
 * against the model's lists for guests with no stays: 80% of the top 10 in common, 2 of the top 3 for 94% of them.
 * The next run replaces it with the model's own list.
 */
@Injectable()
export class PreferenceRanking {
  constructor(private readonly prisma: PrismaService) {}

  /** The customer's ranking, or null when they have given no preference to rank by. */
  async rank(
    customerId: string,
    hotelIds?: string[],
  ): Promise<PreferenceRank[] | null> {
    const rows = await this.prisma.customerPreference.findMany({
      where: { customerId, preferenceKey: { in: [...KEYS] } },
      select: { preferenceKey: true, preferenceValue: true },
    });
    const prefs = Object.fromEntries(
      rows.map((r) => [r.preferenceKey, r.preferenceValue]),
    ) as Partial<Record<(typeof KEYS)[number], string>>;
    const travelStyles = wantedStyles(
      split(prefs.travelStyles),
      prefs.travelParty,
    );
    const roomAmenities = split(prefs.roomAmenities);
    const viewIds = split(prefs.preferredViews);
    const cities = new Set(
      (split(prefs.preferredCities).length
        ? split(prefs.preferredCities)
        : split(prefs.favouriteCity)
      ).map(fold),
    );
    const budget = Number(prefs.budgetPerNight) || null;
    const party =
      prefs.travelParty && prefs.travelParty in PARTY_ROOMS
        ? (prefs.travelParty as TravelParty)
        : null;
    const budgetMin = Number(prefs.budgetMin) || null;
    // Hotels ticked at onboarding: a customer who picked only hotels (before the three required answers) is ranked too.
    const picked = new Set(split(prefs.likedHotels));
    if (
      !picked.size &&
      !travelStyles.length &&
      !roomAmenities.length &&
      !viewIds.length &&
      !cities.size &&
      !budget
    ) {
      return null;
    }

    const [hotels, ratings, views] = await Promise.all([
      this.prisma.hotel.findMany({
        where: {
          ...bookableHotel,
          ...(hotelIds && { hotelId: { in: hotelIds } }),
          // As the model does: not a hotel where the customer's next stay already is.
          bookings: {
            none: {
              customerId,
              status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] },
            },
          },
        },
        select: {
          hotelId: true,
          name: true,
          city: true,
          description: true,
          hotelAmenities: {
            select: { amenity: { select: { amenityId: true, name: true } } },
          },
          roomTypes: {
            where: sellableRoomType,
            select: {
              name: true,
              maxOccupancy: true,
              roomTypeAmenities: {
                select: {
                  amenity: { select: { amenityId: true, name: true } },
                },
              },
              prices: {
                where: basePriceWhere,
                select: { pricePerNight: true },
              },
            },
          },
        },
      }),
      this.prisma.review.groupBy({
        by: ['hotelId'],
        where: { isVisible: true, hotel: bookableHotel },
        _avg: { overallRating: true },
        _count: true,
      }),
      this.prisma.amenity.findMany({
        where: { amenityId: { in: viewIds } },
        select: { amenityId: true, name: true },
      }),
    ]);
    const ratingOf = new Map(ratings.map((r) => [r.hotelId, r]));
    const viewNames = new Map(views.map((v) => [v.amenityId, v.name]));
    // A style as the reason says it: the amenities that make it, which the guest can check on the hotel's page, never
    // the style's name (recommender reco_pipeline.py `STYLE_PHRASES`).
    const stylePhrase = (id: string) =>
      HOTEL_STYLES[id].amenities
        .map((a) => a.toLocaleLowerCase('vi').replace('wi-fi', 'Wi-Fi'))
        .join(', ');

    const scored = hotels.map((h) => {
      const amenities = [
        ...h.hotelAmenities.map((a) => a.amenity),
        ...h.roomTypes.flatMap((rt) =>
          rt.roomTypeAmenities.map((a) => a.amenity),
        ),
      ];
      const fit = tasteFit(
        {
          text: [
            h.name,
            h.description,
            ...amenities.map((a) => a.name),
            ...h.roomTypes.map((rt) => rt.name),
          ]
            .filter(Boolean)
            .join(' '),
          amenityIds: new Set(amenities.map((a) => a.amenityId)),
          amenityNames: new Set(amenities.map((a) => a.name)),
        },
        { travelStyles, roomAmenities, viewIds },
        viewNames,
      );
      const offers = h.roomTypes.flatMap((rt) => {
        const base = rt.prices
          .map((p) => toNumber(p.pricePerNight))
          .filter((p): p is number => p !== null);
        return base.length
          ? [{ guests: rt.maxOccupancy, price: Math.min(...base) }]
          : [];
      });
      // Who they travel with: the price compared with their range is that of the room that suits them.
      const roomPrice = partyPrice(offers, party);
      const noRoom = party !== null && roomPrice === null;
      const from =
        roomPrice ??
        (offers.length ? Math.min(...offers.map((o) => o.price)) : null);
      const r = ratingOf.get(h.hotelId);
      const rating = toNumber(r?._avg.overallRating ?? null) ?? 0;
      const over =
        budget !== null && from !== null && from > budget * BUDGET_SLACK;
      const under =
        budgetMin !== null && from !== null && from * BUDGET_SLACK < budgetMin;
      return {
        hotel: h,
        fit,
        rating,
        reviews: r?._count ?? 0,
        over,
        under,
        // How far outside the range, in dong: the nearest come first among those outside it.
        gap: over ? from - budget : under ? budgetMin - from : 0,
        roomPrice,
        noRoom,
        // Inside the range as given, without the slack: what the reason may call "trong ngân sách".
        within:
          budget !== null &&
          from !== null &&
          from <= budget &&
          (budgetMin === null || from >= budgetMin),
        offStyle: travelStyles.length > 0 && fit.styles.length === 0,
        away: cities.size > 0 && !cities.has(fold(h.city)),
      };
    });

    scored.sort(
      (a, b) =>
        // A room for their party before anything else, as the recommender orders it.
        Number(a.noRoom) - Number(b.noRoom) ||
        Number(a.offStyle) - Number(b.offStyle) ||
        Number(a.away) - Number(b.away) ||
        Number(a.over || a.under) - Number(b.over || b.under) ||
        a.gap - b.gap ||
        // Within the range before up to 20% over it, as the recommender orders it: only those are "trong ngân sách".
        Number(budget !== null && !a.within) -
          Number(budget !== null && !b.within) ||
        b.fit.score - a.fit.score ||
        Number(picked.has(b.hotel.hotelId)) -
          Number(picked.has(a.hotel.hotelId)) ||
        b.rating - a.rating ||
        b.reviews - a.reviews ||
        a.hotel.name.localeCompare(b.hotel.name, 'vi'),
    );

    return scored.map((s, i) => {
      const parts = [
        s.fit.styles.length && `có ${s.fit.styles.map(stylePhrase).join(', ')}`,
        !s.away && cities.size && `ở ${s.hotel.city}`,
        party &&
          s.roomPrice !== null &&
          `có ${PARTY_ROOM_WORDS[party]} từ ${formatDong(s.roomPrice)}`,
        s.within && 'trong ngân sách',
      ].filter(Boolean);
      // A fit ("Hợp sở thích") only when it meets something they chose, within the range: a room for their party
      // alone is not one, nearly every hotel has it. Otherwise the facts, and when nothing is known, its rating.
      const chosen =
        s.fit.styles.length > 0 || (!s.away && cities.size > 0) || s.within;
      const facts = parts.join(' · ');
      const reason = [
        picked.has(s.hotel.hotelId) && 'Bạn đã chọn nơi này.',
        s.away && AWAY_SENTENCE,
        s.over && 'Trên ngân sách bạn đặt.',
        s.under && 'Dưới khoảng giá bạn chọn.',
        chosen && !s.over && !s.under
          ? `Hợp sở thích bạn vừa chọn: ${facts}.`
          : facts
            ? `${facts[0].toUpperCase()}${facts.slice(1)}.`
            : s.reviews > 0
              ? `Khách chấm ${s.rating.toFixed(1)}★ (${s.reviews} đánh giá).`
              : 'Khách sạn mới trên StayReco.',
      ]
        .filter(Boolean)
        .join(' ');
      // Mapped onto the model's predicted-rating scale: a strong fit reads as a 4-5, no fit as about 3.
      const score =
        Math.round(Math.min(5, 3 + s.fit.score * 0.2) * 1000) / 1000;
      return {
        hotelId: s.hotel.hotelId,
        rank: i + 1,
        score,
        reason,
        explanation: {
          weights: { history: 0, content: 1, group: 0 },
          scores: { history: null, content: score, group: null },
          stays: 0,
          hotelRatings: s.reviews,
          own: null,
          similar: null,
          picked: picked.has(s.hotel.hotelId)
            ? { hotelId: s.hotel.hotelId, name: s.hotel.name }
            : null,
          styles: s.fit.styles,
          inCity: cities.size ? !s.away : null,
          overBudget: s.over,
          partyRoom:
            party && s.roomPrice !== null ? { party, from: s.roomPrice } : null,
        },
      };
    });
  }
}
