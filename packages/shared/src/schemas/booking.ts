import { z } from 'zod';
import { addOnLinesSchema } from './add-on';
import { BookingStatus, PaymentStatus } from '../enums';
import {
  dateSchema,
  daysBetween,
  isCalendarDate,
  listQuerySchema,
  moneySchema,
  phoneSchema,
  repeatedQuery,
  timeSchema,
} from './common';

/**
 * Limits agreed for stays and bookings (booking phase file, "Limits"). "Check-in from today, at most 365 days ahead"
 * depends on today's date in Asia/Ho_Chi_Minh, so the backend checks it.
 *
 * `maxNights`, `maxRooms`, `maxItems` and `maxGuests` are the defaults of the stay limits the admin sets
 * (`PUT /admin/booking-limits`, 2026-12-13): the request schemas only stop at `BOOKING_LIMIT_CEILINGS`, the backend
 * checks the limits in force, and the apps read them from `GET /booking-limits`.
 */
export const BOOKING_LIMITS = {
  maxNights: 30,
  /** Rooms of a booking, over all its room types. */
  maxRooms: 8,
  /** Room types of one booking (docs/design/booking-items.md). */
  maxItems: 5,
  maxGuests: 30,
  maxDaysAhead: 365,
  holdMinutes: 15,
  /** Bookings one customer may hold unpaid at once (A1, 2026-12-09): a free hold cannot be repeated to block rooms. */
  maxUnpaid: 2,
  /**
   * A2 (2026-12-09): this many holds expiring unpaid within `expiredHoldsWindowHours` stop the customer from booking for
   * `expiredHoldsBlockHours` after the last of them.
   */
  expiredHoldsToBlock: 5,
  expiredHoldsWindowHours: 24,
  expiredHoldsBlockHours: 24,
  guestNameMax: 100,
  specialRequestsMax: 500,
  cancelReasonMax: 500,
  /** Staff note when forwarding a refund request, and the partner's reason when rejecting one. */
  refundNoteMax: 500,
} as const;

/** The stay limits the admin can change. */
export const STAY_LIMIT_KEYS = ['maxNights', 'maxRooms', 'maxItems', 'maxGuests'] as const;
export type StayLimitKey = (typeof STAY_LIMIT_KEYS)[number];
export type StayLimits = Record<StayLimitKey, number>;

/** The most the admin may set each stay limit to; the request schemas stop here whatever the limits in force. */
export const BOOKING_LIMIT_CEILINGS: StayLimits = {
  maxNights: 90,
  maxRooms: 50,
  maxItems: 10,
  maxGuests: 200,
};

/**
 * `PUT /admin/booking-limits` (ADMIN): all four limits. A booking needs a room per room type and a guest per room, so
 * `maxItems` cannot pass `maxRooms` nor `maxRooms` pass `maxGuests`.
 */
export const updateBookingLimitsSchema = z
  .strictObject({
    maxNights: z.number().int().min(1).max(BOOKING_LIMIT_CEILINGS.maxNights),
    maxRooms: z.number().int().min(1).max(BOOKING_LIMIT_CEILINGS.maxRooms),
    maxItems: z.number().int().min(1).max(BOOKING_LIMIT_CEILINGS.maxItems),
    maxGuests: z.number().int().min(1).max(BOOKING_LIMIT_CEILINGS.maxGuests),
  })
  .superRefine((v, ctx) => {
    if (v.maxItems > v.maxRooms) {
      ctx.addIssue({ code: 'custom', path: ['maxItems'], message: 'maxItems must not be above maxRooms' });
    }
    if (v.maxRooms > v.maxGuests) {
      ctx.addIssue({ code: 'custom', path: ['maxRooms'], message: 'maxRooms must not be above maxGuests' });
    }
  });
export type UpdateBookingLimitsInput = z.infer<typeof updateBookingLimitsSchema>;

export const HOTEL_SORTS = ['recommended', 'price-asc', 'price-desc', 'star-desc'] as const;
/**
 * The hotel style ids of the badges, the search filter and the recommender. Each is read from the amenities a hotel
 * lists (backend onboarding-taste.ts `HOTEL_STYLES`, recommender/styles.py), never from its description.
 */
