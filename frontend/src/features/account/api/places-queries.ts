"use client";

import { useQuery } from "@tanstack/react-query";
import { searchPlaces } from "@/services/places.service";

export const placesKeys = {
  all: ["places"] as const,
  search: (text: string) => [...placesKeys.all, "search", text] as const,
};

/** VietMap suggestions for at least two typed characters; places do not move, so an answer is kept for an hour. */
export function usePlaceSuggestions(text: string) {
  const query = text.trim();
  return useQuery({
    queryKey: placesKeys.search(query.toLocaleLowerCase("vi")),
    queryFn: ({ signal }) => searchPlaces(query, signal),
    enabled: query.length >= 2,
    staleTime: 60 * 60_000,
    gcTime: 60 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
}
