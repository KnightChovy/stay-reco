import { z } from "zod";
import {
  BookingStatus,
  DiscountType,
  DayOfWeek,
  PaymentMethod,
  PaymentStatus,
  PriceAdjustmentType,
  PriceRuleType,
  RoomStatus,
} from "../enums";
import {
  CHANGE_REQUEST_STATUSES,
  DISPUTE_OUTCOMES,
  DISPUTE_REASONS,
  DISPUTE_SIDES,
  DISPUTE_STATUSES,
} from "../schemas/booking";
import { bookingAddOnResponseSchema, hotelAddOnResponseSchema } from "./add-on";
import {
  amenityResponseSchema,
  cancellationPolicyResponseSchema,
  hotelImageResponseSchema,
  lateCheckoutPolicyResponseSchema,
  roomTypeImageResponseSchema,
} from "./hotel";
import { isoDateTime, responseSchemas } from "./registry";

/**
 * Content of `data` returned by the search, booking and pricing endpoints (the envelope is `APIResponse<T>`).
 * Money is a number with at most 2 decimals, `YYYY-MM-DD` for calendar dates, ISO 8601 UTC for instants.
 * Rules behind the numbers: docs/money-rules.md.
 */

const calendarDate = () => z.iso.date();

// ── Pricing rules and availability (partner) ────────────────

export const pricingRuleResponseSchema = z
  .object({
    id: z.uuid(),
    roomTypeId: z.uuid(),
    name: z.string(),
    ruleType: z.enum(PriceRuleType),
    adjustmentType: z.enum(PriceAdjustmentType),
    adjustmentValue: z.number(),
    validFrom: calendarDate().nullable(),
    validTo: calendarDate().nullable(),
    dayOfWeek: z.enum(DayOfWeek).nullable(),
    minDaysBefore: z.number().int().nullable(),
    maxDaysBefore: z.number().int().nullable(),
    priority: z.number().int(),
    isActive: z.boolean(),
    createdAt: isoDateTime(),
  })
  .register(responseSchemas, { id: "PricingRule" });
export type PricingRule = z.infer<typeof pricingRuleResponseSchema>;

export const pricePreviewResponseSchema = z
  .object({
    date: calendarDate(),
    bookedOn: calendarDate(),
    basePrice: z.number(),
    rule: z
      .object({ id: z.uuid(), name: z.string() })
      .nullable()
      .describe(
        "The rule that set the price; null when the base price applies.",
      ),
    price: z.number(),
  })
  .register(responseSchemas, { id: "PricePreview" });
export type PricePreview = z.infer<typeof pricePreviewResponseSchema>;

export const availabilityDayResponseSchema = z
  .object({
    roomTypeId: z.uuid(),
    date: calendarDate(),
    totalRooms: z
      .number()
      .int()
      .describe("Physical rooms of the type not locked for maintenance."),
    booked: z.number().int(),
    held: z
      .number()
      .int()
      .describe("Nights held for bookings waiting for payment."),
    closed: z.number().int().describe("Rooms taken off sale by the partner."),
    onSale: z.number().int().describe("totalRooms − booked − held − closed."),
  })
  .register(responseSchemas, { id: "AvailabilityDay" });
export type AvailabilityDay = z.infer<typeof availabilityDayResponseSchema>;

// ── Search and listings (public) ────────────────────────────

/** How many of a customer's recommended hotels the recommendations page shows, and the search marks as picked for them. */
export const PERSONAL_TOP_PICKS = 10;