export const TRAVEL_STYLES = ['resort', 'business', 'family'] as const;
export type TravelStyle = (typeof TRAVEL_STYLES)[number];
/** Who a guest usually travels with (`travelParty`), asked at onboarding in place of a travel style. */
export const TRAVEL_PARTIES = ['solo', 'couple', 'family', 'group'] as const;
export type TravelParty = (typeof TRAVEL_PARTIES)[number];

interface Stay {
  checkIn: string;
  checkOut: string;
  guests: number;
  rooms: number;
}

const checkStay = (v: Stay, ctx: z.RefinementCtx) => {
  if (isCalendarDate(v.checkIn) && isCalendarDate(v.checkOut)) {
    const nights = daysBetween(v.checkIn, v.checkOut);
    if (nights < 1) ctx.addIssue({ code: 'custom', path: ['checkOut'], message: 'checkOut must be after checkIn' });
    else if (nights > BOOKING_LIMIT_CEILINGS.maxNights) {
      ctx.addIssue({ code: 'custom', path: ['checkOut'], message: `at most ${BOOKING_LIMIT_CEILINGS.maxNights} nights` });
    }
  }
  if (v.guests < v.rooms) {
    ctx.addIssue({ code: 'custom', path: ['guests'], message: 'at least one guest per room' });
  }
};

const guests = (coerce: boolean) =>
  (coerce ? z.coerce.number() : z.number()).int().min(1).max(BOOKING_LIMIT_CEILINGS.maxGuests);
const rooms = (coerce: boolean) => (coerce ? z.coerce.number() : z.number()).int().min(1).max(BOOKING_LIMIT_CEILINGS.maxRooms);

// ── Search and listings (public) ────────────────────────────

/**
 * `GET /hotels`: destination and stay are required (SRS 3.3.1). `priceMin` / `priceMax` filter on the total of the
 * stay; `starRating` and `amenityIds` may be repeated.
 */
export const hotelSearchQuerySchema = listQuerySchema
  .omit({ search: true, sort: true })
  .extend({
    destination: z.string().trim().min(1).max(100),
    checkIn: dateSchema,
    checkOut: dateSchema,
    guests: guests(true),
    rooms: rooms(true).default(1),
    priceMin: z.coerce.number().min(0).optional(),
    priceMax: z.coerce.number().min(0).optional(),
    starRating: repeatedQuery(z.coerce.number().int().min(1).max(5)).optional(),
    amenityIds: repeatedQuery(z.uuid()).pipe(z.array(z.uuid()).max(20)).optional(),
    freeCancellation: z.stringbool().optional(),
    /** Only hotels of this style, read from the amenities they list by the rule the recommender ranks by. */
    style: z.enum(TRAVEL_STYLES).optional(),
    /** Only hotels where a campaign takes something off this stay by itself. */
    hasPromotion: z.stringbool().optional(),
    sort: z.enum(HOTEL_SORTS).default('recommended'),
  })
  .superRefine((v, ctx) => {
    checkStay(v, ctx);
    if (v.priceMin !== undefined && v.priceMax !== undefined && v.priceMin > v.priceMax) {
      ctx.addIssue({ code: 'custom', path: ['priceMax'], message: 'priceMax must not be below priceMin' });
    }
  });
export type HotelSearchQuery = z.infer<typeof hotelSearchQuerySchema>;

/** `GET /destinations` (public): the cities with hotels on sale, the most hotels first. */
export const destinationListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(20).default(8),
});
export type DestinationListQuery = z.infer<typeof destinationListQuerySchema>;

/**
 * `GET /hotels/:hotelId/listing`, `GET /room-types/:id/listing`. Without dates the page has no prices; with dates both
 * `checkIn` and `checkOut` are required.
 */
export const stayQuerySchema = z
  .object({
    checkIn: dateSchema.optional(),
    checkOut: dateSchema.optional(),
    guests: guests(true).default(1),
    rooms: rooms(true).default(1),
  })
  .superRefine((v, ctx) => {
    if ((v.checkIn === undefined) !== (v.checkOut === undefined)) {
      ctx.addIssue({ code: 'custom', path: ['checkOut'], message: 'checkIn and checkOut must be sent together' });
      return;
    }
    if (v.checkIn !== undefined && v.checkOut !== undefined) {
      checkStay({ checkIn: v.checkIn, checkOut: v.checkOut, guests: v.guests, rooms: v.rooms }, ctx);
    }
  });
export type StayQuery = z.infer<typeof stayQuerySchema>;

