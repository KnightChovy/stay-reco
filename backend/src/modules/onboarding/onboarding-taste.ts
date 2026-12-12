/**
 * How well a hotel fits the answers given on the first steps of onboarding, so the hotel step offers only hotels that
 * agree with them (docs/api/onboarding.md, "Hotels that fit the answers"), and which styles a hotel is.
 *
 * There is no "style" column on a hotel, and its description is the owner's own words, so a style is never read from
 * the text: a hotel is of a style when it lists every amenity of that style (hotel or room amenities), a fact a guest
 * can check on the hotel's page. Large booking sites label hotels the same way, by property type and amenities. A
 * style no amenity can vouch for ("nature", "food & culture", "café & photos") is not a label.
 *
 * KEEP IN STEP with recommender/styles.py (`STYLE_AMENITIES`), which labels hotels by the same rule for the
 * recommendations: change both files together.
 */

/**
 * The hotel styles (shared `TRAVEL_STYLES`), each with the catalogue amenity names a hotel must list, all of them, to
 * be of it.
 */
export const HOTEL_STYLES: Record<
  string,
  { label: string; amenities: readonly string[] }
> = {
  resort: {
    label: 'Hồ bơi & spa',
    amenities: ['Hồ bơi', 'Spa & massage'],
  },
  business: {
    label: 'Chỗ làm việc',
    amenities: ['Wi-Fi miễn phí', 'Bàn làm việc', 'Lễ tân 24/7'],
  },
  family: {
    label: 'Khu vui chơi trẻ em',
    amenities: ['Khu vui chơi trẻ em'],
  },
};

/**
 * Who the guest usually travels with (`travelParty`), asked at onboarding instead of a purpose: a trip's purpose
 * changes from one stay to the next, the people a guest travels with much less.
 */
export const TRAVEL_PARTY_STYLES: Readonly<Record<string, readonly string[]>> =
  {
    solo: [],
    couple: [],
    family: ['family'],
    group: [],
  };

/**
 * The room each party needs: how many guests a room type must hold, [fewest, most] (null for no top). No top for any
 * party: one guest may take a room for four, as on any booking site, and the price quoted is the cheapest room that
 * holds them; a family is still not offered a tower of doubles. KEEP IN STEP with recommender/styles.py `PARTY_ROOMS`.
 */
export const PARTY_ROOMS: Readonly<
  Record<string, readonly [number, number | null]>
> = {
  solo: [1, null],
  couple: [2, null],
  family: [3, null],
  group: [3, null],
};

/** How a reason names the room that suits each party. */
export const PARTY_ROOM_WORDS: Readonly<Record<string, string>> = {
  solo: 'phòng cho 1 người',
  couple: 'phòng cho 2 người',
  family: 'phòng cho gia đình',
  group: 'phòng cho nhóm',
};

/**
 * The cheapest base price per night of a room type that suits the party, from (guests it holds, price) offers; null
 * when no room suits it, or the party is not one of `PARTY_ROOMS`.
 */
export function partyPrice(
  offers: readonly { guests: number; price: number }[],
  party?: string | null,
): number | null {
  const room = PARTY_ROOMS[party ?? ''];
  if (!room) return null;
  const [low, high] = room;
  const fits = offers
    .filter((o) => o.guests >= low && (high === null || o.guests <= high))
    .map((o) => o.price);
  return fits.length ? Math.min(...fits) : null;
}

/** The hotel styles a guest's answers ask for: a family party wants family hotels; older answers' styles still count. */
export function wantedStyles(
  travelStyles: readonly string[],
  travelParty?: string | null,
): string[] {
  const wanted = new Set(travelStyles.filter((s) => s in HOTEL_STYLES));
  for (const s of TRAVEL_PARTY_STYLES[travelParty ?? ''] ?? []) wanted.add(s);
  return [...wanted];
}

/** The room amenities of the preferences screen (frontend `AMENITIES`), with the phrases that say a hotel has one. */
export const AMENITY_PHRASES: Record<
  string,
  { label: string; phrases: string[] }
