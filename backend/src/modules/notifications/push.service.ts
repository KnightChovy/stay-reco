import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';

/** One message to one phone, as the Expo push service takes it. */
export interface PushMessage {
  to: string;
  title: string;
  body: string;
  /** Read by the app when the push is tapped: `link` is the app path to open. */
  data: Record<string, unknown>;
  sound: 'default';
}

/** What Expo answers for each message, in the same order. */
export interface PushTicket {
  status: 'ok' | 'error';
  message?: string;
  details?: { error?: string };
}

/** Sends one batch and returns its tickets. Replaced in the tests, which record the messages instead. */
export type PushTransport = (
  messages: PushMessage[],
  accessToken?: string,
) => Promise<PushTicket[]>;

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
/** Expo accepts at most 100 messages per request. */
const BATCH = 100;
/** About what an iPhone lock screen shows in a collapsed banner (4 lines); the app opens the notification for the rest. */
const BODY_MAX = 120;

/**
 * The push body: the first sentence of the in-app message (its gist; the rest is details the app shows), cut at
 * BODY_MAX. A sentence ends at `.`, `!` or `?` followed by a space, so amounts (`1.000.000 ₫`) and ratings (`4.5★`) stay whole.
 */
export function pushBody(message: string): string {
  const first = message.trim().split(/(?<=[.!?])\s/)[0];
  return first.length > BODY_MAX ? `${first.slice(0, BODY_MAX - 1)}…` : first;
}

const expoTransport: PushTransport = async (messages, accessToken) => {
  const res = await fetch(EXPO_PUSH_URL, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
    },
    body: JSON.stringify(messages),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Expo push answered ${res.status}`);
  const json = (await res.json()) as { data?: PushTicket[] };
  return json.data ?? [];
};

/**
 * Push notifications to the phones of an account (Expo push service, which forwards to APNs and FCM). Each signed-in
 * session of the mobile app may hold the phone's push token (`auth_session.push_token`), so a push goes to every phone
 * the account is signed in on, and stops when it signs out there or the session is revoked. Sent in the background
 * after the in-app notification is written: a slow or failing push never delays or undoes what caused it. A token
 * Expo reports as `DeviceNotRegistered` (the app was removed) is cleared.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger('Push');
  private readonly pending = new Set<Promise<void>>();
  transport: PushTransport = expoTransport;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
  ) {
    // Pushes still being sent at shutdown read the database: let them finish first.
    prisma.onBeforeDisconnect(() => this.idle());
  }

  /** Queues a push to every phone the account is signed in on; returns at once. */
  notify(
    accountId: string,
    push: { title: string; body: string; data: Record<string, unknown> },
  ): void {
    const task: Promise<void> = this.send(accountId, push)
      .catch((err) =>
        this.logger.warn(`Push to ${accountId} failed: ${String(err)}`),
      )
      .finally(() => this.pending.delete(task));
    this.pending.add(task);
  }

  /** Resolves once the pushes already queued are sent (tests wait on it instead of guessing a delay). */
  async idle() {
    while (this.pending.size) await Promise.all([...this.pending]);
  }

  private async send(
    accountId: string,
    push: { title: string; body: string; data: Record<string, unknown> },
  ) {
    const sessions = await this.prisma.authSession.findMany({
      where: {
        userAccountId: accountId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        pushToken: { not: null },
      },
      select: { pushToken: true },
    });
    const tokens = sessions.map((s) => s.pushToken!);
    if (!tokens.length) return;

    const body = pushBody(push.body);
    const messages: PushMessage[] = tokens.map((to) => ({
      to,
      title: push.title,
      body,
      data: push.data,
      sound: 'default',
    }));
    const accessToken =
      this.config.get('EXPO_ACCESS_TOKEN', { infer: true }) || undefined;

    const gone: string[] = [];
    for (let i = 0; i < messages.length; i += BATCH) {
      const batch = messages.slice(i, i + BATCH);
      const tickets = await this.transport(batch, accessToken);
      tickets.forEach((ticket, j) => {
        if (ticket.details?.error === 'DeviceNotRegistered') {
          gone.push(batch[j].to);
        } else if (ticket.status === 'error') {
          this.logger.warn(`Push refused: ${ticket.message ?? 'unknown'}`);
        }
      });
    }
    if (gone.length) {
      await this.prisma.authSession.updateMany({
        where: { pushToken: { in: gone } },
        data: { pushToken: null },
      });
    }
  }
}