// ── Bookings ────────────────────────────────────────────────

export const bookingItemInputSchema = z.strictObject({
  roomTypeId: z.uuid(),
  rooms: rooms(false),
});
export type BookingItemInput = z.infer<typeof bookingItemInputSchema>;

/**
 * `POST /bookings`. `items`: room types of one hotel (5 at most, 8 rooms in total, by default: `GET /booking-limits`). `roomTypeId` with `rooms`
 * (default 1) is the older one-room-type form, still accepted while the apps switch; send one form, not both.
 * `expectedTotal` is the total the customer saw; if the backend prices the stay differently it answers
 * BOOKING_PRICE_CHANGED with the new total (MSG13) and the client sends it again.
 */
export const createBookingSchema = z
  .strictObject({
    items: z
      .array(bookingItemInputSchema)
      .min(1)
      .max(BOOKING_LIMIT_CEILINGS.maxItems)
      .refine((items) => new Set(items.map((i) => i.roomTypeId)).size === items.length, 'room types must be different')
      .optional(),
    /** @deprecated send `items`. */
    roomTypeId: z.uuid().optional(),
    /** @deprecated send `items`. */
    rooms: rooms(false).optional(),
    checkIn: dateSchema,
    checkOut: dateSchema,
    guests: guests(false),
    guestName: z.string().trim().min(1).max(BOOKING_LIMITS.guestNameMax),
    contactPhone: phoneSchema,
    /** Start of the one-hour arrival window, e.g. "14:00". */
    arrivalTime: timeSchema.optional(),
    specialRequests: z.string().trim().max(BOOKING_LIMITS.specialRequestsMax).optional(),
    /** A discount code the customer typed; the backend applies it and checks `expectedTotal` against the result. */
    code: z.string().trim().min(1).max(50).optional(),
    /** Loyalty points to spend; the backend caps them and checks `expectedTotal` against the result. */
    pointsToUse: z.number().int().min(0).max(100_000_000).optional(),
    /** Add-ons booked with the stay and paid in its transfer; only active, prebookable add-ons of the hotel. */
    addOns: addOnLinesSchema.optional(),
    recommendationId: z.uuid().optional(),
    expectedTotal: moneySchema,
  })
  .superRefine((v, ctx) => {
    if (v.items && (v.roomTypeId || v.rooms !== undefined)) {
      ctx.addIssue({ code: 'custom', path: ['items'], message: 'send either items or roomTypeId with rooms' });
      return;
    }
    if (!v.items && !v.roomTypeId) {
      ctx.addIssue({ code: 'custom', path: ['items'], message: 'Required' });
      return;
    }
    const items = bookingItemsOf(v);
    const total = items.reduce((n, i) => n + i.rooms, 0);
    if (total > BOOKING_LIMIT_CEILINGS.maxRooms) {
      ctx.addIssue({ code: 'custom', path: ['items'], message: `at most ${BOOKING_LIMIT_CEILINGS.maxRooms} rooms in total` });
      return;
    }
    checkStay({ checkIn: v.checkIn, checkOut: v.checkOut, guests: v.guests, rooms: total }, ctx);
  });
export type CreateBookingInput = z.infer<typeof createBookingSchema>;

/** The room types of a booking request, whichever form it was sent in. */
export function bookingItemsOf(
  input: Pick<CreateBookingInput, 'items' | 'roomTypeId' | 'rooms'>,
): BookingItemInput[] {
  return input.items ?? (input.roomTypeId ? [{ roomTypeId: input.roomTypeId, rooms: input.rooms ?? 1 }] : []);
}

/**
 * My trips tabs: `upcoming` = PENDING and CONFIRMED (not checked in yet), `staying` = CHECKED_IN, `completed` =
 * COMPLETED and NO_SHOW (past stays), `cancelled` = CANCELLED and EXPIRED.
 */
export const MY_BOOKING_TABS = ['upcoming', 'staying', 'completed', 'cancelled'] as const;

/** `GET /me/bookings`: `search` matches the booking code; newest first. */
export const myBookingsQuerySchema = listQuerySchema.omit({ sort: true }).extend({
  tab: z.enum(MY_BOOKING_TABS).default('upcoming'),
});
export type MyBookingsQuery = z.infer<typeof myBookingsQuerySchema>;

