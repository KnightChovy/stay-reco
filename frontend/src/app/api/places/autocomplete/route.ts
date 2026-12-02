import type { NextRequest } from "next/server";
import type { PlaceSuggestion, PlacesErrorCode } from "@/types/places.type";

/**
 * Place suggestions for the destination picker of `/account/preferences`, from VietMap Autocomplete v4
 * (https://maps.vietmap.vn/docs/map-api/autocomplete-version/autocomplete-v4/). It runs on the server so the key stays
 * out of the browser: `VIETMAP_API_KEY`, or the key of `NEXT_PUBLIC_MAP_TILE_URL` when that one has Autocomplete
 * enabled too. Every call is a paid VietMap transaction, so answers are kept in memory for a day.
 */

const ENDPOINT = "https://maps.vietmap.vn/api/autocomplete/v4";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;
const MAX_RESULTS = 8;

type VietmapBoundary = { type: number; name: string };
type VietmapItem = {
  ref_id?: string;
  name?: string;
  address?: string;
  display?: string;
  boundaries?: VietmapBoundary[];
};

const cache = new Map<string, { at: number; data: PlaceSuggestion[] }>();

function apiKey() {
  if (process.env.VIETMAP_API_KEY) return process.env.VIETMAP_API_KEY;
  const tileUrl = process.env.NEXT_PUBLIC_MAP_TILE_URL;
  if (!tileUrl) return null;
  try {
    return new URL(tileUrl.replace(/\{[xyz]\}/g, "0")).searchParams.get("apikey");
  } catch {
    return null;
  }
}

function fail(code: PlacesErrorCode, status: number) {
  return Response.json({ code }, { status });
}

/** House numbers and streets are not destinations; a name starting with a digit is one of those. */
function toSuggestions(items: VietmapItem[]): PlaceSuggestion[] {
  const seen = new Set<string>();
  const result: PlaceSuggestion[] = [];
  for (const item of items) {
    const name = (item.name || item.display || "").trim();
    if (!item.ref_id || !name || /^\d/.test(name)) continue;
    const province = item.boundaries?.find((boundary) => boundary.type === 0)?.name?.trim() || null;
    const key = `${name}|${province ?? ""}`.toLocaleLowerCase("vi");
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ id: item.ref_id, name, address: (item.address ?? "").replace(/,/g, ", "), province });
    if (result.length === MAX_RESULTS) break;
  }
  return result;
}

export async function GET(request: NextRequest) {
  const text = request.nextUrl.searchParams.get("text")?.replace(/\s+/g, " ").trim() ?? "";
  if (text.length < 2 || text.length > 100) return fail("VALIDATION_ERROR", 400);

  const cacheKey = text.toLocaleLowerCase("vi");
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return Response.json({ data: cached.data });
  }

  const key = apiKey();
  if (!key) return fail("PLACES_UNCONFIGURED", 503);

  const url = new URL(ENDPOINT);
  url.searchParams.set("apikey", key);
  url.searchParams.set("text", text);
  // The new two-level addresses (province, ward), as Vietnam has used since 2025.
  url.searchParams.set("display_type", "1");

  let response: Response;
  try {
    response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(5000) });
  } catch {
    return fail("PLACES_UNAVAILABLE", 503);
  }
  // 401: wrong key; 423: quota used up or Autocomplete not enabled for this key.
  if (!response.ok) return fail("PLACES_UNAVAILABLE", 503);

  let items: unknown;
  try {
    items = await response.json();
  } catch {
    return fail("PLACES_UNAVAILABLE", 503);
  }
  const data = toSuggestions(Array.isArray(items) ? (items as VietmapItem[]) : []);

  if (cache.size >= CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(cacheKey, { at: Date.now(), data });
  return Response.json({ data });
}
