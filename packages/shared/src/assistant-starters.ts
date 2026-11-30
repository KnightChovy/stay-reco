import type { Recommendations } from './responses/assistant';

/** Used when nothing about the customer is known yet (no recommendations, or none loaded). */
export const DEFAULT_ASSISTANT_STARTERS = [
  'Tìm khách sạn ở Đà Nẵng cho 2 người cuối tuần này',
  'Gợi ý chỗ nghỉ hợp với sở thích của tôi',
  'Khách sạn gần biển, có hồ bơi, dưới 2 triệu/đêm',
  'Đặt giúp tôi 1 phòng ở Hà Nội từ thứ Sáu đến Chủ nhật',
];

const PARTY = { SOLO: '1 người', COUPLE: '2 người', GROUP: 'nhóm' } as const;

const millions = (vnd: number) => `${Number((vnd / 1_000_000).toFixed(1)).toLocaleString('vi-VN')} triệu`;

/**
 * The ways to start an empty chat with the assistant, built from what the recommender knows about the customer: the
 * hotel it ranks first, the cities they chose or keep going to, who they travel with and their budget. Topped up with
 * `defaults` (the website passes them translated), so there are always `count` of them. The personal lines are
 * Vietnamese. Shared by the website and the app.
 */
export function assistantStarters(
  recs: Recommendations | null | undefined,
  { defaults = DEFAULT_ASSISTANT_STARTERS, count = 4 }: { defaults?: readonly string[]; count?: number } = {},
): string[] {
  const out: string[] = [];
  const add = (text: string | null) => {
    if (text && !out.includes(text)) out.push(text);
  };
  const profile = recs?.profile ?? null;
  const city = profile?.learned?.cities[0] ?? profile?.preferences.cities[0] ?? recs?.items[0]?.city ?? null;
  const party = profile?.learned?.party ? PARTY[profile.learned.party] : '2 người';
  const budget = profile?.preferences.budgetPerNight ?? profile?.learned?.priceRange?.to ?? null;
  const [first, second] = recs?.items ?? [];

  if (first) add(`Còn phòng ở ${first.name} cuối tuần này không?`);
  if (city) add(`Tìm khách sạn ở ${city} cho ${party} cuối tuần này`);
  if (city && budget) add(`Khách sạn ở ${city} dưới ${millions(budget)}/đêm`);
  if (first && second) add(`So sánh ${first.name} và ${second.name} giúp tôi`);
  if (recs?.items.length) add('Gợi ý chỗ nghỉ hợp với sở thích của tôi');
  for (const text of defaults) add(text);
  return out.slice(0, count);
}
