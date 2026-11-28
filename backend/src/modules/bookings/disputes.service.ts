import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  DISPUTE_LIMITS,
  type BookingDispute,
  type DisputeFacts,
  type DisputeListQuery,
  type OpenDisputeInput,
  type ResolveDisputeInput,
  type RespondDisputeInput,
} from '@stayreco/shared';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { ErrorCode } from '../../common/errors/error-code';
import {
  addDays,
  toCalendarDate,
  todayInVietnam,
} from '../../common/http/calendar-date';
import { Paginated } from '../../common/http/api-response';
import { pageArgs } from '../../common/http/pagination';
import {
  HotelAccessService,
  isUuid,
} from '../../common/hotel-access/hotel-access.service';
import type { RequestMeta } from '../../common/decorators/request-meta.decorator';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditAction } from '../audit/audit.service';
import { LoyaltyService } from '../loyalty/loyalty.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CASE_ENTITY } from '../platform/compliance-events';
import { DiscountService } from '../promotions/discount.service';
import { WalletLedger } from '../wallets/wallet-ledger';
import { bookingNotFound } from './booking-access';
import { closePendingChange, loadBookingHistory } from './booking-history';

const ENTITY = 'booking_dispute';

/** A hotel that has not answered after this long lets the customer's account stand (whoever holds the records proves). */
const SILENT_HOURS = 48;

const at = (date: Date) =>
  date.toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
const vnd = (n: number) => `${n.toLocaleString('vi-VN')} đ`;

type Fact = DisputeFacts['lines'][number];

const DISPUTE_STATUSES_OF_BOOKING = [
  'CONFIRMED',
  'CHECKED_IN',
  'COMPLETED',
  'NO_SHOW',
] as const;

const notAllowed = (message: string) =>
  new ConflictException({ code: ErrorCode.DISPUTE_NOT_ALLOWED, message });
const disputeNotFound = () =>
  new NotFoundException({
    code: ErrorCode.DISPUTE_NOT_FOUND,
    message: 'Dispute not found',
  });
const statusConflict = (message: string) =>
  new ConflictException({ code: ErrorCode.DISPUTE_STATUS_CONFLICT, message });

const disputeInclude = {
  booking: {
    select: {
      bookingId: true,
      customerId: true,
      hotelId: true,
      guestName: true,
      status: true,
      checkInDate: true,
      checkOutDate: true,
      totalAmount: true,
      hotel: { select: { name: true, hotelPartnerId: true } },
      invoice: { select: { invoiceNumber: true } },
    },
  },
} satisfies Prisma.BookingDisputeInclude;
type DisputeRow = Prisma.BookingDisputeGetPayload<{
  include: typeof disputeInclude;
}>;

/** A lost NO_ROOM is the overbooking case; the others are a refund or a record kept wrongly. */
const SEVERITY_OF = {
  NO_ROOM: 'HIGH',
  WRONG_NO_SHOW: 'MEDIUM',
  REFUND_REFUSED: 'MEDIUM',
  OTHER: 'LOW',
} as const;

const REASON_LABEL = {
  NO_ROOM: 'Tới nơi không có phòng',
  WRONG_NO_SHOW: 'Bị ghi không đến dù đã tới',
  REFUND_REFUSED: 'Bị từ chối hoàn tiền không đúng',
  OTHER: 'Sự cố khác',
} as const;

/**
 * Booking disputes (money-rules §7.4): the customer's way to the platform when the hotel did wrong - no room on
 * arrival (overbooking, rooms that do not exist), a no-show marked on a guest who came, a refund refused without a
 * BR-20 reason. One per booking, open until a platform manager decides it.
 *
 * While a dispute is OPEN the booking is not settled (`SettlementService`), so its money stays in the hotel's pending
 * balance where the platform can give it back. A decision for the customer refunds from the hotel wallet: first what
 * the booking still holds in pending, then the available balance, which may go below zero. A hotel below zero cannot
 * withdraw until later stays bring it back up, the way the big platforms take it from the next payout.
 */
