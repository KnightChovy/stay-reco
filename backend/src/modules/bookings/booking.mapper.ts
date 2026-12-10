import type {
  Booking,
  BookingItem,
  BookingPayment,
  BookingSummary,
} from '@stayreco/shared';
import { daysBetween } from '@stayreco/shared';
import { toCalendarDate } from '../../common/http/calendar-date';
import { toNumber } from '../../common/http/decimal';
import type { Prisma } from '../../generated/prisma/client';
import { fromTime } from '../hotels/hotel.mapper';
import type { BookingHistory } from './booking-history';
import { type InvoiceParts, toBookingInvoice } from './booking-invoice';
import { bookingAddOnsInclude, toBookingAddOn } from '../add-ons/add-on.mapper';

/** The items of a booking in room type name order: the first one fills the deprecated single-type fields. */
export const bookingItemsInclude = {
  orderBy: [{ roomType: { name: 'asc' } }, { bookingItemId: 'asc' }],
  include: { roomType: { select: { roomTypeId: true, name: true } } },
} satisfies Prisma.Booking$itemsArgs;

/** What a booking card needs (my trips, the hotel's booking list). */
export const bookingSummaryInclude = {
  invoice: true,
  hotel: {
    select: {
      hotelId: true,
      name: true,
      city: true,
      hotelImages: {
        where: { isCover: true },
        take: 1,
        select: { imageUrl: true },
      },
    },
  },
  items: bookingItemsInclude,
  customer: {
    select: { userAccount: { select: { fullName: true, phone: true } } },
  },
} satisfies Prisma.BookingInclude;

export const bookingInclude = {
  ...bookingSummaryInclude,
  promotion: { select: { name: true } },
  voucher: { select: { code: true } },
  loyaltyProgram: { select: { pointValue: true } },
  addOns: bookingAddOnsInclude,
  roomCalendars: {
    where: { status: 'HELD' },
    select: { holdExpiresAt: true },
    orderBy: { holdExpiresAt: 'asc' },
    take: 1,
  },
} satisfies Prisma.BookingInclude;

export type BookingSummaryRow = Prisma.BookingGetPayload<{
  include: typeof bookingSummaryInclude;
}>;

export type BookingWithDetails = Prisma.BookingGetPayload<{
  include: typeof bookingInclude;
}>;

/** `booking_item.nightly_prices`: the price of each night for one room, fixed at booking time (BR-09). */
export type NightlyPrices = { date: string; price: number }[];

/** A room of the stay with its room type, for `assignedRooms`. */
export interface AssignedRoom {
  id: string;
  roomNumber: string;
  roomTypeId: string;
}

/** Rooms over every item of a booking. */
export const roomsOf = (items: { numRooms: number }[]) =>
  items.reduce((n, i) => n + i.numRooms, 0);

const toItem = (i: BookingSummaryRow['items'][number]): BookingItem => ({
  roomType: { id: i.roomType.roomTypeId, name: i.roomType.name },
  rooms: i.numRooms,
  subtotal: toNumber(i.subtotal),
  nightlyPrices: i.nightlyPrices as NightlyPrices,
});

/** Builds the payment block for a PENDING booking; `null` once it is paid, expired or cancelled. */
export type PaymentDetails = (input: {
  amount: number;
  code: string;
  expiresAt: Date;
  /** The customer's wallet balance, read only for the customer: the hotel never sees it (`walletTopUp` stays null). */
  walletBalance?: number;
}) => BookingPayment;

export function toBookingSummary(b: BookingSummaryRow): BookingSummary {
  const invoice = b.invoice!;
  const checkIn = toCalendarDate(b.checkInDate);
  const checkOut = toCalendarDate(b.checkOutDate);
  const items = b.items.map(toItem);
  const rooms = roomsOf(b.items);
  return {
    id: b.bookingId,
    code: invoice.invoiceNumber,
    status: b.status,
    paymentStatus: invoice.paymentStatus,
    hotel: {
      id: b.hotel.hotelId,
      name: b.hotel.name,
      city: b.hotel.city,
      coverImageUrl: b.hotel.hotelImages[0]?.imageUrl ?? null,
    },
    items,
    roomType: items[0].roomType,
    checkIn,
    checkOut,
    nights: daysBetween(checkIn, checkOut),
    rooms,
    guests: b.numGuests ?? rooms,
    guestName: b.guestName,
    contactPhone: b.contactPhone,
    bookedBy: {
      name: b.customer.userAccount.fullName,
      phone: b.customer.userAccount.phone,
    },
    totalAmount: toNumber(b.totalAmount),
    createdAt: b.createdAt.toISOString(),
  };
}