export const hotelSearchResultResponseSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    city: z.string(),
    address: z.string(),
    starRating: z.number().int().nullable(),
    coverImageUrl: z.url().nullable(),
    latitude: z.number().nullable(),
    longitude: z.number().nullable(),
    rating: z
      .number()
      .nullable()
      .describe(
        "Average overall rating of the visible reviews, one decimal; null while the hotel has none.",
      ),
    reviewCount: z
      .number()
      .int()
      .describe("How many visible reviews `rating` is the average of."),
    nights: z.number().int(),
    fromTotal: z
      .number()
      .describe(
        "Cheapest total for the whole stay and the requested rooms, after the campaign that applies by itself (what the booking will cost without a code).",
      ),
    fromTotalBeforeDiscount: z
      .number()
      .nullable()
      .describe("The same stay before that campaign; null when no campaign applies."),
    bestPromotion: z
      .object({
        id: z.uuid(),
        name: z.string(),
        discountType: z.enum(DiscountType),
        discountValue: z.number(),
        amount: z.number().describe("What it takes off this stay, in whole dong (a platform campaign is capped at 8%)."),
      })
      .nullable()
      .describe("The campaign that applies by itself to this stay and saves the most; null when none does."),
    freeCancellation: z.boolean(),
    styles: z
      .array(z.string())
      .describe(
        "Travel style ids the hotel is (resort, nature, foodie, business, family, chill), read from its own text by the rule the recommender ranks by; empty when it says too little.",
      ),
    personal: z
      .object({
        rank: z.number().int().describe("The hotel's place in the customer's own recommendation list."),
        topPick: z
          .boolean()
          .describe("Whether it is among the first `PERSONAL_TOP_PICKS` of that list, the ones the recommendations page shows."),
        reason: z.string().nullable().describe("Why it was recommended, the same sentence the recommendations page shows."),
      })
      .nullable()
      .optional()
      .describe(
        "Why this hotel sits where it does, for a signed-in customer sorting by `recommended`; null when their list does not rank it, absent otherwise.",
      ),
  })
  .register(responseSchemas, { id: "HotelSearchResult" });
export type HotelSearchResult = z.infer<typeof hotelSearchResultResponseSchema>;

export const filterSuggestionResponseSchema = z
  .object({
    kind: z
      .enum(["style", "amenity", "star", "freeCancellation"])
      .describe("Which search filter it sets: `style`, one of `amenityIds`, one of `starRating`, `freeCancellation`."),
    value: z.string().describe("The value to set: a style id, an amenity id, a star count, or `true`."),
    label: z.string(),
    reason: z.string().describe("Why it is suggested to this customer, in Vietnamese."),
    count: z.number().int().describe("Hotels the search would still show with it applied."),
  })
  .register(responseSchemas, { id: "FilterSuggestion" });
export type FilterSuggestion = z.infer<typeof filterSuggestionResponseSchema>;

/** One fact the platform holds about a disputed booking, and which side it points to (null: neither). */
const disputeFactSchema = z.object({
  text: z.string().describe("In Vietnamese, ready to show."),
  favours: z.enum(["CUSTOMER", "HOTEL"]).nullable(),
});

/**
 * What the platform's own records say about a disputed booking (money-rules §7.4): occupancy that night, the front
 * desk's lookups, check-in and no-show, the cancellation against the policy, how long the hotel has been silent, and
 * both sides' past disputes. `suggestion` is the side most facts point to; the manager decides.
 */
export const disputeFactsResponseSchema = z
  .object({
    lines: z.array(disputeFactSchema),
    suggestion: z.enum(["CUSTOMER", "HOTEL"]).nullable(),
  })
  .register(responseSchemas, { id: "DisputeFacts" });
export type DisputeFacts = z.infer<typeof disputeFactsResponseSchema>;

/** One proof file of a dispute; open it with `GET /bookings/:id/dispute/evidence/:evidenceId`. */
export const disputeEvidenceResponseSchema = z
  .object({
    id: z.uuid(),
    side: z.enum(DISPUTE_SIDES).nullable().describe("Null until it is attached to a dispute."),
    contentType: z.string().describe("image/jpeg, image/png or application/pdf."),
    sizeBytes: z.number().int(),
    sha256: z.string().describe("Fingerprint taken at upload: the file the manager opens is the one that was sent."),
    uploadedAt: isoDateTime(),
    attachedAt: isoDateTime().nullable().describe("When it was sent with the report, the answer or a supplement."),
    supplement: z.boolean().describe("Sent when StayReco asked for more, not with the report or the answer."),
  })
  .register(responseSchemas, { id: "DisputeEvidence" });
