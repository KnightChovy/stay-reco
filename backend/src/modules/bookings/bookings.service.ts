import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  BOOKING_LIMITS,
  type Booking,
  type BookingSummary,
  type BookingVoucher,
  bookingItemsOf,
  type CreateBookingInput,
  type MyBookingsQuery,
} from '@stayreco/shared';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { escapeLike } from '../../common/db/like';
import { lockRoomType } from '../../common/db/locks';
import { ErrorCode } from '../../common/errors/error-code';
import { Paginated } from '../../common/http/api-response';
import {
  fromCalendarDate,
  toCalendarDate,
} from '../../common/http/calendar-date';
import { toNumber } from '../../common/http/decimal';
import {
  HotelAccessService,
  isUuid,
} from '../../common/hotel-access/hotel-access.service';
import type { Env } from '../../config/env';
import { type BookingStatus, Prisma } from '../../generated/prisma/client';
import { AlertDetectionService } from '../alerts/alert-detection.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AvailabilityService } from '../availability/availability.service';
import {
  cancellationPolicyOf,
  cancellationRowsSelect,
  fromTime,
  toTime,
} from '../hotels/hotel.mapper';
import { PriceEngine } from '../pricing/price-engine';
import { AuditAction } from '../audit/audit.service';
import { LoyaltyService } from '../loyalty/loyalty.service';
import { DiscountService } from '../promotions/discount.service';
import { discountRecord } from '../promotions/stay-discounts';
import {
  afterPoints,
  payable,
  StayDiscountService,
} from '../promotions/stay-discount.service';
import { roomTypeNotFound } from '../rooms/room-types.service';
import { byRoomNumber } from '../rooms/rooms.service';
import { bookableHotel, sellableRoomType } from '../stays/bookable';
import { assertBookableDates, freeCancellationUntil } from '../stays/offer';
import {
  CODE_ATTEMPTS,
  newBookingCode,
  retryOnUniqueClash,
} from './booking-code';
import {
  type AssignedRoom,
  bookingInclude,
  bookingItemsInclude,
  bookingSummaryInclude,
  type NightlyPrices,
  roomsOf,
  toBooking,
  toBookingSummary,
} from './booking.mapper';
import {
  bookingBlockedUntil,
  EXPIRED_HOLDS_LOOKBACK_MS,
} from './expired-holds';
import { guestHistoryAt } from './guest-history';
import { assertCanSeeBookings } from './booking-access';
import { loadBookingHistory, type StayRoom } from './booking-history';
import { loadInvoiceParts } from './booking-invoice';
import { AddOnsService } from '../add-ons/add-ons.service';
import { BookingLimitsService } from '../booking-limits/booking-limits.service';
import { HoldExpiryService } from './hold-expiry.service';
import { SepayPayment } from './sepay-payment';
import { signVoucher } from './voucher-token';

const bookingNotFound = () =>
  new NotFoundException({
    code: ErrorCode.BOOKING_NOT_FOUND,
    message: 'Booking not found',
  });

const validation = (field: string, message: string) =>
  new BadRequestException({
    code: ErrorCode.VALIDATION_ERROR,
    message: 'Validation failed',
    details: [{ field, message }],
  });

/**
 * Whether the customer may hold rooms now, so one account cannot keep a hotel's last rooms held for free. The customer
 * row is locked first (`FOR NO KEY UPDATE`, which still lets the new booking reference it), so two bookings of the same
 * customer racing cannot both pass the counts.
 * - Decision A2 (2026-12-09): not while blocked for letting holds expire unpaid (`bookingBlockedUntil`).
 * - Decision A1 (2026-12-09): at most `BOOKING_LIMITS.maxUnpaid` bookings waiting for payment. A hold already over
 *   counts no more, even before the expiry job has run.
 */
