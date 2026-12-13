import { addOnsOf } from './booking-invoice';
import { addOnNotFound, AddOnsService } from '../add-ons/add-ons.service';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  Booking,
  BookingLookupQuery,
  CheckInInput,
  CheckOutInput,
  CheckOutQuote,
  AddBookingAddOnInput,
  RoomOption,
  Room,
  RoomOptions,
} from '@stayreco/shared';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { lockRoomTypes } from '../../common/db/locks';
import { ErrorCode } from '../../common/errors/error-code';
import {
  addDays,
  fromCalendarDate,
  toCalendarDate,
  todayInVietnam,
} from '../../common/http/calendar-date';
import {
  type HotelAccess,
  HotelAccessService,
  isUuid,
} from '../../common/hotel-access/hotel-access.service';
import type { Env } from '../../config/env';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { toNumber } from '../../common/http/decimal';
import { AuditAction } from '../audit/audit.service';
import {
  fromTime,
  lateCheckoutPolicyOf,
  lateCheckoutRowsSelect,
} from '../hotels/hotel.mapper';
import { toRoom } from '../rooms/room.mapper';
import { DEFAULT_CHECK_OUT_TIME } from '../stays/offer';
import { byRoomNumber } from '../rooms/rooms.service';
import { WalletLedger } from '../wallets/wallet-ledger';
import {
  assertCanLookUp,
  assertFrontDesk,
  bookingNotFound,
  bookingStatusConflict,
  hotelActor,
  refundDecisionPending,
} from './booking-access';
import {
  closePendingChange,
  type LateCheckoutRecord,
  loadBookingHistory,
  recordBookingEvent,
} from './booking-history';
import { type NightlyPrices, roomsOf } from './booking.mapper';
import { BookingsService } from './bookings.service';
import { LoyaltyService } from '../loyalty/loyalty.service';
import { chargeCommission } from './commission';
import { lateCheckout } from './late-checkout';
import { assignRooms, upgradesOf, upgradesWhenShort } from './room-assignment';
import { NoShowService } from './no-show.service';
import { verifyVoucher } from './voucher-token';

const roomNotFound = () =>
  new NotFoundException({
    code: ErrorCode.ROOM_NOT_FOUND,
    message: 'Room not found',
  });

const notAssignable = (message: string) =>
  new ConflictException({ code: ErrorCode.ROOM_NOT_ASSIGNABLE, message });

/** `SR-261022-0842` typed as `sr2610220842`, `SR 261022 0842`… */
const CODE = /^SR(\d{6})(\d{4})$/;

/** What check-in needs to know about the booking. */
const stayRowSelect = {
  bookingId: true,
  hotelId: true,
  customerId: true,
  status: true,
  checkInDate: true,
  checkOutDate: true,
  items: {
    select: { roomTypeId: true, numRooms: true, nightlyPrices: true },
  },
  invoice: { select: { paymentStatus: true, totalAmount: true } },
  addOns: { select: { payment: true, amount: true } },
  hotel: {
    select: {
      checkOutTime: true,
      hotelProperties: lateCheckoutRowsSelect,
    },
  },
} satisfies Prisma.BookingSelect;

type StayRow = Prisma.BookingGetPayload<{ select: typeof stayRowSelect }>;

/** Front-desk add-ons go on a paid stay that has not checked out: CONFIRMED and PAID, or CHECKED_IN. */
const addOnsOpenWhere = {
  OR: [
    { status: 'CHECKED_IN' },
    { status: 'CONFIRMED', invoice: { paymentStatus: 'PAID' } },
  ],
} satisfies Prisma.BookingWhereInput;

function assertAddOnsOpen(booking: StayRow) {
  const open =
    booking.status === 'CHECKED_IN' ||
    (booking.status === 'CONFIRMED' &&
      booking.invoice?.paymentStatus === 'PAID');
  if (!open) {
    throw bookingStatusConflict(
      'Add-ons can be added to a paid stay until check-out',
    );
  }
}

