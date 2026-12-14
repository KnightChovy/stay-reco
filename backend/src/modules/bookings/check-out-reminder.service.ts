import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  fromCalendarDate,
  todayInVietnam,
  vietnamDateTime,
} from '../../common/http/calendar-date';
import { PeriodicJob } from '../../common/jobs/periodic-job';
import type { Env } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';
import { fromTime } from '../hotels/hotel.mapper';
import { DEFAULT_CHECK_OUT_TIME } from '../stays/offer';
import {
  BookingMailer,
  CHECK_OUT_REMINDER_TITLE,
  customerBookingPath,
} from './booking-mailer';

const EVERY_FIVE_MINUTES = 5 * 60_000;
/** When the guests leaving today are reminded, Vietnam time. */
const REMIND_AT = '08:00';
/** A hotel whose check-out time is earlier than REMIND_AT plus this reminds this long before it instead. */
const LEAD_MS = 2 * 3_600_000;

/**
 * Check-out reminder (decision 2026-12-13): on the morning of the check-out day, each guest still checked in is told
 * once, in the app and on their phone, when to leave and what checking out late costs. Nothing is sent once the
 * check-out time has passed: from then the front desk has the overdue check-out alert.
 */
@Injectable()
export class CheckOutReminderService extends PeriodicJob {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: BookingMailer,
    config: ConfigService<Env, true>,
  ) {
    super('CheckOutReminder', EVERY_FIVE_MINUTES, config);
  }

  /** Tests call `remindDue` themselves instead of waiting for the timer. */
  protected run() {
    return this.remindDue();
  }

  /** Resolves to the number of guests reminded. */
  async remindDue(now = new Date()): Promise<number> {
    const today = todayInVietnam(now);
    const stays = await this.prisma.booking.findMany({
      where: { status: 'CHECKED_IN', checkOutDate: fromCalendarDate(today) },
      select: { bookingId: true, hotel: { select: { checkOutTime: true } } },
    });
    const due = stays.filter(({ hotel }) => {
      const checkOut = vietnamDateTime(
        today,
        fromTime(hotel.checkOutTime) ?? DEFAULT_CHECK_OUT_TIME,
      ).getTime();
      const from = Math.min(
        vietnamDateTime(today, REMIND_AT).getTime(),
        checkOut - LEAD_MS,
      );
      return now.getTime() >= from && now.getTime() < checkOut;
    });
    if (!due.length) return 0;

    // Once per stay: the reminder already in the guest's notifications is not sent again.
    const sent = await this.prisma.notification.findMany({
      where: {
        link: { in: due.map((s) => customerBookingPath(s.bookingId)) },
        title: { startsWith: CHECK_OUT_REMINDER_TITLE },
      },
      select: { link: true },
    });
    const told = new Set(sent.map((n) => n.link));
    const remind = due.filter(
      (s) => !told.has(customerBookingPath(s.bookingId)),
    );
    for (const s of remind) this.mailer.checkOutReminder(s.bookingId);
    // Written before the next run looks for them.
    await this.mailer.idle();
    if (remind.length) {
      this.logger.log(`Reminded ${remind.length} guests to check out today`);
    }
    return remind.length;
  }
}
