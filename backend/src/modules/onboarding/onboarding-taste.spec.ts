import {
  countPhrases,
  fold,
  HOTEL_STYLES,
  hotelStyles,
  partyPrice,
  tasteFit,
  wantedStyles,
} from './onboarding-taste';

const noViews = new Map<string, string>();
const hotel = (
  text: string,
  amenityIds: string[] = [],
  amenityNames: string[] = [],
) => ({
  text,
  amenityIds: new Set(amenityIds),
  amenityNames: new Set(amenityNames),
});
/** The amenities that make a hotel of each style (`HOTEL_STYLES`). */
const WORK = [...HOTEL_STYLES.business.amenities];
const RESORT = [...HOTEL_STYLES.resort.amenities];
const FAMILY = [...HOTEL_STYLES.family.amenities];
const answers = (
  travelStyles: string[],
  roomAmenities: string[] = [],
  viewIds: string[] = [],
) => ({ travelStyles, roomAmenities, viewIds });

describe('onboarding taste fit', () => {
  it('folds Vietnamese marks so "văn hoá" and "Văn Hóa" are the same words', () => {
    expect(fold('Phố cổ, Văn Hóa & Đặc sản!')).toBe('pho co van hoa dac san');
    expect(
      countPhrases(fold('Gần phố cổ và văn hóa'), ['văn hoá', 'phố cổ']),
    ).toBe(2);
  });

  it('matches whole words only, so "Hồ Xuân Hương" is not a pool', () => {
    expect(countPhrases(fold('Hồ Xuân Hương Homestay'), ['hồ bơi'])).toBe(0);
  });

  it('fits a hotel to the styles of its amenities, not to the words of its description', () => {
    const business = hotel(
      'Hàn Executive Hotel. Khu nghỉ dưỡng ven biển, spa, villa, thư giãn.',
      [],
      WORK,
    );
    expect(tasteFit(business, answers(['business']), noViews)).toMatchObject({
      fits: true,
      matches: ['Công tác'],
    });
    expect(tasteFit(business, answers(['resort']), noViews).fits).toBe(false);
  });

  it('adds the amenities and views picked to the score and the labels', () => {
    const resort = hotel(
      'Sơn Trà Resort & Spa. Khu nghỉ dưỡng ven biển, hồ bơi, thư giãn.',
      ['view-1'],
      RESORT,
    );
    const fit = tasteFit(
      resort,
      answers(['resort'], ['pool'], ['view-1']),
      new Map([['view-1', 'Hướng biển']]),
    );
    const bare = tasteFit(resort, answers(['resort']), noViews);
    expect(fit.matches).toEqual(['Nghỉ dưỡng', 'Hồ bơi', 'Hướng biển']);
    expect(fit.score).toBeGreaterThan(bare.score);
  });

  it('with no style, an amenity or view decides; with nothing picked, everything fits', () => {
    const plain = hotel('Khách sạn có bữa sáng.');
    expect(tasteFit(plain, answers([], ['pool']), noViews).fits).toBe(false);
    expect(tasteFit(plain, answers([], ['breakfast']), noViews).fits).toBe(
      true,
    );
    expect(tasteFit(plain, answers([]), noViews)).toEqual({
      score: 0,
      fits: true,
      matches: [],
      styles: [],
    });
  });
});

describe('hotel styles (the badges on a card)', () => {
  it('needs every amenity of a style, whatever the description says', () => {
    expect(hotelStyles(WORK)).toEqual(['business']);
    expect(hotelStyles(WORK.slice(0, 2))).toEqual([]);
    expect(hotelStyles(['Hồ bơi'])).toEqual([]);
    expect(hotelStyles([...RESORT, ...FAMILY, 'Bữa sáng'])).toEqual([
      'resort',
      'family',
    ]);
    expect(hotelStyles([])).toEqual([]);
  });

  it('a family party wants family hotels; an older style answer still counts if it is a hotel style', () => {
    expect(wantedStyles([], 'family')).toEqual(['family']);
    expect(wantedStyles([], 'solo')).toEqual([]);
    expect(wantedStyles(['nature', 'resort'], 'couple')).toEqual(['resort']);
    expect(wantedStyles(['family'], 'family')).toEqual(['family']);
  });

  it('offers a family hotel at onboarding to a family party by its amenities', () => {
    const kids = hotel('Khách sạn Bãi Trước, 20 phòng.', [], FAMILY);
    const plain = hotel('Khách sạn gia đình, trẻ em, kids club.');
    const wanted = answers(wantedStyles([], 'family'));
    expect(tasteFit(kids, wanted, noViews).fits).toBe(true);
    expect(tasteFit(plain, wanted, noViews).fits).toBe(false);
  });
});

describe('the room that suits a party', () => {
  const offers = [
    { guests: 1, price: 120_000 },
    { guests: 2, price: 260_000 },
    { guests: 4, price: 450_000 },
  ];
  it('is the cheapest room type holding that party, or none', () => {
    expect(partyPrice(offers, 'solo')).toBe(120_000);
    expect(partyPrice(offers, 'couple')).toBe(260_000);
    expect(partyPrice(offers, 'family')).toBe(450_000);
    expect(partyPrice([{ guests: 2, price: 400_000 }], 'family')).toBeNull();
    // No top: one guest may take a room for four.
    expect(partyPrice([{ guests: 4, price: 450_000 }], 'solo')).toBe(450_000);
    expect(partyPrice(offers, null)).toBeNull();
  });
});