/**
 * The front desk (staff.md "Front desk", decisions O2–O9): finding the guest's booking by code or voucher QR, the
 * rooms it can be given, check-in, no-show, check-out and cleaned rooms. Room moves run under the room type lock that bookings and holds take, so a
 * room is never given to two stays for the same night (BR-10).
 */
@Injectable()
export class FrontDeskService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HotelAccessService,
    private readonly bookings: BookingsService,
    private readonly ledger: WalletLedger,
    private readonly loyalty: LoyaltyService,
    private readonly noShows: NoShowService,
    private readonly addOns: AddOnsService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** `access` was resolved by `HotelAccessRequired('member')`. Any status is returned (UC37). */
  async lookup(
    user: AuthUser,
    access: HotelAccess,
    query: BookingLookupQuery,
  ): Promise<Booking> {
    assertCanLookUp(access);
    const code = query.qrToken
      ? this.codeOfVoucher(query.qrToken)
      : normalizeCode(query.code!);
    const invoice = code
      ? await this.prisma.invoice.findFirst({
          where: {
            invoiceNumber: code,
            booking: { hotelId: access.hotelId },
          },
          select: { bookingId: true },
        })
      : null;
    if (!invoice) throw bookingNotFound();
    // Evidence that the guest stood at the desk: a dispute over a no-show reads it (money-rules §7.4).
    await this.prisma.auditLog.create({
      data: {
        action: AuditAction.BOOKING_LOOKED_UP,
        ...(access.role === 'STAFF'
          ? { hotelStaffId: user.accountId }
          : { hotelPartnerId: user.accountId }),
        entityType: 'booking',
        entityId: invoice.bookingId,
        newValue: JSON.stringify({ via: query.qrToken ? 'QR' : 'CODE' }),
      },
    });
    return this.bookings.findOne(user, invoice.bookingId);
  }

  /**
   * A booking check-in accepts now: the rooms it holds on the remaining nights, the other rooms of its types it could
   * move to, and the rooms of the types it may be upgraded to for free (decision 06/12), only for a booked type short
   * of rooms (decision 13/12).
   */
  async roomOptions(user: AuthUser, bookingId: string): Promise<RoomOptions> {
    const booking = await this.findForFrontDesk(user, bookingId);
    // Also keeps `nights` non-empty: with no night, every AVAILABLE room would look free.
    assertCheckInOpen(booking);
    const nights = remainingNights(booking);
    const booked = new Set(typesOf(booking));
    const ups = await this.upgradeTypes(this.prisma, booking);
    const [held, free] = await Promise.all([
      this.heldRooms(this.prisma, booking, nights),
      this.freeRooms(this.prisma, booking, nights, [
        ...booked,
        ...upgradeIds(ups),
      ]),
    ]);
    const heldIds = new Set(held.map((r) => r.id));
    const allowed = new Set(
      upgradeIds(
        upgradesWhenShort(ups, booking.items, usableRooms(held, free, booked)),
      ),
    );
    return {
      held,
      available: free.filter(
        (r) => booked.has(r.roomTypeId) && !heldIds.has(r.id),
      ),
      upgrades: free.filter((r) => allowed.has(r.roomTypeId)),
    };
  }

  /**
   * CONFIRMED and PAID, from the check-in date to the day before check-out (O2). The remaining nights move to the
   * chosen rooms (the held ones by default), which become OCCUPIED (O3). A chosen room may be of a type the booked one
   * is upgraded to for free (decision 06/12): the night keeps the booked price, and the audit row says which type
   * the guest was moved up from.
   */
  async checkIn(
    user: AuthUser,
    bookingId: string,
    input: CheckInInput,
  ): Promise<Booking> {
    const booking = await this.findForFrontDesk(user, bookingId);
    assertCheckInOpen(booking);
    const total = roomsOf(booking.items);
    if (input.roomIds && input.roomIds.length !== total) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Validation failed',
        details: [
          {
            field: 'roomIds',
            message: `the booking has ${total} rooms`,
          },
        ],
      });
    }

    await this.prisma.$transaction(async (tx) => {
      await lockRoomTypes(tx, typesOf(booking));
      // Read again under the lock: a cancellation or another check-in may have landed meanwhile.
      const current = await tx.booking.findUniqueOrThrow({
        where: { bookingId },
        select: stayRowSelect,
      });
      assertCheckInOpen(current);
      const nights = remainingNights(current);
      const booked = new Set(typesOf(current));
      const ups = await this.upgradeTypes(tx, current);
      const candidates = await this.freeRooms(tx, current, nights, [
        ...booked,
        ...upgradeIds(ups),
      ]);
      // A free upgrade only for a booked type short of rooms (decision 13/12).
      const held = await this.heldRooms(tx, current, nights);
      const upgrades = upgradesWhenShort(
        ups,
        current.items,
        usableRooms(held, candidates, booked),
      );
      const allowed = new Set([...booked, ...upgradeIds(upgrades)]);
      const free = candidates.filter((r) => allowed.has(r.roomTypeId));
      if (
        input.roomIds?.some(
          (id) =>
            !free.some((r) => r.id === id) &&
            candidates.some((r) => r.id === id),
        )
      ) {
        throw notAssignable(
          'An upgrade is only given when the booked room type has too few rooms',
        );
      }
      const chosen = input.roomIds
        ? input.roomIds.map((id) => free.find((r) => r.id === id))
        : await this.defaultRooms(tx, current, nights, free);
      if (chosen.some((r) => !r)) {
        throw notAssignable(
          'Every room must be of a booked room type or an upgrade of one, AVAILABLE and free on the remaining nights',
        );
      }
      const rooms = (chosen as RoomOption[]).sort((a, b) =>
        byRoomNumber(a.roomNumber, b.roomNumber),
      );
      // Each item gets as many rooms as it booked, of its type or an upgrade (BR-10, decision 06/12).
      const itemOf = assignRooms(current.items, rooms, upgrades);
      if (!itemOf) {
        throw notAssignable(
          'Each booked room type must get as many rooms as it booked, of its type or an upgrade',
        );
      }
      const roomIds = rooms.map((r) => r.id);
      const dates = nights.map(fromCalendarDate);
      const prices = current.items.map(
        (i) =>
          new Map(
            (i.nightlyPrices as NightlyPrices).map((n) => [n.date, n.price]),
          ),
      );

      await tx.roomCalendars.deleteMany({
        where: { bookingId, date: { in: dates } },
      });
      // Rows marked AVAILABLE carry nothing and would collide with the moved nights.
      await tx.roomCalendars.deleteMany({
        where: { roomId: { in: roomIds }, date: { in: dates } },
      });
      await tx.roomCalendars.createMany({
        data: rooms.flatMap((room) =>
          nights.map((date) => ({
            roomId: room.id,
            bookingId,
            date: fromCalendarDate(date),
            status: 'BOOKED' as const,
            priceOverride: prices[itemOf.get(room.id)!].get(date),
          })),
        ),
      });
      // Conditional, like the room lock: a room locked meanwhile is not given to the guest.
      const occupied = await tx.room.updateMany({
        where: { roomId: { in: roomIds }, status: 'AVAILABLE' },
        data: { status: 'OCCUPIED' },
      });
      if (occupied.count !== roomIds.length) {
        throw notAssignable('A chosen room is no longer AVAILABLE');
      }
      const now = new Date();
      // Conditional as well: the re-read above holds only against writers that take the room type lock.
      const checkedIn = await tx.booking.updateMany({
        where: {
          bookingId,
          status: 'CONFIRMED',
          invoice: { paymentStatus: 'PAID' },
        },
        data: { status: 'CHECKED_IN' },
      });
      if (!checkedIn.count)
        throw bookingStatusConflict('The booking changed meanwhile');
      await closePendingChange(tx, bookingId, now);
      await recordBookingEvent(tx, {
        action: AuditAction.BOOKING_CHECKED_IN,
        bookingId,
        actor: hotelActor(user),
        at: now,
        value: {
          rooms: rooms.map((r) => {
            const booked = current.items[itemOf.get(r.id)!].roomTypeId;
            return {
              id: r.id,
              roomNumber: r.roomNumber,
              ...(booked !== r.roomTypeId && { upgradedFrom: booked }),
            };
          }),
        },
      });
    });
    return this.bookings.findOne(user, bookingId);
  }

  /**
   * Only CONFIRMED and PAID, from the day after the check-in date (O4). The booking becomes NO_SHOW, the nights from
   * today on are released, the hotel keeps the payment and the commission is charged (O5).
   */
  async noShow(user: AuthUser, bookingId: string): Promise<Booking> {
    const booking = await this.findForFrontDesk(user, bookingId);
    assertNoShowAllowed(booking);
    await this.prisma.$transaction(async (tx) => {
      await lockRoomTypes(tx, typesOf(booking));
      const marked = await this.noShows.markIn(tx, bookingId, hotelActor(user));
      if (!marked) throw bookingStatusConflict('The booking changed meanwhile');
    });
    return this.bookings.findOne(user, bookingId);
  }

  /**
   * A service used during the stay, added by the front desk and collected there at check-out (FRONT_DESK): it is not
   * in the booking total and carries no commission. Any active add-on of the hotel, prebookable or not, while the
   * booking is paid and not yet checked out. Name and price are fixed on the line.
   */
  async addAddOn(
    user: AuthUser,
    bookingId: string,
    input: AddBookingAddOnInput,
  ): Promise<Booking> {
    const booking = await this.findForFrontDesk(user, bookingId);
    assertAddOnsOpen(booking);
    const {
      lines: [line],
    } = await this.addOns.price(booking.hotelId, [input], 'staff', 'body');
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      // The lock check-out takes, so a line is never added to a stay that has just been closed.
      await lockRoomTypes(tx, typesOf(booking));
      await this.assertStillOpen(tx, bookingId);
      const created = await tx.bookingAddOn.create({
        data: {
          bookingId,
          hotelAddOnId: line.hotelAddOnId,
          name: line.name,
          unitPrice: line.unitPrice,
          quantity: line.quantity,
          amount: line.amount,
          payment: 'FRONT_DESK',
          addedBy: user.accountId,
          createdAt: now,
        },
      });
      await recordBookingEvent(tx, {
        action: AuditAction.BOOKING_ADD_ON_ADDED,
        bookingId,
        actor: hotelActor(user),
        at: now,
        value: {
          lineId: created.bookingAddOnId,
          name: line.name,
          quantity: line.quantity,
          amount: line.amount.toNumber(),
        },
      });
    });
    return this.bookings.findOne(user, bookingId);
  }

  /** Takes back a FRONT_DESK line entered by mistake, before check-out. Prepaid lines were paid and stay. */
  async removeAddOn(
    user: AuthUser,
    bookingId: string,
    lineId: string,
  ): Promise<Booking> {
    const booking = await this.findForFrontDesk(user, bookingId);
    assertAddOnsOpen(booking);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await lockRoomTypes(tx, typesOf(booking));
      await this.assertStillOpen(tx, bookingId);
      const line = isUuid(lineId)
        ? await tx.bookingAddOn.findFirst({
            where: { bookingAddOnId: lineId, bookingId, payment: 'FRONT_DESK' },
          })
        : null;
      if (!line) throw addOnNotFound();
      await tx.bookingAddOn.delete({ where: { bookingAddOnId: lineId } });
      await recordBookingEvent(tx, {
        action: AuditAction.BOOKING_ADD_ON_REMOVED,
        bookingId,
        actor: hotelActor(user),
        at: now,
        value: {
          lineId,
          name: line.name,
          quantity: line.quantity,
          amount: line.amount.toNumber(),
        },
      });
    });
    return this.bookings.findOne(user, bookingId);
  }

  private async assertStillOpen(
    tx: Prisma.TransactionClient,
    bookingId: string,
  ) {
    const still = await tx.booking.count({
      where: { bookingId, ...addOnsOpenWhere },
    });
    if (!still) throw bookingStatusConflict('The booking changed meanwhile');
  }

  /** What checking out now means, for the check-out screen (UC39, L6): nights released, delay, late check-out fee. */
  async checkOutQuote(
    user: AuthUser,
    bookingId: string,
  ): Promise<CheckOutQuote> {
    const booking = await this.findForFrontDesk(user, bookingId);
    assertCheckedIn(booking);
    const late = lateCheckoutOf(booking);
    const released = remainingNights(booking);
    return {
      scheduledAt: late.scheduledAt.toISOString(),
      early: released.length > 0,
      releasedNights: released,
      minutesLate: late.minutesLate,
      lateFee: late.fee && {
        amount: toNumber(late.fee.amount),
        percent: late.fee.percent,
        nightPrice: toNumber(late.fee.nightPrice),
      },
      amountPaid: toNumber(booking.invoice!.totalAmount),
      addOnsDue: toNumber(addOnsOf(booking, 'FRONT_DESK')),
    };
  }

  /**
   * Only CHECKED_IN, early or late (O9). The booking becomes COMPLETED, the nights from today on are released
   * without refund, the rooms become CLEANING and the commission is charged (O6). A late check-out fee is computed
   * now and recorded, lowered when staff send `lateFee` (L4–L6); it is paid at the desk, so no wallet moves. The
   * conditional status change makes two check-outs at once charge the commission once.
   */
  async checkOut(
    user: AuthUser,
    bookingId: string,
    input: CheckOutInput = {},
  ): Promise<Booking> {
    const booking = await this.findForFrontDesk(user, bookingId);
    assertCheckedIn(booking);
    const now = new Date();
    const late = lateCheckoutOf(booking, now);
    const computedFee = late.fee ? toNumber(late.fee.amount) : 0;
    if (input.lateFee && input.lateFee.amount > computedFee) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Validation failed',
        details: [
          { field: 'lateFee.amount', message: `at most ${computedFee}` },
        ],
      });
    }
    const lateFee = late.late
      ? {
          minutesLate: late.minutesLate,
          computedFee,
          fee: input.lateFee?.amount ?? computedFee,
          reason: input.lateFee?.reason ?? null,
        }
      : null;

    await this.prisma.$transaction(async (tx) => {
      await lockRoomTypes(tx, typesOf(booking));
      const done = await this.completeStay(tx, booking, {
        actor: hotelActor(user),
        now,
        lateFee,
      });
      if (!done)
        throw bookingStatusConflict('The booking is no longer CHECKED_IN');
    });
    return this.bookings.findOne(user, bookingId);
  }

  /**
   * Stays still CHECKED_IN at 00:00 (Vietnam time) of the second day after their check-out date are checked out by the
   * system (decision 2026-12-11): a check-out dated 10/12 closes at 00:00 on 12/12, so the front desk has the whole
   * day after to check the guest out with the real time and late fee. Exactly as a check-out at the desk, except that
   * no late check-out fee is recorded: when the guest left is not known. Resolves to the bookings checked out.
   */
  async checkOutOverdue(now = new Date()): Promise<string[]> {
    const due = await this.prisma.booking.findMany({
      where: {
        status: 'CHECKED_IN',
        checkOutDate: {
          lte: fromCalendarDate(addDays(todayInVietnam(now), -2)),
        },
      },
      orderBy: { checkOutDate: 'asc' },
      select: stayRowSelect,
    });
    const done: string[] = [];
    for (const booking of due) {
      const closed = await this.prisma.$transaction(async (tx) => {
        await lockRoomTypes(tx, typesOf(booking));
        return this.completeStay(tx, booking, {
          actor: null,
          now,
          lateFee: null,
          automatic: true,
        });
      });
      if (closed) done.push(booking.bookingId);
    }
    return done;
  }

  /**
   * CHECKED_IN → COMPLETED, conditionally, so two check-outs at once (the desk and the job) charge the commission once:
   * the nights from today on are released, the rooms become CLEANING, the commission is charged and the points are
   * credited. Call under the room type lock. False when the booking is no longer CHECKED_IN.
   */
  private async completeStay(
    tx: Prisma.TransactionClient,
    booking: StayRow,
    event: {
      actor: Parameters<typeof recordBookingEvent>[1]['actor'];
      now: Date;
      lateFee: LateCheckoutRecord | null;
      automatic?: boolean;
    },
  ): Promise<boolean> {
    const { bookingId } = booking;
    const { now, lateFee } = event;
    const { count } = await tx.booking.updateMany({
      where: { bookingId, status: 'CHECKED_IN' },
      data: { status: 'COMPLETED' },
    });
    if (!count) return false;
    const released = remainingNights(booking, todayInVietnam(now));
    await tx.roomCalendars.deleteMany({
      where: { bookingId, date: { in: released.map(fromCalendarDate) } },
    });
    const { checkedInRooms } = await loadBookingHistory(tx, bookingId);
    await tx.room.updateMany({
      where: {
        roomId: { in: (checkedInRooms ?? []).map((r) => r.id) },
        status: 'OCCUPIED',
      },
      data: { status: 'CLEANING' },
    });
    const commission = await chargeCommission(tx, this.ledger, bookingId);
    // Loyalty points on what the stay was actually paid (BR-11): a discount lowers them too, because a customer
    // earns on money spent, and so does money given back during the stay (a dispute decided mid-stay). The
    // conditional status change above makes a second check-out credit them once.
    const { _sum: refunded } = await tx.walletTransaction.aggregate({
      where: { bookingId, type: 'REFUND', wallet: { ownerType: 'CUSTOMER' } },
      _sum: { amount: true },
    });
    const points = await this.loyalty.earn(tx, {
      customerId: booking.customerId,
      bookingId,
      hotelId: booking.hotelId,
      amountPaid: Prisma.Decimal.max(
        booking.invoice!.totalAmount.minus(refunded.amount ?? 0),
        0,
      ),
    });
    await recordBookingEvent(tx, {
      action: AuditAction.BOOKING_CHECKED_OUT,
      bookingId,
      actor: event.actor,
      at: now,
      value: {
        commission: commission.toNumber(),
        releasedNights: released,
        ...(points && { loyaltyPoints: points }),
        ...(lateFee && { lateFee }),
        ...(event.automatic && { automatic: true }),
      },
    });
    return true;
  }

  /** A room the guest has left: CLEANING → AVAILABLE. */
  async cleanRoom(user: AuthUser, roomId: string): Promise<Room> {
    const room = isUuid(roomId)
      ? await this.prisma.room.findUnique({
          where: { roomId },
          select: { roomType: { select: { hotelId: true } } },
        })
      : null;
    const access = await this.access.assertResource(
      user,
      room?.roomType.hotelId,
      'member',
      roomNotFound,
    );
    assertFrontDesk(access);
    const { count } = await this.prisma.room.updateMany({
      where: { roomId, status: 'CLEANING' },
      data: { status: 'AVAILABLE' },
    });
    if (!count) {
      throw new ConflictException({
        code: ErrorCode.ROOM_STATUS_CONFLICT,
        message: 'Only a room being cleaned can be marked cleaned',
      });
    }
    return toRoom(
      await this.prisma.room.findUniqueOrThrow({ where: { roomId } }),
    );
  }

  /** The held rooms when they cover every remaining night; otherwise staff pick the rooms. */
  private async defaultRooms(
    db: Prisma.TransactionClient,
    booking: StayRow,
    nights: string[],
    free: RoomOption[],
  ): Promise<(RoomOption | undefined)[]> {
    const held = await this.heldRooms(db, booking, nights);
    if (held.length !== roomsOf(booking.items)) {
      throw notAssignable(
        'The held rooms change during the stay; choose the rooms with roomIds',
      );
    }
    return held.map((r) => free.find((f) => f.id === r.id));
  }

  /** Rooms the booking has a night on among `nights`, with their status. */
  private async heldRooms(
    db: Prisma.TransactionClient,
    booking: StayRow,
    nights: string[],
  ): Promise<RoomOption[]> {
    const rooms = await db.room.findMany({
      where: {
        roomCalendars: {
          some: {
            bookingId: booking.bookingId,
            date: { in: nights.map(fromCalendarDate) },
          },
        },
      },
      select: {
        roomId: true,
        roomNumber: true,
        status: true,
        roomTypeId: true,
      },
    });
    return rooms.map(toOption).sort(compareOptions);
  }

  /** The types each booked type may be upgraded to (`upgradesOf`), among the hotel's room types. */
  private async upgradeTypes(
    db: Prisma.TransactionClient,
    booking: StayRow,
  ): Promise<Map<string, Set<string>>> {
    const types = await db.roomType.findMany({
      where: { hotelId: booking.hotelId },
      select: {
        roomTypeId: true,
        maxOccupancy: true,
        prices: {
          where: { ruleType: 'BASE', roomId: null },
          select: { pricePerNight: true },
        },
      },
    });
    return upgradesOf(
      typesOf(booking),
      types.map((t) => ({
        roomTypeId: t.roomTypeId,
        maxOccupancy: t.maxOccupancy,
        basePrice: t.prices[0]?.pricePerNight ?? null,
      })),
    );
  }

  /** AVAILABLE rooms of `types` (the booked ones by default) with no other stay, hold or closure on any of `nights`. */
  private async freeRooms(
    db: Prisma.TransactionClient,
    booking: StayRow,
    nights: string[],
    types = typesOf(booking),
  ): Promise<RoomOption[]> {
    const rooms = await db.room.findMany({
      where: {
        roomTypeId: { in: types },
        status: 'AVAILABLE',
        roomCalendars: {
          none: {
            date: { in: nights.map(fromCalendarDate) },
            status: { not: 'AVAILABLE' },
            OR: [
              { bookingId: null },
              { bookingId: { not: booking.bookingId } },
            ],
          },
        },
      },
      select: {
        roomId: true,
        roomNumber: true,
        status: true,
        roomTypeId: true,
      },
    });
    return rooms.map(toOption).sort(compareOptions);
  }

  /** Outsiders get BOOKING_NOT_FOUND; staff without FRONT_DESK get 403, a suspended owner PARTNER_SUSPENDED. */
  private async findForFrontDesk(
    user: AuthUser,
    bookingId: string,
  ): Promise<StayRow> {
    const booking = isUuid(bookingId)
      ? await this.prisma.booking.findUnique({
          where: { bookingId },
          select: stayRowSelect,
        })
      : null;
    const access = await this.access.assertResource(
      user,
      booking?.hotelId,
      'member',
      bookingNotFound,
    );
    assertFrontDesk(access);
    return booking!;
  }

  private codeOfVoucher(token: string) {
    const code = verifyVoucher(
      token,
      this.config.get('VOUCHER_SIGNING_SECRET', { infer: true }),
    );
    if (!code) {
      throw new BadRequestException({
        code: ErrorCode.VOUCHER_INVALID,
        message: 'Not a valid StayReco voucher',
      });
    }
    return code;
  }
}

