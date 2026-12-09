import {
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  Booking,
  CancelForNoRoomInput,
  ForwardRefundInput,
  RejectRefundInput,
} from '@stayreco/shared';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { ErrorCode } from '../../common/errors/error-code';
import { PeriodicJob } from '../../common/jobs/periodic-job';
import {
  toCalendarDate,
  vietnamDateTime,
} from '../../common/http/calendar-date';
import {
  type HotelAccessLevel,
  HotelAccessService,
  isUuid,
} from '../../common/hotel-access/hotel-access.service';
import type { Env } from '../../config/env';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditAction } from '../audit/audit.service';
import { fromTime } from '../hotels/hotel.mapper';
import { DEFAULT_CHECK_IN_TIME } from '../stays/offer';
import { WalletLedger } from '../wallets/wallet-ledger';
import { LoyaltyService } from '../loyalty/loyalty.service';
import { DiscountService } from '../promotions/discount.service';
import {
  bookingNotFound,
  bookingStatusConflict,
  hotelActor,
  refundDecisionPending,
} from './booking-access';
import {
  closePendingChange,
  loadBookingHistory,
  recordBookingEvent,
} from './booking-history';
import { BookingMailer } from './booking-mailer';
import { chargeCancellationCommission, chargeCommission } from './commission';
import { BookingsService } from './bookings.service';

const EVERY_MINUTE = 60_000;

/** The BR-20 reasons as the customer reads them (money-rules §7.3). */
const REJECT_REASON_TEXT = {
  DUPLICATE: 'Đơn đã được hoàn hoặc yêu cầu bị trùng',
  FRAUD_SUSPECTED: 'Nghi ngờ gian lận',
} as const;

const notPending = () =>
  new ConflictException({
    code: ErrorCode.REFUND_STATUS_CONFLICT,
    message: 'The booking has no refund request waiting for a decision',
  });

/** Who decides: the owner, or the system at the check-in time. */
type Decider = { role: 'HOTEL_PARTNER'; accountId: string } | null;

/**
 * The hotel side of a refund request (slide "08. Cancellation And Refund", money-rules §7.2): staff with REFUND
 * forward it with a note, the partner approves or rejects it, and a request made before the check-in time that is
 * still waiting at that time is approved automatically. Every decision is conditional on REFUND_PENDING, so the
 * partner and the automatic approval racing each other apply once.
 */
