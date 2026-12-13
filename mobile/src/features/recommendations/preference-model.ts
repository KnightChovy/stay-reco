import { useQueries, useQuery } from '@tanstack/react-query';
import { TRAVEL_PARTIES, type OnboardingHotelsQuery, type OnboardingHotelSuggestion, type TravelParty } from '@stayreco/shared';
import { getOnboardingHotels, type PreferenceMap } from '@/services/recommendations.service';
import { getAmenities } from '@/services/stays.service';
import { PREF_KEYS, splitList } from './preference-options';

/**
 * Sở thích du lịch thành một bộ câu trả lời, dùng chung cho /account/preferences và onboarding, giống
 * frontend/src/features/account/preferences/preference-model.ts. Ba câu bắt buộc, có đủ cả ba hoặc không có gì:
 * điểm đến, đi với ai (`travelParty`, thay cho phong cách như web) và khoảng giá. Tiện nghi, tầm nhìn và khách sạn yêu thích là tuỳ chọn.
 */
export const MAX_CITIES = 5;

export type PreferenceForm = {
  cities: string[];
  /** Một trong `TRAVEL_PARTIES`, '' khi chưa chọn. */
  party: string;
  /** Số đồng dạng chuỗi, '' khi chưa chọn. Có `budgetMax` là đã trả lời khoảng giá. */
  budgetMin: string;
  budgetMax: string;
  amenities: string[];
  views: string[];
  hotels: string[];
};

export type RequiredAnswer = 'cities' | 'party' | 'budget';

export const ANSWER_LABELS: Record<RequiredAnswer, string> = { cities: 'Điểm đến', party: 'Đi với ai', budget: 'Khoảng giá' };

export const EMPTY_FORM: PreferenceForm = { cities: [], party: '', budgetMin: '', budgetMax: '', amenities: [], views: [], hotels: [] };

const amount = (value: string | undefined) => (value && Number(value) > 0 ? String(Math.round(Number(value))) : '');

export function toForm(p: PreferenceMap): PreferenceForm {
  const cities = splitList(p[PREF_KEYS.cities]);
  return {
    cities: cities.length ? cities : splitList(p[PREF_KEYS.city]),
    party: (TRAVEL_PARTIES as readonly string[]).includes(p[PREF_KEYS.party] ?? '') ? p[PREF_KEYS.party]! : '',
    budgetMin: amount(p[PREF_KEYS.budgetMin]),
    budgetMax: amount(p[PREF_KEYS.budget]),
    amenities: splitList(p[PREF_KEYS.amenities]),
    views: splitList(p[PREF_KEYS.views]),
    hotels: splitList(p[PREF_KEYS.hotels]),
  };
}

/** Mọi key màn này sở hữu; giá trị rỗng gửi `null` để xoá key. Thành phố đầu cũng là `favouriteCity` (recommender đọc `preferredCities` trước). */
export function toPayload(f: PreferenceForm): Record<string, string | null> {
  const list = (items: string[]) => (items.length ? items.join(',') : null);
  return {
    [PREF_KEYS.cities]: list(f.cities),
    [PREF_KEYS.city]: f.cities[0] ?? null,
    [PREF_KEYS.party]: f.party || null,
    [PREF_KEYS.legacyStyles]: null,
    [PREF_KEYS.budget]: f.budgetMax || null,
    [PREF_KEYS.budgetMin]: f.budgetMax && f.budgetMin ? f.budgetMin : null,
    [PREF_KEYS.amenities]: list(f.amenities),
    [PREF_KEYS.views]: list(f.views),
    [PREF_KEYS.hotels]: list(f.hotels),
  };
}

/** "Xoá hết sở thích": mọi key của màn này. */
export const clearPayload = (): Record<string, null> => Object.fromEntries(Object.values(PREF_KEYS).map((key) => [key, null]));

/** Câu bắt buộc còn thiếu, theo thứ tự màn hình hỏi. */
export const missingAnswers = (f: PreferenceForm): RequiredAnswer[] =>
  [!f.cities.length && ('cities' as const), !f.party && ('party' as const), !f.budgetMax && ('budget' as const)].filter(
    (x): x is RequiredAnswer => Boolean(x),
  );

export const isEmptyForm = (f: PreferenceForm) => Object.values(f).every((v) => (Array.isArray(v) ? v.length === 0 : v === ''));

/** Danh sách so như tập hợp (đổi thứ tự không tính là thay đổi); thành phố giữ thứ tự vì thành phố đầu được ưu tiên. */
export function sameForm(a: PreferenceForm, b: PreferenceForm) {
  const sameSet = (x: string[], y: string[]) => x.length === y.length && x.every((i) => y.includes(i));
  return (
    a.cities.join(',') === b.cities.join(',') &&
    a.party === b.party &&
    sameSet(a.amenities, b.amenities) &&
    sameSet(a.views, b.views) &&
    sameSet(a.hotels, b.hotels) &&
    a.budgetMin === b.budgetMin &&
    a.budgetMax === b.budgetMax
  );
}