export type DisputeEvidence = z.infer<typeof disputeEvidenceResponseSchema>;

/** A customer's complaint about a booking and how the platform decided it (money-rules §7.4). */
export const bookingDisputeResponseSchema = z
  .object({
    id: z.uuid(),
    bookingId: z.uuid(),
    bookingCode: z.string(),
    hotelId: z.uuid(),
    hotelName: z.string(),
    customerName: z.string(),
    bookingStatus: z.enum(BookingStatus),
    checkInDate: z.string(),
    checkOutDate: z.string(),
    paid: z.number().describe("What the booking was paid."),
    refundable: z.number().describe("Paid minus what was already refunded: the most a decision can give back."),
    reason: z.enum(DISPUTE_REASONS),
    description: z.string(),
    hotelResponse: z.string().nullable(),
    hotelRespondedAt: isoDateTime().nullable(),
    status: z.enum(DISPUTE_STATUSES),
    refundAmount: z.number().nullable(),
    outcome: z
      .enum(DISPUTE_OUTCOMES)
      .nullable()
      .describe("A no-show decided for the customer: the guest stayed, or was turned away."),
    resolutionNote: z.string().nullable(),
    createdAt: isoDateTime(),
    resolvedAt: isoDateTime().nullable(),
    decideBy: isoDateTime().describe("StayReco decides by then: 5 working days after the report."),
    overdueDays: z
      .number()
      .int()
      .describe("Days past `decideBy` while still open, read when the response was made; 0 otherwise."),
    evidence: z
      .array(disputeEvidenceResponseSchema)
      .describe("Every file for a platform manager; each side sees only its own."),
    evidenceRequest: z
      .object({
        from: z.enum(DISPUTE_SIDES),
        note: z.string(),
        requestedAt: isoDateTime(),
        dueAt: isoDateTime().describe("48 hours later: past it, the silence counts against that side."),
      })
      .nullable()
      .describe("More evidence a platform manager asked for and has not received yet."),
    customerAddendum: z.string().nullable().describe("What the customer added when asked, each entry with its time."),
    hotelAddendum: z.string().nullable().describe("What the hotel added when asked, each entry with its time."),
    facts: disputeFactsResponseSchema
      .nullable()
      .describe("For platform managers only (null for the customer and the hotel): what the records say."),
  })
  .register(responseSchemas, { id: "BookingDispute" });
export type BookingDispute = z.infer<typeof bookingDisputeResponseSchema>;

const nightlyPriceResponseSchema = z.object({
  date: calendarDate(),
  price: z.number(),
});

export const roomTypeOfferResponseSchema = z
  .object({
    available: z
      .number()
      .int()
      .describe("Rooms of this type free on every night of the stay."),
    fitsGuests: z.boolean(),
    nightlyPrices: z.array(nightlyPriceResponseSchema),
    perRoomTotal: z.number(),
    total: z.number().describe("perRoomTotal × rooms."),
    freeCancellationUntil: isoDateTime()
      .nullable()
      .describe("null: no free cancellation."),
    cancellationFeePercent: z.number(),
  })
  .register(responseSchemas, { id: "RoomTypeOffer" });
export type RoomTypeOffer = z.infer<typeof roomTypeOfferResponseSchema>;

export const roomTypeListingResponseSchema = z
  .object({
    roomType: z.object({
      id: z.uuid(),
      name: z.string(),
      description: z.string().nullable(),
      maxOccupancy: z.number().int(),
      areaSqm: z.number(),
      beds: z.array(
        z.object({
          bedTypeId: z.uuid(),
          name: z.string(),
          quantity: z.number().int(),
        }),
      ),
      amenities: z.array(amenityResponseSchema),
      images: z.array(roomTypeImageResponseSchema),
    }),
    offer: roomTypeOfferResponseSchema
      .nullable()
      .describe("null when the request has no dates."),
  })
  .register(responseSchemas, { id: "RoomTypeListing" });
