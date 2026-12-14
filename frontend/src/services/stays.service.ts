import { api } from "@/lib/axios";
import type {
  Amenity,
  BookingLimits,
  Destination,
  FilterSuggestion,
  HotelListing,
  HotelSearchQuery,
  HotelSearchResult,
  RoomTypeListing,
  StayQuery,
} from "@stayreco/shared";
import type { APIResponse, PageMeta } from "@/types/response.type";

/**
 * Public stay-browsing endpoints (docs/api/customer.md): search, hotel page and room type page.
 * No token is needed. `GET /hotels` requires both dates; the two listing endpoints work with or without them.
 */

export async function searchHotels(query: HotelSearchQuery) {
  const { data } = await api.get<APIResponse<HotelSearchResult[]>>("/hotels", {
    params: query,
    // `starRating` / `amenityIds` are repeated query keys (`?starRating=5&starRating=4`), not `starRating[]`.
    paramsSerializer: { indexes: null },
  });
  return { hotels: data.data, meta: data.meta as PageMeta };
}

/** Customer only: up to 4 filters suggested for this search, best first (`GET /me/filter-suggestions`). */
export async function getFilterSuggestions(query: HotelSearchQuery) {
  const { data } = await api.get<APIResponse<FilterSuggestion[]>>("/me/filter-suggestions", {
    params: query,
    paramsSerializer: { indexes: null },
  });
  return data.data;
}

export async function getHotelListing(hotelId: string, query: StayQuery = { guests: 2, rooms: 1 }) {
  const { data } = await api.get<APIResponse<HotelListing>>(`/hotels/${hotelId}/listing`, { params: query });
  return data.data;
}

export async function getRoomTypeListing(roomTypeId: string, query: StayQuery = { guests: 2, rooms: 1 }) {
  const { data } = await api.get<APIResponse<RoomTypeListing>>(`/room-types/${roomTypeId}/listing`, {
    params: query,
  });
  return data.data;
}

/** Amenities of the search filter; the public catalog does not need a hotel. */
/** The nights, rooms, room types and guests one booking may have, set by the admin. */
export async function getBookingLimits() {
  const { data } = await api.get<APIResponse<BookingLimits>>("/booking-limits");
  return data.data;
}

export async function getAmenities() {
  const { data } = await api.get<APIResponse<Amenity[]>>("/amenities");
  return data.data;
}

export type PriceBounds = { min: number; max: number };

/**
 * Proposed contract, not served by the backend yet (plan "Sở thích du lịch và gợi ý", step 2): the cheapest and the
 * dearest base price per night of a room type on sale at a bookable hotel, the two ends of the price range slider;
 * null when nothing is on sale. Next to `GET /destinations`, so it cannot clash with `GET /hotels/:id`. Callers fall back
 * to fixed ends while it answers 404 or null.
 */
export async function getPriceBounds() {
  const { data } = await api.get<APIResponse<PriceBounds | null>>("/destinations/price-range");
  return data.data;
}

/** Cities with hotels on sale, most hotels first (`GET /destinations`, public). */
export async function getDestinations(limit = 8) {
  const { data } = await api.get<APIResponse<Destination[]>>("/destinations", { params: { limit } });
  return data.data;
}
