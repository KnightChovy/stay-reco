import type { DisputeStatus } from "@stayreco/shared";

/** Query keys of booking disputes, shared by the customer, partner and manager screens. */
export const disputeKeys = {
  all: ["disputes"] as const,
  ofBooking: (bookingId: string) => ["disputes", "booking", bookingId] as const,
  queue: (status: DisputeStatus, page: number) => ["disputes", "queue", status, page] as const,
};