async function assertMayHold(
  tx: Prisma.TransactionClient,
  customerId: string,
  now: Date,
) {
  await tx.$queryRaw`SELECT 1 FROM customer WHERE customer_id = ${customerId}::uuid FOR NO KEY UPDATE`;
  const expired = await tx.booking.findMany({
    where: {
      customerId,
      status: 'EXPIRED',
      createdAt: { gte: new Date(now.getTime() - EXPIRED_HOLDS_LOOKBACK_MS) },
    },
    select: { createdAt: true },
  });
  const blockedUntil = bookingBlockedUntil(
    expired.map((b) => b.createdAt),
    now,
  );
  if (blockedUntil) {
    throw new ConflictException({
      code: ErrorCode.TOO_MANY_EXPIRED_HOLDS,
      message: `${BOOKING_LIMITS.expiredHoldsToBlock} holds expired unpaid within ${BOOKING_LIMITS.expiredHoldsWindowHours} hours`,
      details: [{ field: 'retryAt', message: blockedUntil.toISOString() }],
    });
  }

  const unpaid = await tx.booking.findMany({
    where: {
      customerId,
      status: 'PENDING',
      roomCalendars: { some: { status: 'HELD', holdExpiresAt: { gt: now } } },
    },
    orderBy: { createdAt: 'asc' },
    select: { invoice: { select: { invoiceNumber: true } } },
  });
  if (unpaid.length < BOOKING_LIMITS.maxUnpaid) return;
  throw new ConflictException({
    code: ErrorCode.UNPAID_BOOKINGS_LIMIT,
    message: `At most ${BOOKING_LIMITS.maxUnpaid} bookings may wait for payment at once`,
    details: unpaid.map((b) => ({
      field: 'bookings',
      message: b.invoice?.invoiceNumber ?? '',
    })),
  });
}

/** My trips tabs (customer.md): no-shows are past stays, expired holds count as cancelled. */
const TAB_STATUSES: Record<MyBookingsQuery['tab'], BookingStatus[]> = {
  upcoming: ['PENDING', 'CONFIRMED'],
  staying: ['CHECKED_IN'],
  completed: ['COMPLETED', 'NO_SHOW'],
  cancelled: ['CANCELLED', 'EXPIRED'],
};

/** A voucher is shown from payment until the guest has checked in (customer.md, "Voucher"). */
const VOUCHER_STATUSES: BookingStatus[] = ['CONFIRMED', 'CHECKED_IN'];

/**
 * Booking with a 15-minute hold (UC18, UC20, customer.md "Bookings"). The stay is priced again and the rooms are held
 * under the room type lock, so two customers can never hold the same room for the same night (BR-02, BR-03).
 */
