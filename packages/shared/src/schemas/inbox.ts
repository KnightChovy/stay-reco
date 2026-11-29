import { z } from "zod";
import { listQuerySchema } from "./common";

/**
 * Who a customer is handed to from the assistant: StayReco's support (account, payment, wallet, refunds, disputes:
 * the default), or the front desk of the hotel of one of their bookings (early check-in, transfers, a problem during
 * the stay), as Booking.com separates customer service from messaging the property.
 */
export const SUPPORT_TARGETS = ["PLATFORM", "HOTEL"] as const;
export type SupportTarget = (typeof SUPPORT_TARGETS)[number];

/**
 * `POST /conversations/:id/request-staff`: the customer asks for a person. `HOTEL` needs a booking of theirs that is
 * confirmed or in progress: `bookingId`, else the one the chat is about.
 */
export const requestStaffSchema = z.strictObject({
  target: z.enum(SUPPORT_TARGETS).default("PLATFORM"),
  bookingId: z.uuid().optional(),
  reason: z.string().trim().max(500).optional(),
});
export type RequestStaffInput = z.infer<typeof requestStaffSchema>;

/** Which conversations of the hotel's inbox: those asking for staff, those I answer, those the AI answers, or all. */
export const INBOX_FILTERS = ["all", "waiting", "mine", "ai"] as const;
export type InboxFilter = (typeof INBOX_FILTERS)[number];

/** `GET /hotels/:hotelId/inbox`: those asking for staff first, then the latest. */
export const inboxQuerySchema = listQuerySchema.pick({ page: true, pageSize: true }).extend({
  filter: z.enum(INBOX_FILTERS).default("all"),
});
export type InboxQuery = z.infer<typeof inboxQuerySchema>;

/** `POST /bookings/:id/message-hotel`: the customer writes to the hotel of their booking (from the booking page). */
export const messageHotelSchema = z.strictObject({
  content: z.string().trim().min(1).max(2000).optional(),
});
export type MessageHotelInput = z.infer<typeof messageHotelSchema>;

/** `POST /hotels/:hotelId/inbox/:id/messages`: what the staff member answers. */
export const staffMessageSchema = z.strictObject({
  content: z.string().trim().min(1).max(2000),
});
export type StaffMessageInput = z.infer<typeof staffMessageSchema>;

// ── Alerts (3.8.4, 3.8.5) ──

export const ALERT_TYPES = ["BOOKING_BURST", "PAYMENT_FAILURES", "LOW_RATING", "NEGATIVE_BALANCE"] as const;
export type AlertType = (typeof ALERT_TYPES)[number];
export const ALERT_SEVERITIES = ["LOW", "MEDIUM", "HIGH"] as const;
export type AlertSeverity = (typeof ALERT_SEVERITIES)[number];
export const ALERT_STATUSES = ["OPEN", "IN_PROGRESS", "RESOLVED"] as const;
export type AlertStatus = (typeof ALERT_STATUSES)[number];

/** When the detection job raises an alert (3.8.5). */
export const ALERT_RULES = {
  /** Bookings by one account at one hotel within `burstHours` that count as unusual. */
  burstBookings: 3,
  burstHours: 1,
  /** Holds by one account at one hotel that expired unpaid within `failureHours`. */
  failedPayments: 3,
  failureHours: 24,
} as const;

/** `GET /hotels/:hotelId/alerts`: `ACTIVE` is open or taken, not yet closed. */
export const alertListQuerySchema = listQuerySchema.pick({ page: true, pageSize: true }).extend({
  status: z.enum([...ALERT_STATUSES, "ACTIVE"]).default("ACTIVE"),
});
export type AlertListQuery = z.infer<typeof alertListQuerySchema>;

/** `POST /alerts/:id/resolve`: what was found and done. */
export const resolveAlertSchema = z.strictObject({
  note: z.string().trim().min(1).max(1000),
});
export type ResolveAlertInput = z.infer<typeof resolveAlertSchema>;

/** `PUT /hotels/:hotelId/alert-settings` (owner): a review below this rating raises an alert. */
export const alertSettingsSchema = z.strictObject({
  ratingThreshold: z.number().min(1).max(5).multipleOf(0.5),
});
export type AlertSettingsInput = z.infer<typeof alertSettingsSchema>;