export type RoomTypeListing = z.infer<typeof roomTypeListingResponseSchema>;

export const hotelListingResponseSchema = z
  .object({
    hotel: z.object({
      id: z.uuid(),
      name: z.string(),
      description: z.string().nullable(),
      address: z.string(),
      city: z.string(),
      country: z.string(),
      latitude: z.number().nullable(),
      longitude: z.number().nullable(),
      starRating: z.number().int().nullable(),
      phone: z.string().nullable(),
      website: z.url().nullable(),
      checkInTime: z.string().nullable(),
      checkOutTime: z.string().nullable(),
      amenities: z.array(amenityResponseSchema),
      images: z.array(hotelImageResponseSchema),
      policies: z.record(z.string(), z.string()),
      cancellationPolicy: cancellationPolicyResponseSchema,
      lateCheckoutPolicy: lateCheckoutPolicyResponseSchema
        .nullable()
        .describe("null: no late check-out fee."),
      addOns: z
        .array(hotelAddOnResponseSchema)
        .describe(
          "Active add-ons, by name; `prebookable` ones can go on POST /bookings.",
        ),
    }),
    roomTypes: z.array(roomTypeListingResponseSchema),
  })
  .register(responseSchemas, { id: "HotelListing" });
export type HotelListing = z.infer<typeof hotelListingResponseSchema>;

// ── Bookings ────────────────────────────────────────────────

export const bookingItemResponseSchema = z
  .object({
    roomType: z.object({ id: z.uuid(), name: z.string() }),
    rooms: z.number().int(),
    subtotal: z
      .number()
      .describe("Nightly prices × rooms, fixed at booking time."),
    nightlyPrices: z
      .array(nightlyPriceResponseSchema)
      .describe("Price of one room per night, fixed at booking time."),
  })
  .register(responseSchemas, {
    id: "BookingItem",
    description: "One room type of a booking.",
  });
export type BookingItem = z.infer<typeof bookingItemResponseSchema>;

export const bookingSummaryResponseSchema = z
  .object({
    id: z.uuid(),
    code: z
      .string()
      .describe("SR-YYMMDD-XXXX, also the bank transfer content."),
    status: z.enum(BookingStatus),
    paymentStatus: z.enum(PaymentStatus),
    hotel: z.object({
      id: z.uuid(),
      name: z.string(),
      city: z.string(),
      coverImageUrl: z.url().nullable(),
    }),
    items: z
      .array(bookingItemResponseSchema)
      .describe("1–5 room types of the hotel."),
    roomType: z
      .object({ id: z.uuid(), name: z.string() })
      .describe(
        "Deprecated: the first item's room type, until the apps read `items`.",
      ),
    checkIn: calendarDate(),
    checkOut: calendarDate(),
    nights: z.number().int(),
    rooms: z.number().int().describe("Rooms over every item."),
    guests: z.number().int(),
    guestName: z
      .string()
      .describe(
        "Who is staying; may differ from `bookedBy` when the stay was booked for someone.",
      ),
    contactPhone: z.string(),
    bookedBy: z
      .object({ name: z.string(), phone: z.string().nullable() })
      .describe("The customer account that made the booking."),
    totalAmount: z.number(),
    createdAt: isoDateTime(),
  })
  .register(responseSchemas, { id: "BookingSummary" });
export type BookingSummary = z.infer<typeof bookingSummaryResponseSchema>;