/** Invoice statuses that come from a cancellation with money to refund. */
const REFUND_STATUSES = new Set([
  'REFUND_PENDING',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
]);

export function toBooking(
  b: BookingWithDetails,
  paymentDetails: PaymentDetails,
  history: BookingHistory,
  assignedRooms: AssignedRoom[],
  invoiceParts: InvoiceParts,
  guestHistory: Booking['guestHistory'] = null,
): Booking {
  const {
    cancelRequest,
    noRoomCancellation,
    rejection,
    changeRequest,
    lateCheckout,
  } = history;
  const invoice = b.invoice!;
  const summary = toBookingSummary(b);
  const totalAmount = summary.totalAmount;
  const holdExpiresAt =
    b.status === 'PENDING' ? (b.roomCalendars[0]?.holdExpiresAt ?? null) : null;

  const timeline = [{ at: b.createdAt, event: 'CREATED' }];
  // Bookings paid or expired before those events were recorded (O15) show them from their columns.
  const recorded = new Set(history.events.map((e) => e.event));
  if (invoice.paidAt && !recorded.has('PAID'))
    timeline.push({ at: invoice.paidAt, event: 'PAID' });
  if (b.status === 'EXPIRED' && !recorded.has('EXPIRED'))
    timeline.push({ at: b.updatedAt, event: 'EXPIRED' });
  timeline.push(...history.events);
  if (b.cancelledAt) timeline.push({ at: b.cancelledAt, event: 'CANCELLED' });
  timeline.sort((x, y) => x.at.getTime() - y.at.getTime());

  return {
    ...summary,
    arrivalTime: fromTime(b.arrivalTime),
    specialRequests: b.specialRequests,
    nightlyPrices: summary.items[0].nightlyPrices,
    cancellation: {
      freeUntil: b.freeCancelUntil?.toISOString() ?? null,
      feePercent: toNumber(b.cancelFeePercent),
    },
    holdExpiresAt: holdExpiresAt?.toISOString() ?? null,
    paidAt: invoice.paidAt?.toISOString() ?? null,
    invoice: toBookingInvoice(b, invoiceParts),
    addOns: b.addOns.map(toBookingAddOn),
    payment: holdExpiresAt
      ? paymentDetails({
          amount: totalAmount,
          code: invoice.invoiceNumber,
          expiresAt: holdExpiresAt,
        })
      : null,
    // The hotel's cancellation for no room comes last when there is one: it refunded everything.
    refund: noRoomCancellation
      ? { status: invoice.paymentStatus, amount: noRoomCancellation.refund }
      : cancelRequest && REFUND_STATUSES.has(invoice.paymentStatus)
        ? { status: invoice.paymentStatus, amount: cancelRequest.refund }
        : null,
    refundRejection:
      rejection && invoice.paymentStatus === 'PAID'
        ? { reason: rejection.reason, at: rejection.at.toISOString() }
        : null,
    cancelReason: noRoomCancellation?.reason ?? cancelRequest?.reason ?? null,
    guestHistory,
    noRoomCancellation: noRoomCancellation && {
      reason: noRoomCancellation.reason,
      refund: noRoomCancellation.refund,
      at: noRoomCancellation.at.toISOString(),
    },
    cancelledAt: b.cancelledAt?.toISOString() ?? null,
    assignedRooms,
    changeRequest: changeRequest && {
      status: changeRequest.status,
      changes: changeRequest.changes,
      requestedAt: changeRequest.requestedAt.toISOString(),
      decidedAt: changeRequest.decidedAt?.toISOString() ?? null,
      reason: changeRequest.reason,
    },
    lateCheckout,
    timeline: timeline.map((t) => ({ at: t.at.toISOString(), event: t.event })),
  };
}
