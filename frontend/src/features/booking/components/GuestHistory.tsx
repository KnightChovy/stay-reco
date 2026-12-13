"use client";

import { useTranslation } from "react-i18next";
import type { Booking } from "@stayreco/shared";
import { cn } from "@/lib/utils";

/** The `guestHistory` of `GET /bookings/:id` for the hotel's owner and staff; `null` for the guest's own view. */
export function readGuestHistory(booking: Booking) {
  return booking.guestHistory ?? null;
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