export const bookingPaymentResponseSchema = z
  .object({
    method: z.literal("SEPAY"),
    bankName: z.string(),
    accountNumber: z.string(),
    accountName: z.string(),
    amount: z.number(),
    transferContent: z
      .string()
      .describe("Must be copied exactly; it is the booking code."),
    qrImageUrl: z
      .url()
      .describe("VietQR image with the amount and the content filled in."),
    expiresAt: isoDateTime().describe("End of the 15-minute hold."),
    walletTopUp: z
      .object({
        walletBalance: z
          .number()
          .describe("What the customer's wallet holds now."),
        amount: z
          .number()
          .describe(
            "The shortfall: `amount` minus `walletBalance`. Transferred with the same content, it lands in the wallet, which then pays the whole booking.",
          ),
        qrImageUrl: z
          .url()
          .describe("VietQR image with the shortfall and the content filled in."),
      })
      .nullable()
      .describe(
        "Set only for the customer, while the wallet holds some money but less than the booking (money-rules §5, W4).",
      ),
  })
  .register(responseSchemas, {
    id: "BookingPayment",
    description: "What the payment page shows while the booking is PENDING.",
  });
export type BookingPayment = z.infer<typeof bookingPaymentResponseSchema>;

const invoiceDiscountSchema = z.object({
  kind: z.enum(["PROMOTION", "VOUCHER"]),
  name: z.string().describe("Name of the campaign."),
  code: z
    .string()
    .nullable()
    .describe("The voucher code; null for a promotion, which has none."),
  amount: z.number(),
});

export const bookingInvoiceResponseSchema = z
  .object({
    number: z.string().describe("Same as the booking `code`."),
    paymentMethod: z
      .enum(PaymentMethod)
      .describe(
        "SEPAY until the booking is paid from the wallet, then WALLET.",
      ),
    subtotal: z
      .number()
      .describe("Rooms plus the prepaid add-ons, before any subtraction."),
    addOnsTotal: z
      .number()
      .describe(
        "The PREPAID add-ons inside `subtotal`; the discount and points never touch them.",
      ),
    promotion: invoiceDiscountSchema
      .nullable()
      .describe(
        "The hotel's promotion, taken off the rooms; null when none applied.",
      ),
    voucher: invoiceDiscountSchema
      .nullable()
      .describe(
        "The code the customer used, taken off what the promotion left; null without one.",
      ),
    discount: invoiceDiscountSchema
      .nullable()
      .describe(
        "Deprecated, for app builds made before promotions and vouchers stacked: the promotion or the voucher, or both as one line (both names, the voucher code, the sum). Use `promotion` and `voucher`.",
      ),
    points: z
      .object({
        used: z.number().int(),
        amount: z.number().describe("What the points took off, in dong."),
      })
      .nullable()
      .describe("Loyalty points spent on the stay; null when none."),
    tax: z
      .number()
      .describe(
        "Always 0 for now: prices include tax and no tax line is computed.",
      ),
    total: z
      .number()
      .describe(
        "subtotal − promotion − voucher − points + tax; what was charged.",
      ),
    frontDeskDue: z
      .number()
      .describe(
        "FRONT_DESK add-ons, collected at the desk at check-out; not in `total`, no commission.",
      ),
    currency: z.string(),
  })
  .register(responseSchemas, {
    id: "BookingInvoice",
    description:
      "The invoice of a booking: what the stay cost and how it was paid (money-rules §2.1).",
  });
export type BookingInvoice = z.infer<typeof bookingInvoiceResponseSchema>;