@Injectable()
export class DisputesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HotelAccessService,
    private readonly ledger: WalletLedger,
    private readonly notifications: NotificationsService,
    private readonly discounts: DiscountService,
    private readonly loyalty: LoyaltyService,
  ) {}

  /** The customer of the booking opens it (one per booking). */
  async open(
    user: AuthUser,
    bookingId: string,
    input: OpenDisputeInput,
    meta: RequestMeta = {},
    now = new Date(),
  ): Promise<BookingDispute> {
    const booking = isUuid(bookingId)
      ? await this.prisma.booking.findUnique({
          where: { bookingId },
          select: {
            customerId: true,
            status: true,
            checkInDate: true,
            checkOutDate: true,
            hotel: { select: { name: true, hotelPartnerId: true } },
            invoice: { select: { paymentStatus: true, invoiceNumber: true } },
            dispute: { select: { disputeId: true } },
          },
        })
      : null;
    if (!booking || booking.customerId !== user.accountId) {
      throw bookingNotFound();
    }
    if (booking.dispute) {
      throw new ConflictException({
        code: ErrorCode.DISPUTE_EXISTS,
        message: 'This booking already has a dispute',
      });
    }
    await this.assertDisputable(bookingId, booking, now);

    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.bookingDispute.create({
        data: {
          bookingId,
          reason: input.reason,
          description: input.description,
        },
        select: { disputeId: true },
      });
      await tx.auditLog.create({
        data: {
          action: AuditAction.DISPUTE_OPENED,
          customerId: user.accountId,
          entityType: ENTITY,
          entityId: row.disputeId,
          newValue: JSON.stringify({ bookingId, reason: input.reason }),
          ipAddress: meta.ip,
        },
      });
      return row;
    });

    const code = booking.invoice!.invoiceNumber;
    await this.notifications.create({
      userAccountId: booking.hotel.hotelPartnerId,
      type: 'ALERT',
      title: `Khách báo sự cố đơn ${code}`,
      message: `${REASON_LABEL[input.reason]}. Tiền của đơn được giữ lại tới khi StayReco phân xử; hãy gửi phần giải trình của khách sạn.`,
      link: `/partner/bookings?booking=${bookingId}`,
    });
    return this.toDispute(await this.load(created.disputeId));
  }

  /** The hotel's side: the owner or staff with REFUND, once, while the dispute is open. */
  async respond(
    user: AuthUser,
    bookingId: string,
    input: RespondDisputeInput,
    meta: RequestMeta = {},
  ): Promise<BookingDispute> {
    const dispute = await this.forHotel(user, bookingId);
    const access = await this.access.assertResource(
      user,
      dispute.booking.hotelId,
      'member',
      bookingNotFound,
    );
    if (access.role === 'STAFF' && !access.permissions.includes('REFUND')) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Only the owner or staff with REFUND answer a dispute',
      });
    }
    const { count } = await this.prisma.$transaction(async (tx) => {
      const result = await tx.bookingDispute.updateMany({
        where: {
          disputeId: dispute.disputeId,
          status: 'OPEN',
          hotelResponse: null,
        },
        data: { hotelResponse: input.response, hotelRespondedAt: new Date() },
      });
      if (result.count) {
        await tx.auditLog.create({
          data: {
            action: AuditAction.DISPUTE_RESPONDED,
            ...(access.role === 'STAFF'
              ? { hotelStaffId: user.accountId }
              : { hotelPartnerId: user.accountId }),
            entityType: ENTITY,
            entityId: dispute.disputeId,
            newValue: JSON.stringify({ bookingId }),
            ipAddress: meta.ip,
          },
        });
      }
      return result;
    });
    if (!count) {
      throw statusConflict('The dispute is decided or already answered');
    }
    return this.toDispute(await this.load(dispute.disputeId));
  }

  /** The dispute of a booking, for its customer, a member of its hotel, or a platform manager. */
  async ofBooking(user: AuthUser, bookingId: string): Promise<BookingDispute> {
    const row = isUuid(bookingId)
      ? await this.prisma.bookingDispute.findUnique({
          where: { bookingId },
          include: disputeInclude,
        })
      : null;
    if (user.role === 'PLATFORM_MANAGER') {
      if (!row) throw disputeNotFound();
      return this.toDispute(row, true);
    }
    if (user.role === 'CUSTOMER') {
      const booking = isUuid(bookingId)
        ? await this.prisma.booking.findUnique({
            where: { bookingId },
            select: { customerId: true },
          })
        : null;
      if (!booking || booking.customerId !== user.accountId) {
        throw bookingNotFound();
      }
      if (!row) throw disputeNotFound();
      return this.toDispute(row);
    }
    return this.toDispute(await this.forHotel(user, bookingId));
  }

  /** The platform's queue: OPEN by default, oldest first; decided ones newest first. */
  async list(query: DisputeListQuery): Promise<Paginated<BookingDispute>> {
    const where = {
      status: query.status,
    } satisfies Prisma.BookingDisputeWhereInput;
    const [rows, total] = await Promise.all([
      this.prisma.bookingDispute.findMany({
        where,
        include: disputeInclude,
        orderBy:
          query.status === 'OPEN'
            ? [{ createdAt: 'asc' }, { disputeId: 'asc' }]
            : [{ resolvedAt: 'desc' }, { disputeId: 'asc' }],
        ...pageArgs(query),
      }),
      this.prisma.bookingDispute.count({ where }),
    ]);
    const disputes = await Promise.all(
      rows.map((r) => this.toDispute(r, true)),
    );
    return Paginated.of(disputes, { ...query, total });
  }

  /**
   * A platform manager decides. For the customer: the refund leaves the hotel wallet (pending first, then available)
   * for the customer wallet's available balance, the invoice becomes REFUNDED or PARTIALLY_REFUNDED, a booking still
   * CONFIRMED is cancelled with its nights released, and a compliance case is opened on the partner. For the hotel:
   * nothing moves. Either way the booking can be settled again.
   */
  async resolve(
    user: AuthUser,
    disputeId: string,
    input: ResolveDisputeInput,
    meta: RequestMeta = {},
    now = new Date(),
  ): Promise<BookingDispute> {
    if (!isUuid(disputeId)) throw disputeNotFound();
    const dispute = await this.load(disputeId);
    const { booking } = dispute;

    await this.prisma.$transaction(async (tx) => {
      // Conditional on OPEN: two managers deciding at once apply once.
      const { count } = await tx.bookingDispute.updateMany({
        where: { disputeId, status: 'OPEN' },
        data: {
          status:
            input.decision === 'CUSTOMER'
              ? 'RESOLVED_FOR_CUSTOMER'
              : 'RESOLVED_FOR_HOTEL',
          refundAmount:
            input.decision === 'CUSTOMER' ? input.refundAmount! : null,
          resolutionNote: input.note,
          resolvedById: user.accountId,
          resolvedAt: now,
        },
      });
      if (!count) throw statusConflict('The dispute is already decided');

      if (input.decision === 'CUSTOMER') {
        await this.refundForCustomer(tx, dispute, input.refundAmount!, now);
        const caseRow = await tx.policyViolation.create({
          data: {
            platformManagerId: user.accountId,
            hotelPartnerId: booking.hotel.hotelPartnerId,
            violationType: 'BOOKING_DISPUTE',
            description: `${REASON_LABEL[dispute.reason]} - đơn ${booking.invoice!.invoiceNumber}. Khách: ${dispute.description}\nPhân xử: ${input.note}`,
            severity: SEVERITY_OF[dispute.reason],
          },
          select: { policyViolationId: true },
        });
        await tx.auditLog.create({
          data: {
            action: AuditAction.VIOLATION_OPENED,
            platformManagerId: user.accountId,
            entityType: CASE_ENTITY,
            entityId: caseRow.policyViolationId,
            newValue: JSON.stringify({
              hotelId: booking.hotelId,
              evidence: [],
            }),
            ipAddress: meta.ip,
          },
        });
      }
      await tx.auditLog.create({
        data: {
          action: AuditAction.DISPUTE_RESOLVED,
          platformManagerId: user.accountId,
          entityType: ENTITY,
          entityId: disputeId,
          newValue: JSON.stringify({
            bookingId: booking.bookingId,
            decision: input.decision,
            refund: input.decision === 'CUSTOMER' ? input.refundAmount! : 0,
          }),
          ipAddress: meta.ip,
        },
      });
    });

    const code = booking.invoice!.invoiceNumber;
    const outcome =
      input.decision === 'CUSTOMER'
        ? `StayReco hoàn ${input.refundAmount!.toLocaleString('vi-VN')} đ vào ví của khách.`
        : 'StayReco giữ nguyên đơn, không hoàn tiền.';
    await this.notifications.create({
      userAccountId: booking.customerId,
      type: 'PAYMENT',
      title: `Kết quả khiếu nại đơn ${code}`,
      message: `${outcome} ${input.note}`,
      link: `/account/bookings/${booking.bookingId}`,
    });
    await this.notifications.create({
      userAccountId: booking.hotel.hotelPartnerId,
      type: 'ALERT',
      title: `Kết quả khiếu nại đơn ${code}`,
      message: `${outcome} ${input.note}`,
      link: `/partner/bookings?booking=${booking.bookingId}`,
    });
    return this.toDispute(await this.load(disputeId), true);
  }

  private async refundForCustomer(
    tx: Prisma.TransactionClient,
    dispute: DisputeRow,
    amount: number,
    now: Date,
  ) {
    const { booking } = dispute;
    const bookingId = booking.bookingId;
    const { paid, refunded, hotelWalletId } = await moneyOf(tx, bookingId);
    const refund = new Prisma.Decimal(amount);
    if (refund.gt(paid.minus(refunded))) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Validation failed',
        details: [
          {
            field: 'refundAmount',
            message: `At most ${paid.minus(refunded).toString()} is still refundable`,
          },
        ],
      });
    }

    // What the booking still holds in the hotel's pending balance: nothing once it was settled.
    const settled = await tx.walletTransaction.count({
      where: { bookingId, type: 'SETTLEMENT' },
    });
    const { _sum } = settled
      ? { _sum: { amount: new Prisma.Decimal(0) } }
      : await tx.walletTransaction.aggregate({
          where: { walletId: hotelWalletId, bookingId },
          _sum: { amount: true },
        });
    const pendingLeft = Prisma.Decimal.max(_sum.amount ?? 0, 0);
    const fromPending = Prisma.Decimal.min(refund, pendingLeft);
    const fromAvailable = refund.minus(fromPending);
    const code = booking.invoice!.invoiceNumber;
    const description = `Dispute refund of ${code}`;
    const id = dispute.disputeId;

    if (fromPending.gt(0)) {
      await this.ledger.post(tx, {
        walletId: hotelWalletId,
        type: 'REFUND',
        amount: fromPending.negated(),
        balance: 'pending',
        idempotencyKey: `dispute:${id}:hotel:pending`,
        bookingId,
        description,
      });
    }
    if (fromAvailable.gt(0)) {
      await this.ledger.post(tx, {
        walletId: hotelWalletId,
        type: 'REFUND',
        amount: fromAvailable.negated(),
        balance: 'available',
        idempotencyKey: `dispute:${id}:hotel:available`,
        bookingId,
        description,
      });
    }
    const customerWallet = await this.ledger.customerWallet(
      tx,
      booking.customerId,
    );
    await this.ledger.post(tx, {
      walletId: customerWallet.walletId,
      type: 'REFUND',
      amount: refund,
      balance: 'available',
      idempotencyKey: `dispute:${id}:customer`,
      bookingId,
      description,
    });

    await tx.invoice.update({
      where: { bookingId },
      data: {
        paymentStatus: refunded.plus(refund).gte(paid)
          ? 'REFUNDED'
          : 'PARTIALLY_REFUNDED',
      },
    });
    // A booking still waiting to be stayed in (no room on arrival) ends here, like an approved cancellation.
    if (booking.status === 'CONFIRMED') {
      await tx.booking.update({
        where: { bookingId },
        data: { status: 'CANCELLED', cancelledAt: now },
      });
      await tx.roomCalendars.deleteMany({ where: { bookingId } });
      await closePendingChange(tx, bookingId, now);
      await this.discounts.release(tx, bookingId);
      await this.loyalty.refund(tx, bookingId);
    }
  }

  /** Paid, a refund still waiting, the window, and a CONFIRMED booking only from check-in or after a refusal. */
  private async assertDisputable(
    bookingId: string,
    booking: {
      status: string;
      checkInDate: Date;
      checkOutDate: Date;
      invoice: { paymentStatus: string } | null;
    },
    now: Date,
  ) {
    if (
      !(DISPUTE_STATUSES_OF_BOOKING as readonly string[]).includes(
        booking.status,
      )
    ) {
      throw notAllowed(`A ${booking.status} booking cannot be disputed`);
    }
    const payment = booking.invoice?.paymentStatus;
    if (payment === 'REFUND_PENDING') {
      throw notAllowed(
        'A refund request is waiting for the hotel: wait for its decision',
      );
    }
    if (payment !== 'PAID' && payment !== 'PARTIALLY_REFUNDED') {
      throw notAllowed('Only a paid booking can be disputed');
    }
    const today = todayInVietnam(now);
    const closes = addDays(
      toCalendarDate(booking.checkOutDate),
      DISPUTE_LIMITS.daysAfterCheckOut,
    );
    if (today > closes) {
      throw notAllowed(`Disputes on this booking closed on ${closes}`);
    }
    if (
      booking.status === 'CONFIRMED' &&
      today < toCalendarDate(booking.checkInDate)
    ) {
      // Before the stay a customer cancels; only a refused refund comes to the platform.
      const { rejection } = await loadBookingHistory(this.prisma, bookingId);
      if (!rejection) {
        throw notAllowed(
          'Before the check-in date, cancel the booking; a dispute is for a refused refund',
        );
      }
    }
  }

  /** The booking's dispute for a member of its hotel; outsiders get BOOKING_NOT_FOUND. */
  private async forHotel(user: AuthUser, bookingId: string) {
    const booking = isUuid(bookingId)
      ? await this.prisma.booking.findUnique({
          where: { bookingId },
          select: { hotelId: true },
        })
      : null;
    await this.access.assertResource(
      user,
      booking?.hotelId,
      'member',
      bookingNotFound,
    );
    const row = await this.prisma.bookingDispute.findUnique({
      where: { bookingId },
      include: disputeInclude,
    });
    if (!row) throw disputeNotFound();
    return row;
  }

  private async load(disputeId: string) {
    const row = await this.prisma.bookingDispute.findUnique({
      where: { disputeId },
      include: disputeInclude,
    });
    if (!row) throw disputeNotFound();
    return row;
  }

  private async toDispute(
    row: DisputeRow,
    withFacts = false,
  ): Promise<BookingDispute> {
    const { booking } = row;
    const { paid, refunded } = await moneyOf(this.prisma, booking.bookingId);
    const facts = withFacts ? await this.facts(row, refunded.toNumber()) : null;
    return {
      id: row.disputeId,
      bookingId: booking.bookingId,
      bookingCode: booking.invoice?.invoiceNumber ?? '',
      hotelId: booking.hotelId,
      hotelName: booking.hotel.name,
      customerName: booking.guestName,
      bookingStatus: booking.status,
      checkInDate: toCalendarDate(booking.checkInDate),
      checkOutDate: toCalendarDate(booking.checkOutDate),
      paid: paid.toNumber(),
      refundable: paid.minus(refunded).toNumber(),
      reason: row.reason,
      description: row.description,
      hotelResponse: row.hotelResponse,
      hotelRespondedAt: row.hotelRespondedAt?.toISOString() ?? null,
      status: row.status,
      refundAmount: row.refundAmount?.toNumber() ?? null,
      resolutionNote: row.resolutionNote,
      createdAt: row.createdAt.toISOString(),
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
      facts,
    };
  }

  /**
   * What the platform's own records say (money-rules §7.4), each fact marked with the side it points to. The rule of
   * thumb is that whoever holds the records proves: the hotel keeps the front desk, so a hotel silent for 48 hours, or a
   * desk that looked the booking up, counts for the customer. `suggestion` is the side with more facts; never a verdict.
   */
  private async facts(
    row: DisputeRow,
    refunded: number,
    now = new Date(),
  ): Promise<DisputeFacts> {
    const { booking, reason } = row;
    const { bookingId, hotelId, customerId } = booking;
    const lines: Fact[] = [];
    const roomOf = { roomType: { hotelId } };

    const [rooms, maintenance, sold, events, hotelPast, customerPast] =
      await Promise.all([
        this.prisma.room.count({ where: roomOf }),
        this.prisma.room.count({ where: { ...roomOf, status: 'MAINTENANCE' } }),
        this.prisma.roomCalendars.count({
          where: {
            date: booking.checkInDate,
            bookingId: { not: null },
            room: roomOf,
            booking: { status: { notIn: ['CANCELLED', 'EXPIRED'] } },
          },
        }),
        this.prisma.auditLog.findMany({
          where: {
            entityType: 'booking',
            entityId: bookingId,
            action: {
              in: [
                AuditAction.BOOKING_LOOKED_UP,
                AuditAction.BOOKING_CHECKED_IN,
                AuditAction.BOOKING_NO_SHOW,
                AuditAction.BOOKING_CANCEL_REQUESTED,
                AuditAction.REFUND_REJECTED,
              ],
            },
          },
          orderBy: { createdAt: 'asc' },
          select: {
            action: true,
            createdAt: true,
            newValue: true,
            hotelStaffId: true,
            hotelPartnerId: true,
          },
        }),
        this.prisma.bookingDispute.groupBy({
          by: ['status'],
          where: { booking: { hotelId }, disputeId: { not: row.disputeId } },
          _count: true,
        }),
        this.prisma.bookingDispute.groupBy({
          by: ['status'],
          where: { booking: { customerId }, disputeId: { not: row.disputeId } },
          _count: true,
        }),
      ]);
    const of = (action: AuditAction) =>
      events.filter((e) => e.action === String(action));
    const value = (e: { newValue: string | null }) =>
      JSON.parse(e.newValue ?? '{}') as Record<string, unknown>;

    // Occupancy of the first night: a full house that turned a paid guest away is overbooking.
    const usable = rooms - maintenance;
    const full = sold >= usable;
    lines.push({
      text: `Đêm nhận phòng ${toCalendarDate(booking.checkInDate)}: khách sạn đã bán ${sold}/${usable} phòng còn dùng được${maintenance ? ` (thêm ${maintenance} phòng đang bảo trì)` : ''}${full ? ', tức là kín phòng' : ''}.`,
      favours: reason === 'NO_ROOM' && full ? 'CUSTOMER' : null,
    });

    // The front desk: lookups, check-in, no-show.
    const lookups = of(AuditAction.BOOKING_LOOKED_UP);
    if (lookups.length) {
      lines.push({
        text: `Lễ tân đã tra cứu hoặc quét mã của đơn ${lookups.length} lần, lần đầu lúc ${at(lookups[0].createdAt)}: khách đã có mặt ở quầy.`,
        favours:
          reason === 'WRONG_NO_SHOW' || reason === 'NO_ROOM'
            ? 'CUSTOMER'
            : null,
      });
    } else if (reason === 'WRONG_NO_SHOW' || reason === 'NO_ROOM') {
      lines.push({
        text: 'Lễ tân chưa từng tra cứu hay quét mã của đơn này.',
        favours: reason === 'WRONG_NO_SHOW' ? 'HOTEL' : null,
      });
    }
    const [checkedIn] = of(AuditAction.BOOKING_CHECKED_IN);
    if (checkedIn) {
      lines.push({
        text: `Đơn đã được nhận phòng lúc ${at(checkedIn.createdAt)}.`,
        favours:
          reason === 'NO_ROOM'
            ? 'HOTEL'
            : reason === 'WRONG_NO_SHOW'
              ? 'CUSTOMER'
              : null,
      });
    }
    const [noShow] = of(AuditAction.BOOKING_NO_SHOW);
    if (noShow) {
      const by = noShow.hotelStaffId
        ? 'nhân viên khách sạn'
        : noShow.hotelPartnerId
          ? 'chủ khách sạn'
          : 'hệ thống (tới giờ trả phòng mà chưa nhận phòng)';
      lines.push({
        text: `Đơn bị ghi "không đến" lúc ${at(noShow.createdAt)}, bởi ${by}.`,
        favours: null,
      });
    }

    // A refused refund against the policy fixed on the booking.
    const cancels = of(AuditAction.BOOKING_CANCEL_REQUESTED);
    const cancel = cancels[cancels.length - 1];
    if (cancel) {
      const v = value(cancel);
      const free = Number(v.fee) === 0;
      lines.push({
        text: free
          ? `Khách huỷ lúc ${at(cancel.createdAt)}, trong hạn huỷ miễn phí: theo chính sách được hoàn ${vnd(Number(v.refund))}.`
          : `Khách huỷ lúc ${at(cancel.createdAt)}, sau hạn miễn phí: theo chính sách được hoàn ${vnd(Number(v.refund))} (phí ${vnd(Number(v.fee))}).`,
        favours:
          reason === 'REFUND_REFUSED' && Number(v.refund) > 0
            ? 'CUSTOMER'
            : null,
      });
    }
    const rejections = of(AuditAction.REFUND_REJECTED);
    const rejection = rejections[rejections.length - 1];
    if (rejection) {
      const v = value(rejection);
      if (v.code === 'DUPLICATE') {
        lines.push({
          text:
            refunded > 0
              ? `Khách sạn từ chối vì "đã hoàn hoặc trùng yêu cầu", và đơn đúng là đã được hoàn ${vnd(refunded)} trước đó.`
              : 'Khách sạn từ chối vì "đã hoàn hoặc trùng yêu cầu", nhưng đơn chưa từng được hoàn đồng nào.',
          favours: refunded > 0 ? 'HOTEL' : 'CUSTOMER',
        });
      } else if (v.code === 'FRAUD_SUSPECTED') {
        lines.push({
          text: 'Khách sạn từ chối vì nghi gian lận: cần xem bằng chứng khách sạn nêu.',
          favours: null,
        });
      } else {
        lines.push({
          text: `Khách sạn từ chối bằng lý do tự do (trước khi có danh sách lý do): "${String(v.reason)}".`,
          favours: null,
        });
      }
    }

    // Whoever holds the records proves: the hotel has the desk and the rooms.
    const hours = Math.floor(
      (now.getTime() - row.createdAt.getTime()) / 3_600_000,
    );
    if (row.hotelResponse) {
      lines.push({ text: 'Khách sạn đã gửi giải trình.', favours: null });
    } else if (hours >= SILENT_HOURS) {
      lines.push({
        text: `Khách sạn chưa giải trình sau ${hours} giờ: người giữ hồ sơ không chứng minh được.`,
        favours: 'CUSTOMER',
      });
    } else {
      lines.push({
        text: `Khách sạn chưa giải trình (còn ${SILENT_HOURS - hours} giờ trước khi được tính là im lặng).`,
        favours: null,
      });
    }

    // Both sides' track records.
    const count = (
      groups: { status: string; _count: number }[],
      status: string,
    ) => groups.find((g) => g.status === status)?._count ?? 0;
    const hotelLost = count(hotelPast, 'RESOLVED_FOR_CUSTOMER');
    if (hotelLost) {
      lines.push({
        text: `Khách sạn này đã thua ${hotelLost} khiếu nại khác.`,
        favours: 'CUSTOMER',
      });
    }
    const customerLost = count(customerPast, 'RESOLVED_FOR_HOTEL');
    if (customerLost) {
      lines.push({
        text: `Khách này đã ${customerLost} lần khiếu nại không thành ở các đơn khác.`,
        favours: 'HOTEL',
      });
    }

    const forCustomer = lines.filter((l) => l.favours === 'CUSTOMER').length;
    const forHotel = lines.filter((l) => l.favours === 'HOTEL').length;
    return {
      lines,
      suggestion:
        forCustomer > forHotel
          ? 'CUSTOMER'
          : forHotel > forCustomer
            ? 'HOTEL'
            : null,
    };
  }
}

/** What the booking paid into the hotel wallet, what the customer got back so far, and that hotel wallet. */
async function moneyOf(
  db: Pick<Prisma.TransactionClient, 'walletTransaction'>,
  bookingId: string,
) {
  const payment = await db.walletTransaction.findFirst({
    where: { bookingId, type: 'BOOKING_PAYMENT' },
    select: { amount: true, walletId: true },
  });
  const { _sum } = await db.walletTransaction.aggregate({
    where: {
      bookingId,
      type: 'REFUND',
      wallet: { ownerType: 'CUSTOMER' },
    },
    _sum: { amount: true },
  });
  return {
    paid: payment?.amount ?? new Prisma.Decimal(0),
    refunded: _sum.amount ?? new Prisma.Decimal(0),
    hotelWalletId: payment?.walletId ?? '',
  };
}