@Injectable()
export class BookingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HotelAccessService,
    private readonly availability: AvailabilityService,
    private readonly engine: PriceEngine,
    private readonly holds: HoldExpiryService,
    private readonly sepay: SepayPayment,
    private readonly discounts: DiscountService,
    private readonly stayDiscount: StayDiscountService,
    private readonly loyalty: LoyaltyService,
    private readonly addOns: AddOnsService,
    private readonly config: ConfigService<Env, true>,
    private readonly alerts: AlertDetectionService,
    private readonly limits: BookingLimitsService,
  ) {}

  async create(user: AuthUser, input: CreateBookingInput): Promise<Booking> {
    const { checkIn, checkOut, guests } = input;
    const requested = bookingItemsOf(input);
    assertBookableDates(checkIn);
    await this.limits.assertStay(
      {
        checkIn,
        checkOut,
        guests,
        rooms: requested.reduce((n, i) => n + i.rooms, 0),
        items: requested.length,
      },
      input.items ? 'items' : 'rooms',
    );
    const ids = requested.map((i) => i.roomTypeId);
    const roomTypes = await this.prisma.roomType.findMany({
      where: {
        roomTypeId: { in: ids },
        ...sellableRoomType,
        hotel: bookableHotel,
      },
      select: {
        roomTypeId: true,
        maxOccupancy: true,
        hotelId: true,
        hotel: {
          select: {
            checkInTime: true,
            hotelProperties: cancellationRowsSelect,
            hotelPartner: { select: { commissionRate: true } },
          },
        },
      },
    });
    // Every room type sellable, all of one hotel (docs/design/booking-items.md §3).
    const hotelIds = new Set(roomTypes.map((r) => r.hotelId));
    if (roomTypes.length !== ids.length || hotelIds.size !== 1) {
      throw roomTypeNotFound();
    }
    const byId = new Map(roomTypes.map((r) => [r.roomTypeId, r]));
    const { hotelId, hotel } = roomTypes[0];
    const capacity = requested.reduce(
      (n, i) => n + i.rooms * byId.get(i.roomTypeId)!.maxOccupancy,
      0,
    );
    if (guests > capacity) {
      throw validation(
        'guests',
        `at most ${capacity} guests in the rooms of this booking`,
      );
    }

    // Priced before the hold: the rules do not depend on availability, and BR-09 fixes the result on the booking.
    const quotes = await this.engine.quote(ids, checkIn, checkOut);
    const items = requested.map((item, index) => {
      const quote = quotes.get(item.roomTypeId)!;
      return {
        ...item,
        index,
        quote,
        subtotal: quote.total.times(item.rooms),
        nightlyPrices: quote.nights.map((n) => ({
          date: n.date,
          price: toNumber(n.price),
        })) satisfies NightlyPrices,
      };
    });
    // The stay subtotal adds up every room type of the booking; the discounts and the points come off that
    // sum, not off one room type (money-rules §2.1).
    const subtotal = items.reduce(
      (sum, i) => sum.plus(i.subtotal),
      new Prisma.Decimal(0),
    );
    // A promotion or the typed code comes off the stay, never both (BR-06, money-rules §2.1).
    // The promotion, then the code on what the promotion left (BR-06, money-rules §2.1).
    const discounts = await this.discounts.forStay(
      user.accountId,
      hotelId,
      subtotal,
      input.code,
    );
    const afterDiscount = payable(subtotal, discounts);
    // Points are the last subtraction (money-rules §2.1), taken off what the discounts left.
    const points = await this.stayDiscount.points(
      user.accountId,
      hotelId,
      afterDiscount,
      input.pointsToUse,
    );
    // Prepaid add-ons ride on the same transfer but are never discounted: the campaign and the points are on the room.
    const addOns = await this.addOns.price(hotelId, input.addOns, 'customer');
    const total = afterPoints(afterDiscount, points).plus(addOns.total);
    if (!total.equals(input.expectedTotal)) {
      throw new ConflictException({
        code: ErrorCode.BOOKING_PRICE_CHANGED,
        message: 'The total of the stay has changed',
        details: [{ field: 'expectedTotal', message: total.toString() }],
      });
    }

    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + BOOKING_LIMITS.holdMinutes * 60_000,
    );
    const policy = cancellationPolicyOf(hotel.hotelProperties);

    const bookingId = await retryOnUniqueClash(() =>
      this.prisma.$transaction(async (tx) => {
        await assertMayHold(tx, user.accountId, now);
        // Locks in id order, so two bookings of the same room types never wait on each other.
        for (const id of [...ids].sort()) {
          await lockRoomType(tx, id);
          await this.holds.expireDue(id, tx);
        }
        const picks: {
          item: (typeof items)[number];
          picked: Map<string, string[]>;
        }[] = [];
        for (const item of items) {
          const picked = await this.availability.pickRooms(
            tx,
            item.roomTypeId,
            checkIn,
            checkOut,
            item.rooms,
          );
          if (!picked) {
            throw new ConflictException({
              code: ErrorCode.ROOM_SOLD_OUT,
              message: 'Not enough rooms left for every night of the stay',
              details: [
                {
                  field: `items.${item.index}.rooms`,
                  message: 'not enough rooms of this type',
                },
              ],
            });
          }
          picks.push({ item, picked });
        }

        // Taken inside the booking's transaction: two bookings racing for one code, or for a campaign's last use,
        // cannot both win. The loser is told the price changed rather than quietly paying more than it agreed to.
        if (!(await this.discounts.consume(tx, discounts))) {
          throw new ConflictException({
            code: ErrorCode.BOOKING_PRICE_CHANGED,
            message: 'The discount is no longer available',
            details: [{ field: 'expectedTotal', message: subtotal.toString() }],
          });
        }

        const recommendation = input.recommendationId
          ? (
              await tx.$queryRaw<{ id: string }[]>`
              SELECT r.recommendation_id AS id
              FROM recommendation r JOIN model_run m USING (model_run_id)
              WHERE r.recommendation_id = ${input.recommendationId}::uuid
                AND r.customer_id = ${user.accountId}::uuid AND r.hotel_id = ${hotelId}::uuid
                AND m.status = 'COMPLETED'
              FOR KEY SHARE OF r
            `
            )[0]
          : undefined;
        const booking = await tx.booking.create({
          data: {
            customerId: user.accountId,
            hotelId,
            recommendationId: recommendation?.id,
            loyaltyProgramId: points?.pointsUsed ? points.programId : null,
            // The promotion that applied by itself, else the voucher's campaign; the voucher on its own column.
            promotionId:
              (discounts.promotion ?? discounts.voucher)?.promotionId ?? null,
            voucherId: discounts.voucher?.voucherId ?? null,
            checkInDate: fromCalendarDate(checkIn),
            checkOutDate: fromCalendarDate(checkOut),
            numGuests: guests,
            totalAmount: total,
            status: 'PENDING',
            guestName: input.guestName,
            contactPhone: input.contactPhone,
            arrivalTime: toTime(input.arrivalTime) ?? null,
            specialRequests: input.specialRequests,
            freeCancelUntil: freeCancellationUntil(
              policy,
              checkIn,
              fromTime(hotel.checkInTime),
              now,
            ),
            cancelFeePercent: policy.feePercent,
            commissionRate: hotel.hotelPartner.commissionRate,
            items: {
              create: items.map((i) => ({
                roomTypeId: i.roomTypeId,
                numRooms: i.rooms,
                nightlyPrices: i.nightlyPrices,
                subtotal: i.subtotal,
              })),
            },
            addOns: {
              create: addOns.lines.map((l) => ({
                hotelAddOnId: l.hotelAddOnId,
                name: l.name,
                unitPrice: l.unitPrice,
                quantity: l.quantity,
                amount: l.amount,
                payment: 'PREPAID' as const,
              })),
            },
          },
          select: { bookingId: true },
        });
        // Spent after the booking exists, so the movement can name it, but still inside the same transaction: two
        // bookings racing for the same points cannot both win, and the loser is told its price changed rather than
        // quietly paying the total without them.
        if (
          points?.pointsUsed &&
          !(await this.loyalty.spend(
            tx,
            user.accountId,
            booking.bookingId,
            points.pointsUsed,
          ))
        ) {
          throw new ConflictException({
            code: ErrorCode.BOOKING_PRICE_CHANGED,
            message: 'The points are no longer available',
            details: [
              {
                field: 'expectedTotal',
                message: afterDiscount.plus(addOns.total).toString(),
              },
            ],
          });
        }

        await tx.invoice.create({
          data: {
            bookingId: booking.bookingId,
            invoiceNumber: await this.unusedCode(tx, now),
            subtotal: subtotal.plus(addOns.total),
            taxAmount: 0,
            discountAmount: discounts.amount.plus(points?.amount ?? 0),
            totalAmount: total,
            paymentMethod: 'SEPAY',
          },
        });

        const held = picks.flatMap(({ item, picked }) => {
          const nightPrice = new Map(
            item.quote.nights.map((n) => [n.date, n.price]),
          );
          return [...picked].flatMap(([date, roomIds]) =>
            roomIds.map((roomId) => ({
              roomId,
              date: fromCalendarDate(date),
              bookingId: booking.bookingId,
              status: 'HELD' as const,
              holdExpiresAt: expiresAt,
              priceOverride: nightPrice.get(date),
            })),
          );
        });
        // Rows marked AVAILABLE carry nothing and would collide with the hold.
        await tx.roomCalendars.deleteMany({
          where: {
            status: 'AVAILABLE',
            roomId: { in: [...new Set(held.map((h) => h.roomId))] },
            date: {
              gte: fromCalendarDate(checkIn),
              lt: fromCalendarDate(checkOut),
            },
          },
        });
        await tx.roomCalendars.createMany({ data: held });
        // What each discount took, kept with the booking: the invoice holds only their sum with the points, and the
        // commission pays back the platform's part as given, whatever a campaign's terms become later.
        if (discounts.promotion || discounts.voucher) {
          await tx.auditLog.create({
            data: {
              action: AuditAction.BOOKING_DISCOUNT_APPLIED,
              customerId: user.accountId,
              entityType: 'booking',
              entityId: booking.bookingId,
              newValue: JSON.stringify(
                discountRecord(booking.bookingId, discounts),
              ),
              createdAt: now,
            },
          });
        }
        return booking.bookingId;
      }),
    );
    // Many bookings by one account at the hotel in a short time (3.8.5).
    await this.alerts.afterBooking(bookingId);
    return this.load(bookingId);
  }

  /** The customer who booked, the hotel owner (also while suspended), or staff with BOOKING, REFUND or FRONT_DESK. */
  async findOne(user: AuthUser, bookingId: string): Promise<Booking> {
    const booking = isUuid(bookingId)
      ? await this.prisma.booking.findUnique({
          where: { bookingId },
          select: {
            customerId: true,
            hotelId: true,
          },
        })
      : null;
    if (!booking) throw bookingNotFound();

    if (user.role === 'CUSTOMER') {
      if (booking.customerId !== user.accountId) throw bookingNotFound();
    } else {
      const access = await this.access.assertResource(
        user,
        booking.hotelId,
        'member',
        bookingNotFound,
      );
      assertCanSeeBookings(access);
    }
    return this.load(bookingId, user.role !== 'CUSTOMER');
  }

  /** The signed-in customer's bookings for one tab of My trips, newest first. */
  async listMine(
    user: AuthUser,
    query: MyBookingsQuery,
  ): Promise<Paginated<BookingSummary>> {
    const where = {
      customerId: user.accountId,
      status: { in: TAB_STATUSES[query.tab] },
      invoice: query.search
        ? {
            invoiceNumber: {
              contains: escapeLike(query.search),
              mode: 'insensitive',
            },
          }
        : undefined,
    } satisfies Prisma.BookingWhereInput;
    const [rows, total] = await Promise.all([
      this.prisma.booking.findMany({
        where,
        include: bookingSummaryInclude,
        orderBy: [{ createdAt: 'desc' }, { bookingId: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.booking.count({ where }),
    ]);
    return Paginated.of(rows.map(toBookingSummary), { ...query, total });
  }

  /** For the customer who booked, while the booking is CONFIRMED or CHECKED_IN (UC23). */
  async voucher(user: AuthUser, bookingId: string): Promise<BookingVoucher> {
    const booking = isUuid(bookingId)
      ? await this.prisma.booking.findFirst({
          where: { bookingId, customerId: user.accountId },
          include: {
            invoice: true,
            hotel: { select: { name: true } },
            items: bookingItemsInclude,
          },
        })
      : null;
    if (!booking) throw bookingNotFound();
    if (!VOUCHER_STATUSES.includes(booking.status)) {
      throw new ConflictException({
        code: ErrorCode.BOOKING_STATUS_CONFLICT,
        message: `A ${booking.status} booking has no voucher`,
      });
    }
    const code = booking.invoice!.invoiceNumber;
    const rooms = roomsOf(booking.items);
    return {
      code,
      hotelName: booking.hotel.name,
      items: booking.items.map((i) => ({
        roomTypeName: i.roomType.name,
        rooms: i.numRooms,
      })),
      roomTypeName: booking.items[0].roomType.name,
      checkIn: toCalendarDate(booking.checkInDate),
      checkOut: toCalendarDate(booking.checkOutDate),
      rooms,
      guests: booking.numGuests ?? rooms,
      guestName: booking.guestName,
      amountPaid: toNumber(booking.invoice!.totalAmount),
      qrToken: signVoucher(
        code,
        this.config.get('VOUCHER_SIGNING_SECRET', { infer: true }),
      ),
    };
  }

  /**
   * The customer sees the rooms once checked in; the hotel also sees the rooms held before (customer.md,
   * `assignedRooms`).
   */
  private async load(bookingId: string, forHotel = false): Promise<Booking> {
    const [booking, history] = await Promise.all([
      this.prisma.booking.findUniqueOrThrow({
        where: { bookingId },
        include: bookingInclude,
      }),
      loadBookingHistory(this.prisma, bookingId),
    ]);
    const invoiceParts = await loadInvoiceParts(this.prisma, booking);
    const rooms = history.checkedInRooms
      ? await this.withRoomTypes(history.checkedInRooms)
      : forHotel
        ? await this.heldRooms(bookingId)
        : [];
    // While it waits for payment, the customer is shown how to top up a wallet that is short (W4).
    const wallet =
      !forHotel && booking.status === 'PENDING'
        ? await this.prisma.wallet.findUnique({
            where: { customerId: booking.customerId },
            select: { balanceAvailable: true },
          })
        : null;
    const walletBalance = wallet ? toNumber(wallet.balanceAvailable) : 0;
    const guestHistory = forHotel
      ? await guestHistoryAt(this.prisma, booking)
      : null;
    return toBooking(
      booking,
      (input) => this.sepay.details({ ...input, walletBalance }),
      history,
      rooms,
      invoiceParts,
      guestHistory,
    );
  }

  /** Every room the booking has a night on, in room number order. */
  private async heldRooms(bookingId: string): Promise<AssignedRoom[]> {
    const rooms = await this.prisma.room.findMany({
      where: { roomCalendars: { some: { bookingId } } },
      select: { roomId: true, roomNumber: true, roomTypeId: true },
    });
    return rooms
      .map((r) => ({
        id: r.roomId,
        roomNumber: r.roomNumber,
        roomTypeId: r.roomTypeId,
      }))
      .sort((a, b) => byRoomNumber(a.roomNumber, b.roomNumber));
  }

  /** The check-in audit entry keeps the room numbers; the type comes from the room. */
  private async withRoomTypes(rooms: StayRoom[]): Promise<AssignedRoom[]> {
    const types = new Map(
      (
        await this.prisma.room.findMany({
          where: { roomId: { in: rooms.map((r) => r.id) } },
          select: { roomId: true, roomTypeId: true },
        })
      ).map((r) => [r.roomId, r.roomTypeId]),
    );
    // Only the response fields: the audit row may also say which type the guest was upgraded from.
    return rooms.map((r) => ({
      id: r.id,
      roomNumber: r.roomNumber,
      roomTypeId: types.get(r.id)!,
    }));
  }

  private async unusedCode(tx: Prisma.TransactionClient, now: Date) {
    for (let i = 0; i < CODE_ATTEMPTS; i++) {
      const code = newBookingCode(now);
      const taken = await tx.invoice.count({ where: { invoiceNumber: code } });
      if (!taken) return code;
    }
    throw new Error('Could not find a free booking code');
  }
}
