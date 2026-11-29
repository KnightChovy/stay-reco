import { z } from "zod";
import { BookingStatus, PaymentStatus } from "../enums";
import { ALERT_SEVERITIES, ALERT_STATUSES, ALERT_TYPES } from "../schemas/inbox";
import { assistantMessageResponseSchema, conversationHandlerResponseSchema } from "./assistant";
import { isoDateTime, responseSchemas } from "./registry";

const personSchema = z.object({ id: z.uuid(), name: z.string() });

/** One row of a hotel's inbox (3.8.1). */
export const inboxConversationSummaryResponseSchema = z
  .object({
    id: z.uuid(),
    customerName: z.string(),
    handler: conversationHandlerResponseSchema,
    reason: z.string().nullable().describe("What the customer said they needed a person for."),
    lastMessage: z
      .object({
        role: z.enum(["USER", "ASSISTANT", "STAFF", "SYSTEM"]),
        content: z.string(),
        createdAt: isoDateTime(),
      })
      .nullable(),
    bookingCode: z.string().nullable(),
    updatedAt: isoDateTime(),
  })
  .register(responseSchemas, { id: "InboxConversationSummary" });
export type InboxConversationSummary = z.infer<typeof inboxConversationSummaryResponseSchema>;

/** The booking shown next to a conversation: the one it is about, else the customer's latest at the hotel. */
export const inboxBookingResponseSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  hotelName: z.string(),
  status: z.enum(BookingStatus),
  paymentStatus: z.enum(PaymentStatus).nullable(),
  checkIn: z.string(),
  checkOut: z.string(),
  guests: z.number().int(),
  rooms: z.array(z.object({ roomTypeName: z.string(), quantity: z.number().int() })),
  total: z.number(),
  specialRequests: z.string().nullable(),
});
export type InboxBooking = z.infer<typeof inboxBookingResponseSchema>;

export const inboxConversationResponseSchema = inboxConversationSummaryResponseSchema
  .extend({
    handledByMe: z.boolean().describe("The caller took this chat over: only they can write and hand it back."),
    customer: z.object({ name: z.string(), email: z.string(), phone: z.string().nullable() }),
    messages: z.array(assistantMessageResponseSchema).describe("Oldest first, the AI's, the staff's and the system's."),
    booking: inboxBookingResponseSchema.nullable(),
  })
  .register(responseSchemas, { id: "InboxConversation" });
export type InboxConversation = z.infer<typeof inboxConversationResponseSchema>;

/** `GET /hotels/:hotelId/inbox/count`: for the sidebar badge. */
export const inboxCountResponseSchema = z
  .object({ waiting: z.number().int(), mine: z.number().int() })
  .register(responseSchemas, { id: "InboxCount" });
export type InboxCount = z.infer<typeof inboxCountResponseSchema>;

// ── Alerts ──

export const hotelAlertResponseSchema = z
  .object({
    id: z.uuid(),
    hotelId: z.uuid(),
    type: z.enum(ALERT_TYPES),
    severity: z.enum(ALERT_SEVERITIES),
    title: z.string(),
    evidence: z
      .record(z.string(), z.unknown())
      .describe(
        "What was found: `customerName`, `bookingCodes`, `count`, `windowHours` (bursts, failed payments); `rating`, `threshold`, `comment`, `bookingCode` (low rating); `availableBalance` (negative balance).",
      ),
    status: z.enum(ALERT_STATUSES),
    takenBy: personSchema.nullable(),
    takenAt: isoDateTime().nullable(),
    resolvedBy: personSchema.nullable(),
    resolvedAt: isoDateTime().nullable(),
    resolutionNote: z.string().nullable(),
    createdAt: isoDateTime(),
  })
  .register(responseSchemas, { id: "HotelAlert" });
export type HotelAlert = z.infer<typeof hotelAlertResponseSchema>;

export const alertSettingsResponseSchema = z
  .object({
    ratingThreshold: z.number(),
    open: z.number().int().describe("Alerts not taken yet."),
    inProgress: z.number().int(),
  })
  .register(responseSchemas, { id: "AlertSettings" });
export type AlertSettings = z.infer<typeof alertSettingsResponseSchema>;
