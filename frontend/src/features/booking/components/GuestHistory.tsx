"use client";

import { useTranslation } from "react-i18next";
import type { Booking } from "@stayreco/shared";
import { cn } from "@/lib/utils";

/** What `GET /bookings/:id` adds for the hotel's owner and staff: the guest's other bookings at this hotel. */
export type GuestHistory = { completed: number; noShows: number; cancelled: number; expired: number };

/**
 * `guestHistory` is not in the shared `Booking` type yet (the backend change is not merged); it is `null` for the
 * guest's own view and absent from older responses.
 */
export function readGuestHistory(booking: Booking): GuestHistory | null {
  return (booking as Booking & { guestHistory?: GuestHistory | null }).guestHistory ?? null;
}

/** One small line: how this guest behaved at this hotel before. Nothing for the guest's own view. */
export function GuestHistoryLine({ booking, className }: { booking: Booking; className?: string }) {
  const { t } = useTranslation("booking");
  const history = readGuestHistory(booking);
  if (!history) return null;
  const isNew = history.completed + history.noShows + history.cancelled + history.expired === 0;
  return (
    <p className={cn("text-xs text-muted-foreground", className)} data-testid="guest-history">
      {isNew ? t("guestHistory.newGuest") : t("guestHistory.line", history)}
    </p>
  );
}
