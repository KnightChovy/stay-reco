import type { AddOnPayment, AddOnTiming, PaymentMethod } from "@stayreco/shared";
import i18n from "@/i18n";

/** A label map whose values are read from the `booking` namespace each time they are accessed (follows the language). */
export function translatedLabels<K extends string>(keys: readonly K[], prefix: string): Record<K, string> {
  const map = {} as Record<K, string>;
  for (const key of keys) {
    Object.defineProperty(map, key, { enumerable: true, get: () => i18n.t(`booking:${prefix}.${key}`) });
  }
  return map;
}

/** Events of `Booking.timeline` (docs/api/customer.md, docs/api/add-ons.md). Unknown events fall back to their code. */
const BOOKING_EVENTS = [
  "CREATED", "PAID", "EXPIRED", "CANCEL_REQUESTED", "REFUND_FORWARDED", "REFUND_APPROVED", "REFUND_REJECTED",
  "CANCELLED", "CANCELLED_FOR_NO_ROOM", "CHECKED_IN", "COMPLETED", "AUTO_CHECKED_OUT", "NO_SHOW", "STAY_RESTORED", "TURNED_AWAY", "CHANGE_REQUESTED",
  "CHANGE_ACCEPTED", "CHANGE_REJECTED", "ADD_ON_ADDED", "ADD_ON_REMOVED",
] as const;

export const bookingEventLabels: Record<string, string> = translatedLabels(BOOKING_EVENTS, "labels.events");

export function bookingEventLabel(event: string) {
  return bookingEventLabels[event] ?? event;
}

export const paymentMethodLabels: Record<PaymentMethod, string> = translatedLabels(
  ["SEPAY", "WALLET", "VNPAY", "CASH", "MIXED"] as const,
  "labels.paymentMethods",
);

/** `timing` is a catalogue label only: it does not limit when an add-on can be booked (docs/api/add-ons.md). */
export const addOnTimingLabels: Record<AddOnTiming, { label: string; description: string }> = Object.fromEntries(
  (["BEFORE_STAY", "DURING_STAY", "AFTER_STAY"] as const).map((key) => [
    key,
    {
      get label() {
        return i18n.t(`booking:labels.addOnTiming.${key}.label`);
      },
      get description() {
        return i18n.t(`booking:labels.addOnTiming.${key}.description`);
      },
    },
  ]),
) as Record<AddOnTiming, { label: string; description: string }>;

export const addOnPaymentLabels: Record<AddOnPayment, string> = translatedLabels(
  ["PREPAID", "FRONT_DESK"] as const,
  "labels.addOnPayment",
);

/** "3 × Deluxe, 4 × Suite": every room type of a booking (docs/design/booking-items.md), not only the first. */
export function bookingRoomsLabel(items: { rooms: number; roomType: { name: string } }[]) {
  return items.map((item) => `${item.rooms} × ${item.roomType.name}`).join(", ");
}
