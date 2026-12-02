import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PeriodicJob } from '../../common/jobs/periodic-job';
import type { Env } from '../../config/env';
import type { Prisma } from '../../generated/prisma/client';
import { AlertDetectionService } from '../alerts/alert-detection.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditAction } from '../audit/audit.service';
import { LoyaltyService } from '../loyalty/loyalty.service';
import { DiscountService } from '../promotions/discount.service';
import { recordBookingEvent } from './booking-history';

const EVERY_MINUTE = 60_000;

/**
 * Unpaid holds that ran out (BR-03, P12): the booking becomes EXPIRED, its invoice FAILED, and the held nights are
 * released. Runs every minute, and also right before a new hold of the same room type so a stale hold never blocks it.
 * Every step is conditional on the current status, so a payment confirmed at the same moment wins cleanly.
 */
@Injectable()
export class HoldExpiryService extends PeriodicJob {
  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService<Env, true>,
    private readonly discounts: DiscountService,
    private readonly loyalty: LoyaltyService,
    private readonly alerts: AlertDetectionService,
  ) {
    super('HoldExpiry', EVERY_MINUTE, config);
  }

  /** Tests call `expireDue` themselves instead of waiting for the timer. */
  protected run() {
    return this.expireDue();
  }

  /**
   * Expires the due holds, of the bookings with a given room type when one is given; resolves to the number of
   * bookings expired. Releasing a hold only frees rooms, so the other room types of such a booking need no lock.
   */
  async expireDue(
    roomTypeId?: string,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    const db = tx ?? this.prisma;
    const due = await db.booking.findMany({
      where: {
        status: 'PENDING',
        items: roomTypeId ? { some: { roomTypeId } } : undefined,
        roomCalendars: {
          some: { status: 'HELD', holdExpiresAt: { lte: new Date() } },
        },
      },
      select: { bookingId: true },
    });

    let expired = 0;
    for (const { bookingId } of due) {
      const done = tx
        ? await this.expire(tx, bookingId)
        : await this.prisma.$transaction((t) => this.expire(t, bookingId));
      if (done) {
        expired++;
        // Holds expiring unpaid again and again (3.8.5); inside a caller's transaction, after it commits instead.
        if (!tx) await this.alerts.afterExpiry(bookingId);
      }
    }
    if (expired) this.logger.log(`Expired ${expired} unpaid holds`);
    return expired;
  }

  private async expire(tx: Prisma.TransactionClient, bookingId: string) {
    const { count } = await tx.booking.updateMany({
      where: { bookingId, status: 'PENDING' },
      data: { status: 'EXPIRED' },
    });
    if (!count) return false;
    await tx.invoice.updateMany({
      where: { bookingId, paymentStatus: 'UNPAID' },
      data: { paymentStatus: 'FAILED' },
    });
    await tx.roomCalendars.deleteMany({
      where: { bookingId, status: 'HELD' },
    });
    // The hold was never paid, so the discount was never really spent: the code goes back to the customer.
    await this.discounts.release(tx, bookingId);
    await this.loyalty.refund(tx, bookingId);
    await recordBookingEvent(tx, {
      action: AuditAction.BOOKING_EXPIRED,
      bookingId,
      actor: null,
      at: new Date(),
      value: {},
    });
    return true;
  }
}
