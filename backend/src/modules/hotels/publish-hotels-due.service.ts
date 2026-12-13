import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PeriodicJob } from '../../common/jobs/periodic-job';
import type { Env } from '../../config/env';
import { HotelPublishingService } from './hotel-publishing.service';

const EVERY_MINUTE = 60_000;

/** Puts on sale the hotels whose scheduled time has come, like the marketing posts' `PublishDueService`. */
@Injectable()
export class PublishHotelsDueService extends PeriodicJob {
  constructor(
    private readonly publishing: HotelPublishingService,
    config: ConfigService<Env, true>,
  ) {
    super('PublishHotelsDue', EVERY_MINUTE, config);
  }

  /** Tests call `HotelPublishingService.publishDue` with a `now` instead of waiting for the timer. */
  protected async run() {
    const { published, failed } = await this.publishing.publishDue();
    if (published || failed) {
      this.logger.log(`Hotels put on sale: ${published}, not ready: ${failed}`);
    }
  }
}