/**
 * `POST /bookings/:id/cancel`: the reason is required (slide 08) and shown to the hotel. `expectedRefund` is the
 * refund the customer was shown (`GET /bookings/:id/cancellation-quote`); sent, the cancel goes through only if
 * cancelling now still gives exactly that back, otherwise `CANCELLATION_QUOTE_CHANGED` and nothing changes.
 */
export const cancelBookingSchema = z.strictObject({
  reason: z.string().trim().min(1).max(BOOKING_LIMITS.cancelReasonMax),
  expectedRefund: z.number().nonnegative().optional(),
});
export type CancelBookingInput = z.infer<typeof cancelBookingSchema>;

// ── Bookings of a hotel and refund decisions (partner, staff) ─

export const HOTEL_BOOKING_SORTS = ['check-in-asc', 'check-in-desc', 'created-desc'] as const;

/**
 * `GET /hotels/:hotelId/bookings` (UC57). `status` and `paymentStatus` may be repeated; `search` matches the booking
 * code, the guest name or a phone number: the booking's contact phone or the customer's account phone, digits only,
 * from 4 digits, `+84` = `0`. The refund queue is `?paymentStatus=REFUND_PENDING`.
 */
export const hotelBookingsQuerySchema = listQuerySchema
  .omit({ sort: true })
  .extend({
    status: repeatedQuery(z.enum(BookingStatus)).optional(),
    paymentStatus: repeatedQuery(z.enum(PaymentStatus)).optional(),
    /** `PENDING`: bookings with a change request waiting for the hotel (phase 3). */
    changeRequest: z.enum(['PENDING']).optional(),
    checkInFrom: dateSchema.optional(),
    checkInTo: dateSchema.optional(),
    sort: z.enum(HOTEL_BOOKING_SORTS).default('check-in-asc'),
  })
  .superRefine((v, ctx) => {
    if (v.checkInFrom && v.checkInTo && v.checkInTo < v.checkInFrom) {
      ctx.addIssue({ code: 'custom', path: ['checkInTo'], message: 'checkInTo must not be before checkInFrom' });
    }
  });
export type HotelBookingsQuery = z.infer<typeof hotelBookingsQuerySchema>;

/** `POST /bookings/:id/forward-refund` (staff with REFUND): what the staff checked, for the partner. */
export const forwardRefundSchema = z.strictObject({
  note: z.string().trim().min(1).max(BOOKING_LIMITS.refundNoteMax),
});
export type ForwardRefundInput = z.infer<typeof forwardRefundSchema>;

/**
 * The reasons BR-20 allows for refusing a refund that is still waiting (money-rules §7.3). "The booking no longer
 * allows a refund" cannot happen here: a request waits only on a CONFIRMED booking. Anything else is not a reason
 * to refuse, and a customer refused without one can report it (`POST /bookings/:id/dispute`).
 */
export const REFUND_REJECT_REASONS = ["DUPLICATE", "FRAUD_SUSPECTED"] as const;
export type RefundRejectReason = (typeof REFUND_REJECT_REASONS)[number];

/** `POST /bookings/:id/reject-refund` (owner): a BR-20 reason and the details behind it, both sent to the customer. */
export const rejectRefundSchema = z.strictObject({
  code: z.enum(REFUND_REJECT_REASONS),
  /** What was already refunded or which request it repeats; for fraud, the evidence. */
  note: z.string().trim().min(10).max(BOOKING_LIMITS.refundNoteMax),
});
export type RejectRefundInput = z.infer<typeof rejectRefundSchema>;

// ── Disputes (money-rules §7.4) ─────────────────────────────

/** Same values as the `dispute_reason` enum. */
export const DISPUTE_REASONS = ["NO_ROOM", "WRONG_NO_SHOW", "REFUND_REFUSED", "OTHER"] as const;
export type DisputeReason = (typeof DISPUTE_REASONS)[number];
/** Same values as the `dispute_status` enum. */
export const DISPUTE_STATUSES = ["OPEN", "RESOLVED_FOR_CUSTOMER", "RESOLVED_FOR_HOTEL"] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

