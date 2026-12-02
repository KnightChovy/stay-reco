import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { MailComposer } from '../mail/mail-composer';
import { blocksFromLines } from '../mail/mail-layout';
import { MailService } from '../mail/mail.service';
import { NotificationsService } from '../notifications/notifications.service';

export interface AccountMessage {
  /** The account it goes to. */
  accountId: string;
  subject: string;
  lines: string[];
  /** Also an in-app notification opening this path; left out for an account that cannot sign in. */
  link?: string;
}

/**
 * Tells people about the admin's decisions on their account (locked, unlocked, partner suspended or reinstated) and
 * the manager about the decision on a suspension request. Sent in the background like the booking emails; failures are
 * logged, the decision stands.
 */
@Injectable()
export class AccountMailer {
  private readonly logger = new Logger(AccountMailer.name);
  private readonly pending = new Set<Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly notifications: NotificationsService,
    private readonly composer: MailComposer,
  ) {}

  send(...messages: AccountMessage[]) {
    const task: Promise<void> = this.deliver(messages).finally(() =>
      this.pending.delete(task),
    );
    this.pending.add(task);
  }

  /** Resolves once the messages already started are sent (tests wait on it instead of guessing a delay). */
  async idle() {
    while (this.pending.size) await Promise.all([...this.pending]);
  }

  private async deliver(messages: AccountMessage[]) {
    for (const m of messages) {
      try {
        const account = await this.prisma.userAccount.findUnique({
          where: { userAccountId: m.accountId },
          select: { email: true, fullName: true },
        });
        if (!account) continue;
        if (m.link) {
          await this.notifications.create({
            userAccountId: m.accountId,
            type: 'SYSTEM',
            title: m.subject,
            message: m.lines.join(' '),
            link: m.link,
          });
        }
        await this.mail.send(
          this.composer.compose(account.email, m.subject, {
            greeting: `Xin chào ${account.fullName},`,
            blocks: [
              ...blocksFromLines(m.lines),
              ...(m.link
                ? [
                    {
                      action: 'Xem chi tiết',
                      url: `${this.composer.webApp()}${m.link}`,
                    },
                  ]
                : []),
            ],
            reason:
              'Bạn nhận email này vì đây là thông báo về tài khoản StayReco dùng địa chỉ email này.',
          }),
        );
      } catch (err) {
        this.logger.error(
          `Account message to ${m.accountId} failed: ${String(err)}`,
        );
      }
    }
  }
}