@Injectable()
export class RefundDecisionsService extends PeriodicJob {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HotelAccessService,
    private readonly ledger: WalletLedger,
    private readonly bookings: BookingsService,
    private readonly mailer: BookingMailer,
    config: ConfigService<Env, true>,
    private readonly discounts: DiscountService,
    private readonly loyalty: LoyaltyService,
  ) {
    super('RefundDecisions', EVERY_MINUTE, config);
  }

  /** Tests call `approveDue` themselves instead of waiting for the timer. */
  protected run() {
    return this.approveDue();
  }

  /** Staff with REFUND only: the owner decides directly. Written to the history; the partner reads it there. */
  async forward(
    user: AuthUser,
    bookingId: string,
    input: ForwardRefundInput,
  ): Promise<Booking> {
    const { access } = await this.findForHotel(user, bookingId, 'member');
    if (access.role !== 'STAFF' || !access.permissions.includes('REFUND')) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message:
          'Only staff with the REFUND permission forward refund requests',
      });
    }
    await this.prisma.$transaction(async (tx) => {
      await assertPending(tx, bookingId);
      await recordBookingEvent(tx, {
        action: AuditAction.REFUND_FORWARDED,
        bookingId,
        actor: { role: 'HOTEL_STAFF', accountId: user.accountId },
        at: new Date(),
        value: { note: input.note },
      });
    });
    this.mailer.refundForwarded(bookingId, input.note);
    return this.bookings.findOne(user, bookingId);
  }

  /** The owner, also while suspended: the money goes back to the customer (P15). */
  async approve(user: AuthUser, bookingId: string): Promise<Booking> {
    await this.findForHotel(user, bookingId, 'owner-view');
    await this.prisma.$transaction((tx) =>
      this.approveIn(tx, bookingId, {
        role: 'HOTEL_PARTNER',
        accountId: user.accountId,
      }),
    );
    this.mailer.refundApproved(bookingId);
    return this.bookings.findOne(user, bookingId);
  }

  /** The owner, not while suspended (P15); a BR-20 reason with its details, sent to the customer. */
  async reject(
    user: AuthUser,
    bookingId: string,
    input: RejectRefundInput,
  ): Promise<Booking> {
    await this.findForHotel(user, bookingId, 'owner');
    // What the customer reads: the BR-20 reason, then the hotel's details.
    const reason = `${REJECT_REASON_TEXT[input.code]}: ${input.note}`;
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.invoice.updateMany({
        where: {
          bookingId,
          paymentStatus: 'REFUND_PENDING',
          booking: { status: 'CONFIRMED' },
        },
        data: { paymentStatus: 'PAID' },
      });
      if (!count) throw notPending();
      await recordBookingEvent(tx, {
        action: AuditAction.REFUND_REJECTED,
        bookingId,
        actor: { role: 'HOTEL_PARTNER', accountId: user.accountId },
        at: new Date(),
        value: { reason, code: input.code },
      });
    });
    this.mailer.refundRejected(bookingId, reason);
    return this.bookings.findOne(user, bookingId);
  }

  /**
   * The hotel cannot give the guest a room (a breakdown, a room sold twice) and cancels the booking (decision 06/12):
   * the owner, also while suspended since the money goes back to the customer, or staff with FRONT_DESK. Only a
   * CONFIRMED booking with a PAID invoice; a refund request still waiting is decided first. Everything paid moves from
   * the hotel wallet's pending balance to the customer wallet's available balance, the invoice becomes REFUNDED, the
   * nights are released, points and codes go back, and the commission is charged as for a stay, from the hotel's
   * available balance. No policy violation is recorded; any compensation is between the guest and the hotel.
   */
  async cancelForNoRoom(
    user: AuthUser,
    bookingId: string,
    input: CancelForNoRoomInput,
  ): Promise<Booking> {
    const { access } = await this.findForHotel(user, bookingId, 'member');
    if (access.role === 'STAFF' && !access.permissions.includes('FRONT_DESK')) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Missing staff permission FRONT_DESK',
      });
    }
    const now = new Date();
    const refund = await this.prisma.$transaction(async (tx) => {
      // Conditional: a check-in, a customer's cancellation or another cancellation landing meanwhile wins once.
      const { count } = await tx.booking.updateMany({
        where: {
          bookingId,
          status: 'CONFIRMED',
          invoice: { paymentStatus: 'PAID' },
        },
        data: { status: 'CANCELLED', cancelledAt: now },
      });
      if (!count) {
        const current = await tx.booking.findUniqueOrThrow({
          where: { bookingId },
          select: {
            status: true,
            invoice: { select: { paymentStatus: true } },
          },
        });
        if (
          current.status === 'CONFIRMED' &&
          current.invoice?.paymentStatus === 'REFUND_PENDING'
        ) {
          throw refundDecisionPending();
        }
        throw bookingStatusConflict(
          'Only a CONFIRMED booking with a PAID invoice can be cancelled for no room',
        );
      }
      const booking = await tx.booking.findUniqueOrThrow({
        where: { bookingId },
        select: {
          customerId: true,
          hotelId: true,
          invoice: { select: { invoiceNumber: true } },
        },
      });
      const payment = await tx.walletTransaction.findFirst({
        where: { bookingId, type: 'BOOKING_PAYMENT' },
        select: { amount: true },
      });
      if (!payment) {
        throw bookingStatusConflict(
          'The payment of this booking did not go through StayReco',
        );
      }
      await tx.invoice.update({
        where: { bookingId },
        data: { paymentStatus: 'REFUNDED' },
      });
      await tx.roomCalendars.deleteMany({ where: { bookingId } });
      await closePendingChange(tx, bookingId, now);

      const code = booking.invoice!.invoiceNumber;
      const hotelWallet = await this.ledger.hotelWallet(tx, booking.hotelId);
      const customerWallet = await this.ledger.customerWallet(
        tx,
        booking.customerId,
      );
      await this.ledger.post(tx, {
        walletId: hotelWallet.walletId,
        type: 'REFUND',
        amount: payment.amount.negated(),
        balance: 'pending',
        idempotencyKey: `refund:${bookingId}:hotel`,
        bookingId,
        description: `Refund of ${code}: no room`,
      });
      await this.ledger.post(tx, {
        walletId: customerWallet.walletId,
        type: 'REFUND',
        amount: payment.amount,
        balance: 'available',
        idempotencyKey: `refund:${bookingId}:customer`,
        bookingId,
        description: `Refund of ${code}: no room`,
      });
      // Before the code goes back: the platform's share of the discount is read from it.
      await chargeCommission(tx, this.ledger, bookingId, 'available');
      await this.discounts.release(tx, bookingId);
      await this.loyalty.refund(tx, bookingId);
      await recordBookingEvent(tx, {
        action: AuditAction.BOOKING_CANCELLED_FOR_NO_ROOM,
        bookingId,
        actor: hotelActor(user),
        at: now,
        value: { reason: input.reason, refund: payment.amount.toNumber() },
      });
      return payment.amount.toNumber();
    });
    this.mailer.cancelledForNoRoom(
      bookingId,
      input.reason,
      refund,
      access.role === 'STAFF',
    );
    return this.bookings.findOne(user, bookingId);
  }

  /**
   * Approves the requests still waiting at the hotel's check-in time on the check-in date, when they were made
   * before that time (P11); later requests wait for the partner. Resolves to the number approved.
   */
  async approveDue(now = new Date()): Promise<number> {
    const pending = await this.prisma.booking.findMany({
      where: {
        status: 'CONFIRMED',
        invoice: { paymentStatus: 'REFUND_PENDING' },
      },
      select: {
        bookingId: true,
        checkInDate: true,
        hotel: { select: { checkInTime: true } },
      },
    });

    let approved = 0;
    for (const booking of pending) {
      const checkInAt = vietnamDateTime(
        toCalendarDate(booking.checkInDate),
        fromTime(booking.hotel.checkInTime) ?? DEFAULT_CHECK_IN_TIME,
      );
      if (now < checkInAt) continue;
      const { cancelRequest } = await loadBookingHistory(
        this.prisma,
        booking.bookingId,
      );
      if (!cancelRequest || cancelRequest.at >= checkInAt) continue;
      try {
        await this.prisma.$transaction((tx) =>
          this.approveIn(tx, booking.bookingId, null, now),
        );
        approved++;
        this.mailer.refundApproved(booking.bookingId, true);
      } catch (err) {
        // Decided by the partner in the meantime: nothing left to do.
        if (!(err instanceof ConflictException)) throw err;
      }
    }
    if (approved) this.logger.log(`Approved ${approved} refunds automatically`);
    return approved;
  }

  /**
   * Booking CANCELLED, nights released, the refund fixed when the customer cancelled moved from the hotel wallet's
   * pending balance to the customer wallet's available balance (two REFUND rows), invoice REFUNDED or
   * PARTIALLY_REFUNDED.
   */
  private async approveIn(
    tx: Prisma.TransactionClient,
    bookingId: string,
    decider: Decider,
    now = new Date(),
  ) {
    const { cancelRequest } = await loadBookingHistory(tx, bookingId);
    if (!cancelRequest) throw notPending();
    const refund = new Prisma.Decimal(cancelRequest.refund);
    const fullRefund = refund.equals(cancelRequest.paid);

    const { count } = await tx.invoice.updateMany({
      where: {
        bookingId,
        paymentStatus: 'REFUND_PENDING',
        booking: { status: 'CONFIRMED' },
      },
      data: { paymentStatus: fullRefund ? 'REFUNDED' : 'PARTIALLY_REFUNDED' },
    });
    if (!count) throw notPending();

    const booking = await tx.booking.update({
      where: { bookingId },
      data: { status: 'CANCELLED', cancelledAt: now },
      select: {
        customerId: true,
        invoice: { select: { invoiceNumber: true } },
        hotelId: true,
      },
    });
    await tx.roomCalendars.deleteMany({ where: { bookingId } });
    await closePendingChange(tx, bookingId, now);

    const code = booking.invoice!.invoiceNumber;
    const hotelWallet = await this.ledger.hotelWallet(tx, booking.hotelId);
    const customerWallet = await this.ledger.customerWallet(
      tx,
      booking.customerId,
    );
    await this.ledger.post(tx, {
      walletId: hotelWallet.walletId,
      type: 'REFUND',
      amount: refund.negated(),
      balance: 'pending',
      idempotencyKey: `refund:${bookingId}:hotel`,
      bookingId,
      description: `Refund of ${code}`,
    });
    await this.ledger.post(tx, {
      walletId: customerWallet.walletId,
      type: 'REFUND',
      amount: refund,
      balance: 'available',
      idempotencyKey: `refund:${bookingId}:customer`,
      bookingId,
      description: `Refund of ${code}`,
    });
    // The fee the hotel keeps from a partial refund pays commission (money-rules §5.4); a full refund leaves none.
    // Before the code goes back: the platform's share of the discount is read from it.
    await chargeCancellationCommission(tx, this.ledger, bookingId);
    // The stay never happened, so the campaign got no business: the code goes back to the customer.
    await this.discounts.release(tx, bookingId);
    await this.loyalty.refund(tx, bookingId);

    await recordBookingEvent(tx, {
      action: decider
        ? AuditAction.REFUND_APPROVED
        : AuditAction.REFUND_AUTO_APPROVED,
      bookingId,
      actor: decider,
      at: now,
      value: { refund: cancelRequest.refund },
    });
  }

  /** Outsiders get BOOKING_NOT_FOUND; staff without the right level get 403. */
  private async findForHotel(
    user: AuthUser,
    bookingId: string,
    level: HotelAccessLevel,
  ) {
    const booking = isUuid(bookingId)
      ? await this.prisma.booking.findUnique({
          where: { bookingId },
          select: { hotelId: true },
        })
      : null;
    const access = await this.access.assertResource(
      user,
      booking?.hotelId,
      level,
      bookingNotFound,
    );
    return { access };
  }
}

async function assertPending(tx: Prisma.TransactionClient, bookingId: string) {
  const pending = await tx.invoice.count({
    where: {
      bookingId,
      paymentStatus: 'REFUND_PENDING',
      booking: { status: 'CONFIRMED' },
    },
  });
  if (!pending) throw notPending();
}