export const DISPUTE_LIMITS = {
  /** A dispute may be opened until this many days after the check-out date. */
  daysAfterCheckOut: 7,
  textMax: 1000,
  /** Files attached at once (opening, answering, or supplementing). */
  evidencePerSubmission: 5,
  /** Files one side can send over the whole dispute. */
  evidencePerSide: 10,
  /** A side silent this long (the hotel's answer, or more evidence asked by the platform) counts against it. */
  answerHours: 48,
  /** StayReco decides within this many working days (Monday to Friday, Vietnam) of the report. */
  decisionWorkingDays: 5,
} as const;

/** The two sides of a dispute. Same values as the `dispute_side` enum. */
export const DISPUTE_SIDES = ["CUSTOMER", "HOTEL"] as const;
export type DisputeSide = (typeof DISPUTE_SIDES)[number];
/**
 * A booking marked no-show that the customer wins: `STAYED` (the guest was there; the booking becomes COMPLETED and
 * earns its points, nothing is refunded unless the manager adds some), `TURNED_AWAY` (the guest came and was refused;
 * refunded, the booking becomes CANCELLED and no longer counts as a no-show).
 */
export const DISPUTE_OUTCOMES = ["STAYED", "TURNED_AWAY"] as const;
export type DisputeOutcome = (typeof DISPUTE_OUTCOMES)[number];

/** Ids from `POST /disputes/evidence`, uploaded by the same account and not attached yet. */
const evidenceIdsSchema = z
  .array(z.uuid())
  .max(DISPUTE_LIMITS.evidencePerSubmission)
  .refine((ids) => new Set(ids).size === ids.length, "the same file twice")
  .optional();

/** `POST /bookings/:id/dispute` (customer): what went wrong, in their words. */
export const openDisputeSchema = z.strictObject({
  reason: z.enum(DISPUTE_REASONS),
  description: z.string().trim().min(10).max(DISPUTE_LIMITS.textMax),
  evidence: evidenceIdsSchema,
});
export type OpenDisputeInput = z.infer<typeof openDisputeSchema>;

/** `POST /bookings/:id/dispute/respond` (owner, staff with REFUND): the hotel's side, once. */
export const respondDisputeSchema = z.strictObject({
  response: z.string().trim().min(10).max(DISPUTE_LIMITS.textMax),
  evidence: evidenceIdsSchema,
});
export type RespondDisputeInput = z.infer<typeof respondDisputeSchema>;

/** `POST /disputes/:id/request-evidence` (platform manager): ask one side for more, with what is missing. */
export const requestDisputeEvidenceSchema = z.strictObject({
  from: z.enum(DISPUTE_SIDES),
  note: z.string().trim().min(10).max(DISPUTE_LIMITS.textMax),
});
export type RequestDisputeEvidenceInput = z.infer<typeof requestDisputeEvidenceSchema>;

/** `POST /bookings/:id/dispute/evidence` (the side asked): what it adds, in words and files. */
export const supplementDisputeSchema = z.strictObject({
  note: z.string().trim().min(10).max(DISPUTE_LIMITS.textMax),
  evidence: evidenceIdsSchema,
});
export type SupplementDisputeInput = z.infer<typeof supplementDisputeSchema>;

/**
 * `POST /disputes/:id/resolve` (platform manager). `CUSTOMER` refunds `refundAmount` (whole dong, at most what is
 * still refundable) from the hotel wallet to the customer wallet; `HOTEL` moves nothing. The note goes to both.
 */
export const resolveDisputeSchema = z
  .strictObject({
    decision: z.enum(["CUSTOMER", "HOTEL"]),
    refundAmount: z.number().int().positive().optional(),
    /** Required to decide a no-show booking for the customer, and only then. */
    outcome: z.enum(DISPUTE_OUTCOMES).optional(),
    note: z.string().trim().min(1).max(DISPUTE_LIMITS.textMax),
  })
  .superRefine((v, ctx) => {
    if (v.decision === "CUSTOMER" && v.refundAmount === undefined && v.outcome !== "STAYED") {
      ctx.addIssue({ code: "custom", path: ["refundAmount"], message: "required when deciding for the customer" });
    }
    if (v.decision === "HOTEL" && v.refundAmount !== undefined) {
      ctx.addIssue({ code: "custom", path: ["refundAmount"], message: "nothing is refunded when deciding for the hotel" });
    }
    if (v.decision === "HOTEL" && v.outcome !== undefined) {
      ctx.addIssue({ code: "custom", path: ["outcome"], message: "only when deciding for the customer" });
    }
  });
export type ResolveDisputeInput = z.infer<typeof resolveDisputeSchema>;

