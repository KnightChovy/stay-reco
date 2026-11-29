import { z } from "zod";
import { TRAVEL_STYLES } from "./booking";

/** Longest message a customer can send the assistant; a question, not a document. */
export const ASSISTANT_MESSAGE_MAX = 2000;

/** `POST /me/conversations` and `POST /conversations/:id/messages`: what the customer typed. */
export const sendAssistantMessageSchema = z.strictObject({
  content: z.string().trim().min(1).max(ASSISTANT_MESSAGE_MAX),
  /** Where the chat runs; only recorded on a new conversation. */
  channel: z.enum(["WEB", "MOBILE"]).default("WEB"),
});
export type SendAssistantMessageInput = z.infer<
  typeof sendAssistantMessageSchema
>;

/**
 * `POST /conversations/:id/confirm-booking`: the customer pressed "Xác nhận đặt phòng" on a proposal the assistant
 * made. The assistant itself never books; this request is the customer's own click.
 */
export const confirmBookingProposalSchema = z.strictObject({
  proposalId: z.uuid(),
});
export type ConfirmBookingProposalInput = z.infer<
  typeof confirmBookingProposalSchema
>;

/** `PUT /conversations/:id/messages/:messageId/feedback`: 👍 or 👎 on an answer of the assistant; null takes it back. */
export const assistantFeedbackSchema = z.strictObject({
  value: z.enum(["UP", "DOWN"]).nullable(),
});
export type AssistantFeedbackInput = z.infer<typeof assistantFeedbackSchema>;

/** `POST /conversations/:id/confirm-cancellation`: the cancellation proposal the customer confirms. */
export const confirmCancellationProposalSchema = confirmBookingProposalSchema;
export type ConfirmCancellationProposalInput = ConfirmBookingProposalInput;

// ── Handing a conversation to the hotel's staff ─────────────

/**
 * `POST /conversations/:id/escalate`: the customer asks for a person. `hotelId` is the hotel whose staff should
 * answer: one the conversation showed or booked, or one the customer has a booking at; it may be left out once the
 * conversation already has a hotel (after a booking made in it).
 */
export const escalateConversationSchema = z.strictObject({
  hotelId: z.uuid().optional(),
  reason: z.string().trim().min(1).max(500).optional(),
});
export type EscalateConversationInput = z.infer<typeof escalateConversationSchema>;

/** `POST /hotels/:hotelId/conversations/:id/messages`: what the staff member answers. */
export const staffMessageSchema = z.strictObject({
  content: z.string().trim().min(1).max(ASSISTANT_MESSAGE_MAX),
});
export type StaffMessageInput = z.infer<typeof staffMessageSchema>;

/**
 * The tabs of the staff inbox: `waiting` handed over and taken by nobody yet (the default), `mine` taken by the
 * caller, `handling` taken by anyone, `closed` ended by staff.
 */
export const HOTEL_CONVERSATION_TABS = ["waiting", "mine", "handling", "closed"] as const;

/** `GET /hotels/:hotelId/conversations`. Newest activity first. */
export const hotelConversationListQuerySchema = z.object({
  tab: z.enum(HOTEL_CONVERSATION_TABS).default("waiting"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type HotelConversationListQuery = z.infer<typeof hotelConversationListQuerySchema>;

/** `GET /me/recommendations`, `GET /recommendations`. */
export const recommendationQuerySchema = z.object({
  /** Only hotels in this city; matched ignoring case and Vietnamese accents. */
  city: z.string().trim().min(1).max(100).optional(),
  /** Only hotels of this travel style (`resort`, `nature`, `foodie`, `business`, `family`, `chill`), read from their text. */
  style: z.enum(TRAVEL_STYLES).optional(),
  limit: z.coerce.number().int().min(1).max(20).default(10),
});
export type RecommendationQuery = z.infer<typeof recommendationQuerySchema>;
