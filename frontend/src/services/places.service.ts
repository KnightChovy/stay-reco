import type { PlaceSuggestion, PlacesErrorCode } from "@/types/places.type";

export class PlacesError extends Error {
  constructor(public readonly code: PlacesErrorCode | "NETWORK") {
    super(code);
  }
}

/**
 * Place suggestions from VietMap through this app's own route (`src/app/api/places/autocomplete`), not the backend
 * API, so `apiService` and its base URL are not used here.
 */
export async function searchPlaces(text: string, signal?: AbortSignal): Promise<PlaceSuggestion[]> {
  let response: Response;
  try {
    response = await fetch(`/api/places/autocomplete?text=${encodeURIComponent(text)}`, { signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new PlacesError("NETWORK");
  }
  const body = (await response.json().catch(() => null)) as { data?: PlaceSuggestion[]; code?: PlacesErrorCode } | null;
  if (!response.ok || !body?.data) throw new PlacesError(body?.code ?? "PLACES_UNAVAILABLE");
  return body.data;
}