/** `SR-YYMMDD-XXXX` from what was typed, or null when it cannot be a booking code. */
export function normalizeCode(typed: string): string | null {
  const match = CODE.exec(typed.toUpperCase().replace(/[^A-Z0-9]/g, ''));
  return match ? `SR-${match[1]}-${match[2]}` : null;
}

/** From today (or the check-in date when it is ahead) to the night before check-out. */
function remainingNights(booking: StayRow, today = todayInVietnam()) {
  const checkIn = toCalendarDate(booking.checkInDate);
  const checkOut = toCalendarDate(booking.checkOutDate);
  const nights: string[] = [];
  for (
    let d = checkIn > today ? checkIn : today;
    d < checkOut;
    d = addDays(d, 1)
  ) {
    nights.push(d);
  }
  return nights;
}

function assertCheckedIn(booking: StayRow) {
  if (booking.status !== 'CHECKED_IN') {
    throw bookingStatusConflict(
      `A ${booking.status} booking cannot be checked out`,
    );
  }
}

/** The delay and the fee of checking out `now`, under the hotel's current late check-out policy (L1–L3). */
function lateCheckoutOf(booking: StayRow, now = new Date()) {
  const hotel = booking.hotel;
  // The last night of every room, over the items.
  const lastNights = booking.items.reduce((sum, i) => {
    const nights = i.nightlyPrices as NightlyPrices;
    return sum + nights[nights.length - 1].price * i.numRooms;
  }, 0);
  return lateCheckout(
    {
      checkOut: toCalendarDate(booking.checkOutDate),
      checkOutTime: fromTime(hotel.checkOutTime) ?? DEFAULT_CHECK_OUT_TIME,
      lastNightPrice: lastNights,
      rooms: 1,
    },
    lateCheckoutPolicyOf(hotel.hotelProperties),
    now,
  );
}

