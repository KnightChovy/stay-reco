"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { BOOKING_LIMITS, type HotelSearchQuery, type StayQuery } from "@stayreco/shared";
import { useAuthStore } from "@/lib/auth-store";
import * as staysService from "@/services/stays.service";
import { hotelRank } from "../lib/destination-match";
import { nightsBetween, toApiSearch } from "../lib/params";

export const staysKeys = {
  all: ["stays"] as const,
  search: (query: HotelSearchQuery, customerId?: string) => [...staysKeys.all, "search", customerId, query] as const,
  hotel: (hotelId: string, query: StayQuery) => [...staysKeys.all, "hotel", hotelId, query] as const,
  roomType: (roomTypeId: string, query: StayQuery) => [...staysKeys.all, "room-type", roomTypeId, query] as const,
  amenities: ["stays", "amenities"] as const,
  bookingLimits: ["stays", "booking-limits"] as const,
};

export function useHotelSearch(query: HotelSearchQuery) {
  const customerId = useAuthStore((state) => state.user?.role === "customer" ? state.user.id : undefined);
  const hasHydrated = useAuthStore((state) => state.hasHydrated);
  return useQuery({
    queryKey: staysKeys.search(query, customerId),
    queryFn: () => staysService.searchHotels(toApiSearch(query)),
    enabled: hasHydrated,
    placeholderData: (previous, source) => source?.queryKey[2] === customerId ? previous : undefined,
  });
}

/**
 * Filters suggested to the signed-in customer for this search; nothing for anyone else. Asked for the search without
 * the filters a suggestion can set (style, amenities, stars, free cancellation), page and sort, so the chips stay the
 * same and in place while the customer turns them on and off, as Airbnb's filter bar does.
 */
export function useFilterSuggestions(query: HotelSearchQuery) {
  const customerId = useAuthStore((state) => state.user?.role === "customer" ? state.user.id : undefined);
  const hasHydrated = useAuthStore((state) => state.hasHydrated);
  const search: HotelSearchQuery = {
    ...query,
    style: undefined,
    amenityIds: undefined,
    starRating: undefined,
    freeCancellation: undefined,
    page: 1,
    pageSize: 10,
    sort: "recommended",
  };
  return useQuery({
    queryKey: [...staysKeys.all, "filter-suggestions", customerId, search] as const,
    queryFn: () => staysService.getFilterSuggestions(toApiSearch(search)),
    enabled: hasHydrated && !!customerId,
    staleTime: 60_000,
  });
}

export function useHotelListing(hotelId: string | undefined, query: StayQuery) {
  return useQuery({
    queryKey: staysKeys.hotel(hotelId ?? "", query),
    queryFn: () => staysService.getHotelListing(hotelId!, query),
    // Changing the stay keeps the page on screen while the new prices load.
    placeholderData: keepPreviousData,
    enabled: !!hotelId,
  });
}

export function useRoomTypeListing(roomTypeId: string | undefined, query: StayQuery) {
  return useQuery({
    queryKey: staysKeys.roomType(roomTypeId ?? "", query),
    queryFn: () => staysService.getRoomTypeListing(roomTypeId!, query),
    // Changing the stay keeps the page on screen while the new prices load.
    placeholderData: keepPreviousData,
    enabled: !!roomTypeId,
  });
}

/**
 * The stay limits in force (`GET /booking-limits`), over `BOOKING_LIMITS`: the defaults while loading or when the call
 * fails, and the limits the endpoint does not send (`maxUnpaid`, `maxDaysAhead`…). The backend checks them anyway.
 */
export function useBookingLimits() {
  const { data } = useQuery({ queryKey: staysKeys.bookingLimits, queryFn: staysService.getBookingLimits, staleTime: 5 * 60_000 });
  return { ...BOOKING_LIMITS, ...data };
}

export function useAmenities() {
  return useQuery({ queryKey: staysKeys.amenities, queryFn: staysService.getAmenities, staleTime: Infinity });
}

export function useDestinations(limit = 4) {
  return useQuery({
    queryKey: [...staysKeys.all, "destinations", limit] as const,
    queryFn: () => staysService.getDestinations(limit),
    staleTime: 5 * 60_000,
  });
}

/**
 * Hotels for the destination box while the customer types `text` (already debounced): the search `GET /hotels` for
 * that text and the stay chosen, so only hotels with rooms free then, kept to those whose name or city matches and
 * ordered as `hotelRank` says. Nothing is asked while the text is empty or the stay has no night.
 */
export function useHotelSuggestions(text: string, stay: StayQuery, limit = 5, enabled = true) {
  const destination = text.trim();
  const query: HotelSearchQuery = {
    destination,
    checkIn: stay.checkIn ?? "",
    checkOut: stay.checkOut ?? "",
    guests: stay.guests,
    rooms: stay.rooms,
    page: 1,
    pageSize: 30,
    sort: "recommended",
  };
  return useQuery({
    queryKey: [...staysKeys.all, "hotel-suggestions", query, limit] as const,
    queryFn: async () => {
      const { hotels } = await staysService.searchHotels(query);
      return hotels
        .flatMap((hotel) => {
          const rank = hotelRank(hotel.name, hotel.city, destination);
          return rank === null ? [] : [{ hotel, rank }];
        })
        .sort(
          (a, b) =>
            a.rank - b.rank ||
            (b.hotel.starRating ?? 0) - (a.hotel.starRating ?? 0) ||
            a.hotel.name.localeCompare(b.hotel.name, "vi"),
        )
        .slice(0, limit)
        .map(({ hotel }) => hotel);
    },
    enabled: enabled && destination.length > 0 && !!stay.checkIn && !!stay.checkOut && nightsBetween(stay.checkIn, stay.checkOut) > 0,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}