export const onboardingHotelsKey = (q: OnboardingHotelsQuery) => ['onboarding', 'hotels', q] as const;

export const useOnboardingHotels = (q: OnboardingHotelsQuery, enabled = true) =>
  useQuery({ queryKey: onboardingHotelsKey(q), queryFn: () => getOnboardingHotels(q), enabled, staleTime: 5 * 60_000 });

/** Giá lệch khoảng chọn trong mức này vẫn tính là vừa (BUDGET_SLACK của recommender). */
export const BUDGET_SLACK = 1.2;
const LIST_SIZE = 12;

export type BudgetMatches =
  | { state: 'incomplete' }
  | { state: 'loading' }
  | { state: 'error' }
  | {
      state: 'ready';
      count: number;
      /** Danh sách tối đa 12 khách sạn, đầy nghĩa là "12 trở lên". */
      capped: boolean;
      /** Không có khách sạn đúng phong cách ở đó: chỉ "Đổi phong cách" giúp được. */
      noStyleHere: boolean;
      widenMaxTo: number | null;
      widenMinTo: number | null;
    };

/** Có bao nhiêu khách sạn hợp cả điểm đến, phong cách và khoảng giá, và nới khoảng giá tới đâu khi không có (như web). */
export function useBudgetMatches(form: PreferenceForm, enabled = true): BudgetMatches {
  const complete = form.cities.length > 0 && form.party !== '' && form.budgetMax !== '';
  const q = useOnboardingHotels(
    { cities: form.cities, travelParty: form.party as TravelParty, budgetPerNight: Number(form.budgetMax) || undefined },
    enabled && complete,
  );
  if (!complete) return { state: 'incomplete' };
  if (q.isPending) return { state: 'loading' };
  if (q.isError) return { state: 'error' };
  const min = Number(form.budgetMin) || 0;
  const price = (h: OnboardingHotelSuggestion) => h.pricePerNightFrom;
  const under = (h: OnboardingHotelSuggestion) => min > 0 && price(h) !== null && price(h)! * BUDGET_SLACK < min;
  const inRange = q.data.filter((h) => !h.overBudget && !under(h));
  const dearer = q.data.flatMap((h) => (h.overBudget && price(h) !== null ? [price(h)!] : []));
  const cheaper = q.data.flatMap((h) => (under(h) ? [price(h)!] : []));
  return {
    state: 'ready',
    count: inRange.length,
    capped: q.data.length >= LIST_SIZE && inRange.length === q.data.length,
    noStyleHere: q.data.length === 0,
    widenMaxTo: dearer.length ? Math.min(...dearer) : null,
    widenMinTo: cheaper.length ? Math.max(...cheaper) : null,
  };
}

/** Thành phố đã chọn không có khách sạn nào của phong cách đã chọn: mỗi thành phố một lượt gọi (tối đa 5), chỉ khi đã có phong cách. */
export function useCitiesWithoutStyle(form: Pick<PreferenceForm, 'cities' | 'party'>, enabled = true): string[] {
  const cities = form.cities.slice(0, MAX_CITIES);
  const on = enabled && partyStyles(form.party).length > 0;
  const results = useQueries({
    queries: cities.map((city) => {
      const q = { cities: [city], travelParty: form.party as TravelParty };
      return { queryKey: onboardingHotelsKey(q), queryFn: () => getOnboardingHotels(q), enabled: on, staleTime: 5 * 60_000 };
    }),
  });
  if (!on) return [];
  return cities.filter((_, i) => results[i]?.data?.length === 0);
}

/** Phong cách khách sạn mà kiểu đi đòi: đi gia đình thì cần khách sạn gia đình (backend `TRAVEL_PARTY_STYLES`). */
export const partyStyles = (party: string): string[] => (party === 'family' ? ['family'] : []);

const VIEW_CATEGORY = 'tầm nhìn';

/** Tầm nhìn chọn được: tiện nghi nhóm "Tầm nhìn" của `GET /amenities`. */
export function useViewOptions() {
  const q = useQuery({ queryKey: ['stays', 'amenities'], queryFn: getAmenities, staleTime: 60 * 60_000 });
  return {
    isLoading: q.isLoading,
    items: (q.data ?? []).filter((a) => a.category.trim().toLocaleLowerCase('vi') === VIEW_CATEGORY).map((a) => ({ id: a.id, label: a.name })),
  };
}
