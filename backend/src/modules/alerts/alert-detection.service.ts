import { Injectable, Logger } from '@nestjs/common';
import { ALERT_RULES } from '@stayreco/shared';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditAction } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';

type AlertType =
  'BOOKING_BURST' | 'PAYMENT_FAILURES' | 'LOW_RATING' | 'NEGATIVE_BALANCE';
type Severity = 'LOW' | 'MEDIUM' | 'HIGH';

const HOUR = 3_600_000;
const money = (n: number) => `${n.toLocaleString('vi-VN')} đ`;

/**
 * The alert detection job (SRS 3.8.5): run after each new booking, each hold that expired unpaid, each new review and
 * each refund a dispute takes from a hotel wallet. It raises an alert for the hotel's staff (3.8.4) when it finds:
 *
 * - many bookings from one account at the hotel in a short time (3 within an hour);
 * - repeated failed payments: holds from one account at the hotel that expired unpaid (3 within 24 hours);
 * - a review rated below the threshold the hotel set (3.0 by default);
 * - the hotel wallet's available balance below zero (a refund decided after the money was settled).
 *
 * One alert per thing found (`dedupe_key`): a burst that keeps growing updates its alert instead of raising another.
 * Never throws: a failed check must not fail the booking or the review that ran it.
 */
@Injectable()
export class AlertDetectionService {
  private readonly logger = new Logger(AlertDetectionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async afterBooking(bookingId: string, now = new Date()) {
    await this.safely('booking', () => this.burst(bookingId, now));
  }

  async afterExpiry(bookingId: string, now = new Date()) {
    await this.safely('expiry', () => this.failures(bookingId, now));
  }

  async afterReview(reviewId: string) {
    await this.safely('review', () => this.lowRating(reviewId));
  }

  async afterWalletChange(hotelId: string) {
    await this.safely('wallet', () => this.negativeBalance(hotelId));
  }

  private async safely(what: string, run: () => Promise<unknown>) {
    try {
      await run();
    } catch (err) {
      this.logger.error(`Alert check after ${what} failed`, err);
    }
  }

  private async burst(bookingId: string, now: Date) {
    const booking = await this.prisma.booking.findUnique({
      where: { bookingId },
      select: { hotelId: true, customerId: true },
    });
    if (!booking) return;
    const since = new Date(now.getTime() - ALERT_RULES.burstHours * HOUR);
    const recent = await this.prisma.booking.findMany({
      where: {
        hotelId: booking.hotelId,
        customerId: booking.customerId,
        createdAt: { gte: since },
      },
      orderBy: { createdAt: 'asc' },
      select: {
        bookingId: true,
        status: true,
        invoice: { select: { invoiceNumber: true } },
      },
    });
    if (recent.length < ALERT_RULES.burstBookings) return;
    const customerName = await this.nameOf(booking.customerId);
    await this.raise({
      hotelId: booking.hotelId,
      type: 'BOOKING_BURST',
      severity:
        recent.length >= ALERT_RULES.burstBookings + 2 ? 'HIGH' : 'MEDIUM',
      title: `${customerName} đặt ${recent.length} đơn trong ${ALERT_RULES.burstHours} giờ`,
      // Keyed to the first booking of the window: the same burst growing updates one alert.
      dedupeKey: `BOOKING_BURST:${booking.hotelId}:${booking.customerId}:${recent[0].bookingId}`,
      evidence: {
        customerId: booking.customerId,
        customerName,
        count: recent.length,
        windowHours: ALERT_RULES.burstHours,
        bookingCodes: recent.map(
          (b) => b.invoice?.invoiceNumber ?? b.bookingId,
        ),
        statuses: recent.map((b) => b.status),
      },
    });
  }

  private async failures(bookingId: string, now: Date) {
    const booking = await this.prisma.booking.findUnique({
      where: { bookingId },
      select: { hotelId: true, customerId: true },
    });
    if (!booking) return;
    const since = new Date(now.getTime() - ALERT_RULES.failureHours * HOUR);
    const expired = await this.prisma.booking.findMany({
      where: {
        hotelId: booking.hotelId,
        customerId: booking.customerId,
        status: 'EXPIRED',
        createdAt: { gte: since },
      },
      orderBy: { createdAt: 'asc' },
      select: {
        bookingId: true,
        invoice: { select: { invoiceNumber: true, totalAmount: true } },
      },
    });
    if (expired.length < ALERT_RULES.failedPayments) return;
    const customerName = await this.nameOf(booking.customerId);
    await this.raise({
      hotelId: booking.hotelId,
      type: 'PAYMENT_FAILURES',
      severity: 'MEDIUM',
      title: `${customerName} để ${expired.length} đơn hết hạn không thanh toán trong ${ALERT_RULES.failureHours} giờ`,
      dedupeKey: `PAYMENT_FAILURES:${booking.hotelId}:${booking.customerId}:${expired[0].bookingId}`,
      evidence: {
        customerId: booking.customerId,
        customerName,
        count: expired.length,
        windowHours: ALERT_RULES.failureHours,
        bookingCodes: expired.map(
          (b) => b.invoice?.invoiceNumber ?? b.bookingId,
        ),
        heldAmount: expired.reduce(
          (sum, b) => sum + (b.invoice?.totalAmount.toNumber() ?? 0),
          0,
        ),
      },
    });
  }

  private async lowRating(reviewId: string) {
    const review = await this.prisma.review.findUnique({
      where: { reviewId },
      select: {
        hotelId: true,
        overallRating: true,
        title: true,
        content: true,
        customerId: true,
        hotel: { select: { alertRatingThreshold: true } },
        booking: { select: { invoice: { select: { invoiceNumber: true } } } },
      },
    });
    if (!review) return;
    const rating = review.overallRating.toNumber();
    const threshold = review.hotel.alertRatingThreshold.toNumber();
    if (rating >= threshold) return;
    const customerName = await this.nameOf(review.customerId);
    await this.raise({
      hotelId: review.hotelId,
      type: 'LOW_RATING',
      severity: rating <= 2 ? 'HIGH' : 'MEDIUM',
      title: `Đánh giá ${rating}★ (dưới ngưỡng ${threshold}★) từ ${customerName}`,
      dedupeKey: `LOW_RATING:${reviewId}`,
      evidence: {
        reviewId,
        rating,
        threshold,
        customerName,
        bookingCode: review.booking.invoice?.invoiceNumber ?? null,
        reviewTitle: review.title,
        comment: review.content.slice(0, 500),
      },
    });
  }

  private async negativeBalance(hotelId: string) {
    const wallet = await this.prisma.wallet.findUnique({
      where: { hotelId },
      select: { balanceAvailable: true },
    });
    if (!wallet || wallet.balanceAvailable.gte(0)) return;
    const balance = wallet.balanceAvailable.toNumber();
    const active = await this.prisma.hotelAlert.findFirst({
      where: { hotelId, type: 'NEGATIVE_BALANCE', status: { not: 'RESOLVED' } },
      select: { dedupeKey: true },
    });
    await this.raise({
      hotelId,
      type: 'NEGATIVE_BALANCE',
      severity: 'HIGH',
      title: `Số dư có thể rút của khách sạn âm ${money(-balance)}`,
      // One open alert per hotel: a later refund updates it; once closed, the next one is new.
      dedupeKey:
        active?.dedupeKey ?? `NEGATIVE_BALANCE:${hotelId}:${Date.now()}`,
      evidence: { availableBalance: balance },
    });
  }

  /** Creates the alert, or refreshes the evidence of the one already raised for the same thing. */
  private async raise(input: {
    hotelId: string;
    type: AlertType;
    severity: Severity;
    title: string;
    dedupeKey: string;
    evidence: Record<string, unknown>;
  }) {
    const existing = await this.prisma.hotelAlert.findUnique({
      where: { dedupeKey: input.dedupeKey },
      select: { alertId: true, status: true },
    });
    if (existing) {
      if (existing.status !== 'RESOLVED') {
        await this.prisma.hotelAlert.update({
          where: { alertId: existing.alertId },
          data: {
            title: input.title,
            severity: input.severity,
            evidence: input.evidence as Prisma.InputJsonValue,
          },
        });
      }
      return;
    }
    let alertId: string;
    try {
      ({ alertId } = await this.prisma.hotelAlert.create({
        data: { ...input, evidence: input.evidence as Prisma.InputJsonValue },
        select: { alertId: true },
      }));
    } catch (err) {
      // Raised by a check running at the same moment: that one stands.
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        return;
      }
      throw err;
    }
    await this.prisma.auditLog.create({
      data: {
        action: AuditAction.ALERT_RAISED,
        entityType: 'hotel_alert',
        entityId: alertId,
        newValue: JSON.stringify({
          hotelId: input.hotelId,
          type: input.type,
          severity: input.severity,
        }),
      },
    });
    await this.notify(input.hotelId, input.title, input.severity);
  }

