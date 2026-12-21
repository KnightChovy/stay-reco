/** Bỏ dấu, chữ hoa và khoảng trắng thừa để "da nang" vẫn khớp "Đà Nẵng". */
export const fold = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, ' ').trim();

/** Mức khớp của một tên với chữ gõ (đều bỏ dấu): 0 khớp đầu tên, 1 khớp đầu một từ, 2 khớp giữa từ, null không khớp. */
export function matchRank(name: string, typed: string): number | null {
  const key = fold(typed);
  const text = fold(name);
  if (!key || !text.includes(key)) return null;
  if (text.startsWith(key)) return 0;
  return text.includes(` ${key}`) ? 1 : 2;
}

/**
 * Thứ tự khách sạn trong gợi ý điểm đến (như web): tên khớp đầu (0) hoặc đầu một từ (1), rồi khách sạn ở thành phố khớp
 * (2), rồi tên khớp giữa từ (3, "holiday" với "da"), rồi thành phố khớp giữa từ (4); null khi không khớp.
 */
export function hotelRank(name: string, city: string, typed: string): number | null {
  const byName = matchRank(name, typed);
  const byCity = matchRank(city, typed);
  if (byName !== null && byName < 2) return byName;
  if (byCity !== null && byCity < 2) return 2;
  if (byName !== null) return 3;
  return byCity === null ? null : 4;
}