/** CONFIRMED and PAID; a waiting refund request is for the owner to decide first (O2, O4). */
function assertConfirmedAndPaid(booking: StayRow, action: string) {
  if (booking.status !== 'CONFIRMED') {
    throw bookingStatusConflict(
      `A ${booking.status} booking cannot be ${action}`,
    );
  }
  const payment = booking.invoice!.paymentStatus;
  if (payment === 'REFUND_PENDING') throw refundDecisionPending();
  if (payment !== 'PAID') {
    throw bookingStatusConflict(
      `A booking with a ${payment} invoice cannot be ${action}`,
    );
  }
}

/** From the day after the check-in date (O4). */
function assertNoShowAllowed(booking: StayRow, today = todayInVietnam()) {
  assertConfirmedAndPaid(booking, 'marked as a no-show');
  const from = addDays(toCalendarDate(booking.checkInDate), 1);
  if (today < from) {
    throw new ConflictException({
      code: ErrorCode.NO_SHOW_NOT_ALLOWED,
      message: `A no-show can be marked from ${from}`,
    });
  }
}

function assertCheckInOpen(booking: StayRow, today = todayInVietnam()) {
  assertConfirmedAndPaid(booking, 'checked in');
  const checkIn = toCalendarDate(booking.checkInDate);
  const checkOut = toCalendarDate(booking.checkOutDate);
  if (today < checkIn || today >= checkOut) {
    throw new ConflictException({
      code: ErrorCode.CHECK_IN_NOT_OPEN,
      message: `Check-in is open from ${checkIn} to ${addDays(checkOut, -1)}`,
    });
  }
}