/**
 * `GET /disputes` (platform manager): `OPEN` by default, oldest first. `search` matches the booking code, the guest
 * name or a phone number (contact or account phone, digits only, from 4 digits).
 */
export const disputeListQuerySchema = listQuerySchema.extend({
  status: z.enum(DISPUTE_STATUSES).default("OPEN"),
});
export type DisputeListQuery = z.infer<typeof disputeListQuerySchema>;

// ── Front desk (staff with FRONT_DESK, the owner) ───────────

/**
 * `GET /hotels/:hotelId/bookings/lookup` (UC37): the code typed at the desk (dashes optional) or the token read from
 * the voucher QR, exactly one of them.
 */
export const bookingLookupQuerySchema = z
  .object({
    code: z.string().trim().min(1).max(50).optional(),
    qrToken: z.string().trim().min(1).max(200).optional(),
  })
  .superRefine((v, ctx) => {
    if ((v.code === undefined) === (v.qrToken === undefined)) {
      ctx.addIssue({ code: 'custom', path: ['code'], message: 'send either code or qrToken' });
    }
  });
export type BookingLookupQuery = z.infer<typeof bookingLookupQuerySchema>;

/**
 * `POST /bookings/:id/check-in` (UC36, BR-10): `roomIds` (as many as the booking's rooms, all different) replaces the
 * rooms held at booking; without it the held rooms are used.
 */
export const checkInSchema = z.strictObject({
  roomIds: z
    .array(z.uuid())
    .min(1)
    .max(BOOKING_LIMIT_CEILINGS.maxRooms)
    .refine((ids) => new Set(ids).size === ids.length, 'rooms must be different')
    .optional(),
});
export type CheckInInput = z.infer<typeof checkInSchema>;

/** The hotel cannot give the guest a room (a breakdown, a room sold twice): the whole payment goes back. */
export const cancelForNoRoomSchema = z.strictObject({
  reason: z.string().trim().min(1).max(BOOKING_LIMITS.cancelReasonMax),
});
export type CancelForNoRoomInput = z.infer<typeof cancelForNoRoomSchema>;

/**
 * `POST /bookings/:id/check-out` (UC39, decisions L4–L6): without `lateFee` the fee computed under the hotel policy is
 * recorded; `lateFee` lowers it (never above the computed fee), always with a reason.
 */
export const checkOutSchema = z.strictObject({
  lateFee: z
    .strictObject({
      amount: z.number().int().min(0),
      reason: z.string().trim().min(1).max(BOOKING_LIMITS.refundNoteMax),
    })
    .optional(),
});
export type CheckOutInput = z.infer<typeof checkOutSchema>;

// ── Change requests (UC25, UC43) ────────────────────────────

export const CHANGE_REQUEST_STATUSES = ['PENDING', 'ACCEPTED', 'REJECTED'] as const;
export type ChangeRequestStatus = (typeof CHANGE_REQUEST_STATUSES)[number];

/**
 * `POST /bookings/:id/change-request` (the customer who booked): only details that do not change the price (BR-09);
 * `null` clears `arrivalTime` or `specialRequests`. At least one field.
 */
export const changeRequestSchema = z
  .strictObject({
    guestName: z.string().trim().min(1).max(BOOKING_LIMITS.guestNameMax).optional(),
    contactPhone: phoneSchema.optional(),
    arrivalTime: timeSchema.nullable().optional(),
    specialRequests: z.string().trim().max(BOOKING_LIMITS.specialRequestsMax).nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'send at least one field to change');
export type ChangeRequestInput = z.infer<typeof changeRequestSchema>;

/** `POST /bookings/:id/reject-change` (BOOKING staff, the owner): the reason is sent to the customer. */
export const rejectChangeSchema = z.strictObject({
  reason: z.string().trim().min(1).max(BOOKING_LIMITS.refundNoteMax),
});
export type RejectChangeInput = z.infer<typeof rejectChangeSchema>;

/**
 * `POST /dev/bookings/:id/simulate-payment` (development only): `amount` below the total simulates a wallet top-up
 * (W4); left out, the transfer is exactly the booking total.
 */
export const simulatePaymentQuerySchema = z.object({
  amount: z.coerce.number().int().positive().optional(),
});
export type SimulatePaymentQuery = z.infer<typeof simulatePaymentQuerySchema>;
