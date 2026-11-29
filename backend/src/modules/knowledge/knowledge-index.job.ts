import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PeriodicJob } from '../../common/jobs/periodic-job';
import type { Env } from '../../config/env';
import { KnowledgeService } from './knowledge.service';

/**
 * The embedding pipeline's trigger for hotels and room types (3.4.5): every minute, whatever changed since it was
 * indexed is indexed again, and what is no longer active is removed. Articles are indexed when saved as well.
 */
@Injectable()
export class KnowledgeIndexJob extends PeriodicJob {
  constructor(
    private readonly knowledge: KnowledgeService,
    config: ConfigService<Env, true>,
  ) {
    super('KnowledgeIndex', 60_000, config);
  }

  protected run() {
    return this.knowledge.sweep();
  }
}
