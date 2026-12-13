import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PeriodicJob } from '../../common/jobs/periodic-job';
import type { Env } from '../../config/env';
import { BookingMailer } from './booking-mailer';
import { FrontDeskService } from './front-desk.service';

const EVERY_FIVE_MINUTES = 5 * 60_000;

/**
 * Automatic check-out (decision 2026-12-11): a stay the front desk never checked out is closed at 00:00 (Vietnam time)
 * of the second day after its check-out date, so the commission is charged and the hotel's money settles instead of
 * waiting forever. The owner and the FRONT_DESK staff are told in the app.
 */
@Injectable()
export class AutoCheckOutService extends PeriodicJob {
  constructor(
    private readonly frontDesk: FrontDeskService,
    private readonly mailer: BookingMailer,
    config: ConfigService<Env, true>,
  ) {
    super('AutoCheckOut', EVERY_FIVE_MINUTES, config);
  }

  /** Tests call `checkOutDue` themselves instead of waiting for the timer. */
  protected run() {
    return this.checkOutDue();
  }

  /** Resolves to the number of stays checked out. */
  async checkOutDue(now = new Date()): Promise<number> {
    const done = await this.frontDesk.checkOutOverdue(now);
    for (const bookingId of done) this.mailer.autoCheckedOut(bookingId);
    if (done.length) {
      this.logger.log(`Checked out ${done.length} stays automatically`);
    }
    return done.length;
  }
}