export const bookingResponseSchema = bookingSummaryResponseSchema
  .extend({
    arrivalTime: z
      .string()
      .nullable()
      .describe('"HH:mm", start of the one-hour arrival window.'),
    specialRequests: z.string().nullable(),
    nightlyPrices: z
      .array(nightlyPriceResponseSchema)
      .describe(
        "Deprecated: the first item's prices, until the apps read `items`.",
      ),
    cancellation: z.object({
      freeUntil: isoDateTime()
        .nullable()
        .describe("null: no free cancellation."),
      feePercent: z.number(),
    }),
    holdExpiresAt: isoDateTime().nullable().describe("Set while PENDING."),
    paidAt: isoDateTime().nullable(),
    invoice: bookingInvoiceResponseSchema,
    addOns: z
      .array(bookingAddOnResponseSchema)
      .describe("Prepaid and front-desk add-ons, oldest first, then by name."),
    payment: bookingPaymentResponseSchema
      .nullable()
      .describe("Set while PENDING."),
    refund: z
      .object({ status: z.enum(PaymentStatus), amount: z.number() })
      .nullable()
      .describe("Set once the customer has cancelled with money to refund."),
    refundRejection: z
      .object({ reason: z.string(), at: isoDateTime() })
      .nullable()
      .describe(
        "Set when the hotel rejected the latest refund request; the booking stays CONFIRMED.",
      ),
    cancelReason: z
      .string()
      .nullable()
      .describe(
        "Why it was cancelled: the customer's reason, or the hotel's when `noRoomCancellation` is set.",
      ),
    guestHistory: z
      .object({
        completed: z.number().int().describe("Stays checked out."),
        noShows: z.number().int().describe("Bookings marked no-show, and not reversed by a dispute."),
        cancelled: z
          .number()
          .int()
          .describe(
            "Bookings the customer cancelled (with or without a fee); not the ones the hotel cancelled for no room or a dispute ended.",
          ),
        expired: z.number().int().describe("Holds left to expire unpaid."),
      })
      .nullable()
      .describe(
        "For the hotel only (null for the customer), decision A4: what this customer's **other** bookings at this hotel came to. Grounds for a refund rejected as `FRAUD_SUSPECTED`; other hotels are never shown.",
      ),
    noRoomCancellation: z
      .object({ reason: z.string(), refund: z.number(), at: isoDateTime() })
      .nullable()
      .describe(
        "Set when the hotel cancelled because it had no room for the guest: everything paid (`refund`) went back to the customer wallet; any compensation is between the guest and the hotel.",
      ),
    cancelledAt: isoDateTime().nullable(),
    assignedRooms: z
      .array(
        z.object({
          id: z.uuid(),
          roomNumber: z.string(),
          roomTypeId: z.uuid(),
        }),
      )
      .describe(
        "Rooms of the stay: held at booking, replaced by the rooms assigned at check-in. Empty for the customer before check-in.",
      ),
    changeRequest: z
      .object({
        status: z.enum(CHANGE_REQUEST_STATUSES),
        changes: z.object({
          guestName: z.string().optional(),
          contactPhone: z.string().optional(),
          arrivalTime: z.string().nullable().optional(),
          specialRequests: z.string().nullable().optional(),
        }),
        requestedAt: isoDateTime(),
        decidedAt: isoDateTime().nullable(),
        reason: z
          .string()
          .nullable()
          .describe("Set when the hotel rejected the request."),
      })
      .nullable()
      .describe(
        "The latest request to change guest details (UC25), null when there was none.",
      ),
    lateCheckout: z
      .object({
        minutesLate: z
          .number()
          .int()
          .describe("After the check-out time of the check-out date."),
        computedFee: z
          .number()
          .describe("Under the hotel policy at check-out; 0 when it has none."),
        fee: z
          .number()
          .describe(
            "Charged at the front desk; below computedFee when staff lowered it.",
          ),
        reason: z.string().nullable().describe("Why staff lowered the fee."),
      })
      .nullable()
      .describe(
        "Set when the guest checked out after the check-out time and its grace period. The fee is collected at the front desk, not through StayReco (decision L5).",
      ),
    timeline: z.array(z.object({ at: isoDateTime(), event: z.string() })),
  })
  .register(responseSchemas, { id: "Booking" });
export type Booking = z.infer<typeof bookingResponseSchema>;

