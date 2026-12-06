import { create } from "zustand";
import { persist } from "zustand/middleware";

/** How many of the top hotels count: the three the header preview shows; a new one lower down is not worth a dot. */
export const SEEN_TOP = 3;

type SeenState = {
  /** Per account: the hotel ids of the list the customer last looked at (preview or page). */
  seen: Record<string, string[]>;
  markSeen: (customerId: string, hotelIds: string[]) => void;
};

/**
 * Which recommended hotels this customer has already seen, kept in this browser, so the header can mark the list when
 * the recommender put new hotels at the top. Read after the first render (`rehydrate` in the nav item), like the
 * language preference, so the server HTML and the first client render agree.
 */
export const useSeenRecommendations = create<SeenState>()(
  persist(
    (set) => ({
      seen: {},
      markSeen: (customerId, hotelIds) =>
        set((state) => {
          const top = hotelIds.slice(0, SEEN_TOP);
          const known = state.seen[customerId];
          if (known && top.every((id) => known.includes(id))) return state;
          return { seen: { ...state.seen, [customerId]: top } };
        }),
    }),
    { name: "stayreco-recommendations-seen", skipHydration: true },
  ),
);
