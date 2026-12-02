import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import type { Env } from '../../config/env';

/** How long one customer's scoring may take before it is stopped: the nightly run will include them anyway. */
const TIMEOUT_MS = 120_000;
/** Scorings at once. Each one fits the model in its own Python process, so a burst of sign-ups waits its turn. */
const MAX_PARALLEL = 2;
/**
 * How long to wait for the recommender service to take a request. Generous: a free Render service asleep takes about
 * a minute to wake, and the request that wakes it is the one it then answers.
 */
const SERVICE_TIMEOUT_MS = 90_000;

export type Spawner = (
  command: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv },
) => ChildProcess;

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Gets the trained model's own list for one customer within seconds of their giving preferences (onboarding, or
 * `PUT /me/preferences`), instead of after the next nightly run: runs `recommender/train.py --customer <id>`, which
 * fits the same formula on the same data and writes that customer's list into the run already served. Until it is
 * written, `RecommendationsService` ranks a customer the run does not know from their preferences (`PreferenceRanking`).
 *
 * Where the API has no Python beside it (Render), `RECOMMENDER_URL` points at the recommender service
 * (`recommender/service.py`) instead: it keeps the fitted model in memory and does the same for the customer it is
 * asked about, in milliseconds. That service queues and de-duplicates customers itself.
 *
 * Fire and forget: the request that triggered it has already answered. Off when neither is set (tests, a deployment
 * without the recommender); a failure is logged and changes nothing the customer sees. One process per customer at a
 * time: a second request while one runs schedules exactly one more run after it, with the newest preferences.
 */
@Injectable()
export class ModelRefreshService {
  private readonly logger = new Logger(ModelRefreshService.name);
  private readonly python?: string;
  private readonly script: string;
  private readonly url?: string;
  private readonly token?: string;
  private readonly running = new Set<string>();
  private readonly again = new Set<string>();
  private readonly queue: string[] = [];
  private spawner: Spawner = (command, args, options) =>
    spawn(command, args, { ...options, windowsHide: true });
  private fetcher: Fetcher = (url, init) => fetch(url, init);

  constructor(config: ConfigService<Env, true>) {
    this.python =
      config.get('RECOMMENDER_PYTHON', { infer: true }) || undefined;
    this.script =
      config.get('RECOMMENDER_SCRIPT', { infer: true }) ||
      resolve(process.cwd(), '..', 'recommender', 'train.py');
    this.url =
      config.get('RECOMMENDER_URL', { infer: true })?.replace(/\/+$/, '') ||
      undefined;
    this.token = config.get('RECOMMENDER_TOKEN', { infer: true }) || undefined;
  }

  get enabled(): boolean {
    return !!(this.url || this.python);
  }

  /** For tests: what starts the process. */
  useSpawner(spawner: Spawner) {
    this.spawner = spawner;
  }

  /** For tests: what calls the recommender service. */
  useFetcher(fetcher: Fetcher) {
    this.fetcher = fetcher;
  }

  /** Asks for this customer's list to be scored now. Returns at once. */
  refresh(customerId: string): void {
    if (this.url) {
      void this.ask(customerId);
      return;
    }
    if (!this.python) return;
    if (this.running.has(customerId)) {
      this.again.add(customerId);
      return;
    }
    if (this.queue.includes(customerId)) return;
    this.queue.push(customerId);
    this.next();
  }

  /** POST /customers/:id/refresh on the recommender service; it answers 202 and scores in the background. */
  private async ask(customerId: string) {
    const started = Date.now();
    try {
      const res = await this.fetcher(
        `${this.url}/customers/${encodeURIComponent(customerId)}/refresh`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${this.token ?? ''}` },
          signal: AbortSignal.timeout(SERVICE_TIMEOUT_MS),
        },
      );
      if (res.ok)
        this.logger.log(
          `Recommender service took customer ${customerId} in ${Date.now() - started} ms`,
        );
      else
        this.logger.warn(
          `Recommender service refused customer ${customerId}: ${res.status} ${(await res.text()).slice(0, 300)}`,
        );
    } catch (err) {
      this.logger.warn(
        `Recommender service unreachable for ${customerId}: ${String(err)}`,
      );
    }
  }

  private next() {
    while (this.running.size < MAX_PARALLEL && this.queue.length) {
      this.start(this.queue.shift()!);
    }
  }

  private start(customerId: string) {
    this.running.add(customerId);
    const started = Date.now();
    let output = '';
    let child: ChildProcess;
    try {
      child = this.spawner(
        this.python!,
        [this.script, '--customer', customerId],
        {
          cwd: resolve(this.script, '..'),
          env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
        },
      );
    } catch (err) {
      this.logger.warn(`Could not start the recommender: ${String(err)}`);
      this.finish(customerId);
      return;
    }
    const keep = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-2000);
    };
    child.stdout?.on('data', keep);
    child.stderr?.on('data', keep);
    const timer = setTimeout(() => child.kill(), TIMEOUT_MS);
    let done = false;
    const end = (message: string | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (message) this.logger.warn(message);
      else
        this.logger.log(
          `Scored customer ${customerId} in ${Date.now() - started} ms`,
        );
      this.finish(customerId);
    };
    child.on('error', (err) =>
      end(`Recommender for ${customerId} did not start: ${err.message}`),
    );
    child.on('close', (code) =>
      end(
        code === 0
          ? null
          : `Recommender for ${customerId} exited with ${code}: ${output.trim()}`,
      ),
    );
  }

  private finish(customerId: string) {
    this.running.delete(customerId);
    if (this.again.delete(customerId)) this.queue.push(customerId);
    this.next();
  }
}