export const roomOptionResponseSchema = z
  .object({
    id: z.uuid(),
    roomNumber: z.string(),
    status: z.enum(RoomStatus),
    roomTypeId: z
      .uuid()
      .describe(
        "Check-in gives each booking item as many rooms as it booked, of its type or of an upgrade type.",
      ),
  })
  .register(responseSchemas, { id: "RoomOption" });
export type RoomOption = z.infer<typeof roomOptionResponseSchema>;

export const roomOptionsResponseSchema = z
  .object({
    held: z
      .array(roomOptionResponseSchema)
      .describe("Rooms the booking holds now."),
    available: z
      .array(roomOptionResponseSchema)
      .describe(
        "Other rooms of the booked types, AVAILABLE and free on every remaining night.",
      ),
    upgrades: z
      .array(roomOptionResponseSchema)
      .describe(
        "Rooms of the hotel's other room types the guest can be moved up to for free: a base price and a maximum occupancy not below the booked type's. AVAILABLE and free on every remaining night; the booking keeps its price. Only for a booked type short of rooms (decision 13/12), otherwise empty.",
      ),
  })
  .register(responseSchemas, {
    id: "RoomOptions",
    description: "Rooms to assign at check-in (UC38, BR-10).",
  });
export type RoomOptions = z.infer<typeof roomOptionsResponseSchema>;

export const checkOutQuoteResponseSchema = z
  .object({
    scheduledAt: isoDateTime().describe(
      "The check-out date at the hotel check-out time (12:00 when not set).",
    ),
    early: z
      .boolean()
      .describe(
        "Leaving before the check-out date: the nights from today on are released, no refund.",
      ),
    releasedNights: z
      .array(calendarDate())
      .describe("Nights released by checking out now."),
    minutesLate: z
      .number()
      .int()
      .describe("After `scheduledAt`; 0 when not late."),
    lateFee: z
      .object({
        amount: z
          .number()
          .describe("Whole dong, to collect at the front desk."),
        percent: z
          .number()
          .int()
          .describe(
            "Of the night price: the rate of the departure time, plus the full rate for each later day.",
          ),
        nightPrice: z
          .number()
          .describe(
            "Last night price × rooms over every item, fixed at booking.",
          ),
      })
      .nullable()
      .describe(
        "null: within the grace period, not late, or the hotel has no late check-out policy.",
      ),
    amountPaid: z.number(),
    addOnsDue: z
      .number()
      .describe(
        "FRONT_DESK add-ons to collect at the desk, besides the late fee.",
      ),
  })
  .register(responseSchemas, {
    id: "CheckOutQuote",
    description:
      "What checking out now means (UC39, decisions L2–L6); the fee is computed again at check-out.",
  });
export type CheckOutQuote = z.infer<typeof checkOutQuoteResponseSchema>;

export const bookingVoucherResponseSchema = z
  .object({
    code: z.string(),
    hotelName: z.string(),
    items: z.array(
      z.object({ roomTypeName: z.string(), rooms: z.number().int() }),
    ),
    roomTypeName: z
      .string()
      .describe(
        "Deprecated: the first item's room type, until the apps read `items`.",
      ),
    checkIn: calendarDate(),
    checkOut: calendarDate(),
    rooms: z.number().int().describe("Rooms over every item."),
    guests: z.number().int(),
    guestName: z.string(),
    amountPaid: z.number(),
    qrToken: z
      .string()
      .describe(
        "Render as a QR code: the booking code plus a signature the hotel checks at check-in.",
      ),
  })
  .register(responseSchemas, {
    id: "BookingVoucher",
    description: "E-voucher of a confirmed booking (UC23), shown at check-in.",
  });
export type BookingVoucher = z.infer<typeof bookingVoucherResponseSchema>;

