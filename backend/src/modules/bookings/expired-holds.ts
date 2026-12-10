import { BOOKING_LIMITS } from '@stayreco/shared';

const HOUR = 3_600_000;

/** How far back the hold starts are read: a window and the block that may follow it. */
export const EXPIRED_HOLDS_LOOKBACK_MS =
  (BOOKING_LIMITS.expiredHoldsWindowHours +
    BOOKING_LIMITS.expiredHoldsBlockHours) *
    HOUR +
  BOOKING_LIMITS.holdMinutes * 60_000;

/**
 * Decision A2 (2026-12-09): when `expiredHoldsToBlock` holds ended unpaid within `expiredHoldsWindowHours`, the
 * customer may not book until `expiredHoldsBlockHours` after the last of them. `starts` are the creation times of the
 * customer's EXPIRED bookings; a hold ends `holdMinutes` after it starts. Resolves to the end of the block, or null
 * when the customer may book at `now`.
 */
export function bookingBlockedUntil(starts: Date[], now: Date): Date | null {
  const ends = starts
    .map((s) => s.getTime() + BOOKING_LIMITS.holdMinutes * 60_000)
    .sort((a, b) => a - b);
  const n = BOOKING_LIMITS.expiredHoldsToBlock;
  let until = 0;
  for (let i = n - 1; i < ends.length; i++) {
    if (
      ends[i] - ends[i - n + 1] <=
      BOOKING_LIMITS.expiredHoldsWindowHours * HOUR
    ) {
      until = Math.max(
        until,
        ends[i] + BOOKING_LIMITS.expiredHoldsBlockHours * HOUR,
      );
    }
  }
  return until > now.getTime() ? new Date(until) : null;
}