> = {
  pool: { label: 'Hồ bơi', phrases: ['hồ bơi', 'bể bơi'] },
  view: {
    label: 'View sông / view biển',
    phrases: [
      'view biển',
      'view sông',
      'hướng biển',
      'nhìn ra biển',
      'ban công',
    ],
  },
  breakfast: { label: 'Bữa sáng', phrases: ['bữa sáng'] },
  spa: { label: 'Spa & massage', phrases: ['spa', 'massage'] },
  quiet: { label: 'Phòng yên tĩnh', phrases: ['yên tĩnh'] },
  tub: { label: 'Bồn tắm', phrases: ['bồn tắm'] },
  shuttle: { label: 'Đưa đón sân bay', phrases: ['đưa đón sân bay'] },
  parking: {
    label: 'Chỗ đậu xe',
    phrases: ['chỗ đậu xe', 'bãi đỗ xe', 'đậu xe'],
  },
};

/** What a style the hotel is of is worth against one matched amenity or view (EXTRA_WEIGHT). */
const STYLE_WEIGHT = 2;
/** What one matched amenity or view is worth. */
const EXTRA_WEIGHT = 0.75;

/** Lower case, no Vietnamese marks, đ as d, one space between words: the form every phrase is matched in. */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, ' ')
    .trim();
}

/** How many of the phrases occur in the folded text, each as whole words. */
export function countPhrases(folded: string, phrases: string[]): number {
  const padded = ` ${folded} `;
  return phrases.filter((p) => padded.includes(` ${fold(p)} `)).length;
}

/** The styles a hotel is, in the order of `HOTEL_STYLES`: those whose every amenity it lists. */
export function hotelStyles(amenityNames: Iterable<string>): string[] {
  const names = new Set(amenityNames);
  return Object.entries(HOTEL_STYLES)
    .filter(([, s]) => s.amenities.every((name) => names.has(name)))
    .map(([id]) => id);
}

export interface TasteAnswers {
  /** The hotel styles the answers ask for (`wantedStyles`). */
  travelStyles: string[];
  roomAmenities: string[];
  viewIds: string[];
}

export interface HotelText {
  /** Name, description and amenity names, as one text. */
  text: string;
  /** The ids of its amenities, hotel and room types together (a view is one of them). */
  amenityIds: Set<string>;
  /** The names of the same amenities, which decide its styles (`hotelStyles`). */
  amenityNames: Set<string>;
}

export interface TasteFit {
  /** Higher is a better fit; 0 when nothing of the answers is in the hotel. */
  score: number;
  /** Whether it fits the answers enough to be offered: a wanted style when there is one, else an amenity or view. */
  fits: boolean;
  /** Style and amenity labels, then view names, for the card. */
  matches: string[];
  /** The wanted style ids the hotel is of. */
  styles: string[];
}

/** How well one hotel fits the answers. `viewNames` names the views by id. */
export function tasteFit(
  hotel: HotelText,
  answers: TasteAnswers,
  viewNames: Map<string, string>,
): TasteFit {
  const folded = fold(hotel.text);
  const matches: string[] = [];
  const own = new Set(hotelStyles(hotel.amenityNames));
  const styles = answers.travelStyles.filter(
    (id) => id in HOTEL_STYLES && own.has(id),
  );
  // Named by the amenities that make the style, never by its name: "Hồ bơi", not "Nghỉ dưỡng".
  for (const id of styles) matches.push(...HOTEL_STYLES[id].amenities);
  let score = styles.length * STYLE_WEIGHT;

  let extras = 0;
  for (const id of answers.roomAmenities) {
    const amenity = AMENITY_PHRASES[id];
    if (amenity && countPhrases(folded, amenity.phrases) > 0) {
      extras++;
      matches.push(amenity.label);
    }
  }
  for (const id of answers.viewIds) {
    if (hotel.amenityIds.has(id)) {
      extras++;
      matches.push(viewNames.get(id) ?? 'Tầm nhìn');
    }
  }
  score += extras * EXTRA_WEIGHT;

  // A wanted style is the strongest answer: a hotel of none of them is left out even if it has a pool.
  const fits = answers.travelStyles.length
    ? styles.length > 0
    : answers.roomAmenities.length || answers.viewIds.length
      ? extras > 0
      : true;
  return { score, fits, matches: [...new Set(matches)], styles };
}