export const cancellationQuoteResponseSchema = z
  .object({
    freeUntil: isoDateTime()
      .nullable()
      .describe("End of free cancellation fixed on the booking; null: none."),
    feePercent: z.number(),
    paid: z.number(),
    fee: z
      .number()
      .describe("0 before `freeUntil`, otherwise `feePercent` of `paid`."),
    refund: z.number().describe("paid − fee (BR-08)."),
    needsApproval: z
      .boolean()
      .describe("false when refund = 0: the booking is cancelled at once."),
  })
  .register(responseSchemas, {
    id: "CancellationQuote",
    description:
      "What cancelling now would cost (MSG11), shown before the customer confirms.",
  });
export type CancellationQuote = z.infer<typeof cancellationQuoteResponseSchema>;

// ── Payments ────────────────────────────────────────────────

export const sepayWebhookResultResponseSchema = z
  .object({
    outcome: z
      .enum([
        "CONFIRMED",
        "TOPPED_UP",
        "DUPLICATE",
        "IGNORED_OUTGOING",
        "UNMATCHED",
        "LATE",
      ])
      .describe(
        "TOPPED_UP: credited to the customer's wallet, either less than the booking with its code (W4) or a free top-up with the content `NAP…`; CONFIRMED also covers a top-up that let the wallet pay the whole booking. UNMATCHED and LATE transfers are kept in the audit log for manual handling.",
      ),
  })
  .register(responseSchemas, {
    id: "SepayWebhookResult",
    description:
      "What the backend did with one SePay notification; SePay only reads `success`.",
  });
export type SepayWebhookResult = z.infer<
  typeof sepayWebhookResultResponseSchema
>;

/** A city with hotels on sale, for the home page's destinations (`GET /destinations`). */
export const destinationResponseSchema = z
  .object({
    city: z.string().describe("Exactly as `GET /hotels?destination=` takes it."),
    hotelCount: z.number().int().describe("Hotels on sale there: ACTIVE, approved, with a room type on sale."),
    coverImageUrl: z
      .string()
      .nullable()
      .describe("The cover of its best-rated hotel (then the most reviewed); null when none has a picture."),
    fromPricePerNight: z
      .number()
      .nullable()
      .describe("The cheapest base price of a room per night there; null when no price is set."),
  })
  .register(responseSchemas, { id: "Destination" });
export type Destination = z.infer<typeof destinationResponseSchema>;

/**
 * The two ends of the price range a customer picks their budget on (`GET /destinations/price-range`): the cheapest
 * night of the cheapest hotel on sale, and the cheapest night of the dearest one. A budget is compared with a hotel's
 * cheapest night, so a range past the dearest of those would match nothing more.
 */
export const priceRangeResponseSchema = z
  .object({
    min: z.number().describe("The cheapest base price per night of any hotel on sale."),
    max: z.number().describe("The highest of the hotels' cheapest base prices per night."),
  })
  .register(responseSchemas, { id: "PriceRange" });
export type PriceRange = z.infer<typeof priceRangeResponseSchema>;

const stayLimitsShape = {
  maxNights: z.number().int(),
  maxRooms: z.number().int().describe("Rooms of one booking, over all its room types."),
  maxItems: z.number().int().describe("Room types of one booking."),
  maxGuests: z.number().int(),
};

/** `GET /booking-limits` (public): the stay limits in force, set by the admin. */
export const bookingLimitsResponseSchema = z
  .object(stayLimitsShape)
  .register(responseSchemas, { id: "BookingLimits" });
export type BookingLimits = z.infer<typeof bookingLimitsResponseSchema>;

/** `GET /admin/booking-limits`: the limits in force, what they were before any change, and how high they may go. */
export const adminBookingLimitsResponseSchema = z
  .object({
    ...stayLimitsShape,
    defaults: z.object(stayLimitsShape).describe("The limits before the admin changes any."),
    ceilings: z.object(stayLimitsShape).describe("The most each limit may be set to."),
    updatedAt: isoDateTime().nullable().describe("Null while the defaults are in force."),
  })
  .register(responseSchemas, { id: "AdminBookingLimits" });
export type AdminBookingLimits = z.infer<typeof adminBookingLimitsResponseSchema>;