  /** The owner and the staff who handle alerts (BOOKING or CUSTOMER_CARE) are told. */
  private async notify(hotelId: string, title: string, severity: Severity) {
    const hotel = await this.prisma.hotel.findUnique({
      where: { hotelId },
      select: {
        name: true,
        hotelPartnerId: true,
        hotelStaffs: {
          where: {
            OR: [
              { permissions: { has: 'BOOKING' } },
              { permissions: { has: 'CUSTOMER_CARE' } },
            ],
          },
          select: { hotelStaffId: true },
        },
      },
    });
    if (!hotel) return;
    const message = `${title}. Mức độ: ${severity === 'HIGH' ? 'cao' : severity === 'MEDIUM' ? 'trung bình' : 'thấp'}.`;
    await this.notifications.create({
      userAccountId: hotel.hotelPartnerId,
      type: 'ALERT',
      title: `Cảnh báo bất thường tại ${hotel.name}`,
      message,
      link: '/partner/dashboard',
    });
    for (const s of hotel.hotelStaffs) {
      await this.notifications.create({
        userAccountId: s.hotelStaffId,
        type: 'ALERT',
        title: `Cảnh báo bất thường tại ${hotel.name}`,
        message,
        link: '/staff/alerts',
      });
    }
  }

  private async nameOf(accountId: string) {
    const account = await this.prisma.userAccount.findUnique({
      where: { userAccountId: accountId },
      select: { fullName: true },
    });
    return account?.fullName ?? 'Khách';
  }
}
