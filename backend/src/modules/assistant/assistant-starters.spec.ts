import {
  assistantStarters,
  DEFAULT_ASSISTANT_STARTERS,
  type Recommendations,
} from '@stayreco/shared';

const hotel = (name: string, city: string) =>
  ({ name, city }) as Recommendations['items'][number];

const recs = (over: { items?: Recommendations['items']; profile?: unknown }) =>
  ({
    items: over.items ?? [],
    profile: over.profile ?? null,
  }) as Recommendations;

describe('assistantStarters', () => {
  it('falls back to the defaults when nothing is known', () => {
    expect(assistantStarters(undefined)).toEqual(DEFAULT_ASSISTANT_STARTERS);
    expect(assistantStarters(recs({}))).toEqual(DEFAULT_ASSISTANT_STARTERS);
  });

  it('starts from the top hotels, the city, who they travel with and the budget', () => {
    const starters = assistantStarters(
      recs({
        items: [
          hotel('Sơn Trà Bay', 'Đà Nẵng'),
          hotel('Hàn River Loft', 'Đà Nẵng'),
        ],
        profile: {
          preferences: { cities: ['Đà Lạt'], budgetPerNight: 1_500_000 },
          learned: { cities: ['Hội An'], party: 'GROUP', priceRange: null },
        },
      }),
    );
    expect(starters).toEqual([
      'Còn phòng ở Sơn Trà Bay cuối tuần này không?',
      'Tìm khách sạn ở Hội An cho nhóm cuối tuần này',
      'Khách sạn ở Hội An dưới 1,5 triệu/đêm',
      'So sánh Sơn Trà Bay và Hàn River Loft giúp tôi',
    ]);
  });

  it('tops up with the defaults it is given (the translated ones on the website)', () => {
    expect(assistantStarters(null, { defaults: ['a', 'b'], count: 3 })).toEqual(
      ['a', 'b'],
    );
  });

  it('tops up with defaults to the count, without repeats', () => {
    const starters = assistantStarters(recs({ items: [hotel('A', 'Huế')] }));
    expect(starters).toHaveLength(4);
    expect(new Set(starters).size).toBe(4);
    expect(starters[0]).toBe('Còn phòng ở A cuối tuần này không?');
    expect(starters[1]).toBe('Tìm khách sạn ở Huế cho 2 người cuối tuần này');
  });
});