const toOption = (r: {
  roomId: string;
  roomNumber: string;
  status: RoomOption['status'];
  roomTypeId: string;
}): RoomOption => ({
  id: r.roomId,
  roomNumber: r.roomNumber,
  status: r.status,
  roomTypeId: r.roomTypeId,
});

const typesOf = (booking: StayRow) => booking.items.map((i) => i.roomTypeId);

/** The rooms of the booked types a stay could get: held or free, AVAILABLE or CLEANING (cleaned, it is given). */
const usableRooms = (
  held: RoomOption[],
  free: RoomOption[],
  booked: Set<string>,
) => {
  const byId = new Map(
    [...held, ...free]
      .filter(
        (r) =>
          booked.has(r.roomTypeId) &&
          (r.status === 'AVAILABLE' || r.status === 'CLEANING'),
      )
      .map((r) => [r.id, r]),
  );
  return [...byId.values()];
};

/** Every type some booked type may be upgraded to, booked ones excluded. */
const upgradeIds = (upgrades: Map<string, Set<string>>) => {
  const booked = new Set(upgrades.keys());
  return [...new Set([...upgrades.values()].flatMap((s) => [...s]))].filter(
    (id) => !booked.has(id),
  );
};

const compareOptions = (a: RoomOption, b: RoomOption) =>
  byRoomNumber(a.roomNumber, b.roomNumber);
