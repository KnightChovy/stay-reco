import { placeKey } from "@stayreco/shared";

/**
 * How well a name matches the typed text, both without accents: 0 at the start of the name, 1 at the start of a word,
 * 2 inside a word, null when it does not contain it.
 */
export function matchRank(name: string, typed: string): number | null {
  const key = placeKey(typed);
  const text = placeKey(name);
  if (!key || !text.includes(key)) return null;
  if (text.startsWith(key)) return 0;
  return text.includes(` ${key}`) ? 1 : 2;
}

/**
 * A hotel's place in the destination box: its name matching at the start (0) or at the start of a word (1), then a
 * hotel in a city that does (2), then its name matching inside a word (3, "holiday" for "da"), then its city doing so
 * (4); null when neither matches (the search also matches the address, which the box does not offer).
 */
export function hotelRank(name: string, city: string, typed: string): number | null {
  const byName = matchRank(name, typed);
  const byCity = matchRank(city, typed);
  if (byName !== null && byName < 2) return byName;
  if (byCity !== null && byCity < 2) return 2;
  if (byName !== null) return 3;
  return byCity === null ? null : 4;
}
