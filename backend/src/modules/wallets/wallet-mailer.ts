import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { MailComposer } from '../mail/mail-composer';
import { blocksFromLines } from '../mail/mail-layout';
import { MailService } from '../mail/mail.service';
import { NotificationsService } from '../notifications/notifications.service';

const WALLET_PATH = '/account/wallet';

const vnd = (amount: number) =>
  `${new Intl.NumberFormat('vi-VN').format(amount)} ₫`;

/**
 * Tells the customer a free top-up reached the wallet (decision 2026-12-09): one in-app notification and one email.
 * Sent in the background after the credit is committed; failures are logged, the credit stands.
 */
@Injectable()
export class WalletMailer {
  private readonly logger = new Logger(WalletMailer.name);
  private readonly pending = new Set<Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly notifications: NotificationsService,
    private readonly composer: MailComposer,
  ) {
    // Emails still being sent at shutdown read the database: let them finish first.
    prisma.onBeforeDisconnect(() => this.idle());
  }

  topUpReceived(
    customerId: string,
    topUp: { amount: number; balance: number; content: string },
  ) {
    const task: Promise<void> = this.deliver(customerId, topUp).finally(() =>
      this.pending.delete(task),
    );
    this.pending.add(task);
  }

  /** Resolves once the messages already started are sent (tests wait on it instead of guessing a delay). */
  async idle() {
    while (this.pending.size) await Promise.all([...this.pending]);
  }

  private async deliver(
    customerId: string,
    topUp: { amount: number; balance: number; content: string },
  ) {
    try {
      const account = await this.prisma.userAccount.findUnique({
        where: { userAccountId: customerId },
        select: { email: true, fullName: true },
      });
      if (!account) return;
      const subject = `Đã nạp ${vnd(topUp.amount)} vào ví StayReco`;
      const lines = [
        `StayReco đã nhận ${vnd(topUp.amount)} chuyển khoản với nội dung ${topUp.content} và cộng vào ví của bạn.`,
        `Số dư ví: ${vnd(topUp.balance)}.`,
        'Bạn có thể dùng ví để thanh toán trọn một đơn đặt phòng. Tiền trong ví không rút được về tài khoản ngân hàng.',
      ];
      await this.notifications.create({
        userAccountId: customerId,
        type: 'PAYMENT',
        title: subject,
        message: lines.join(' '),
        link: WALLET_PATH,
      });
      await this.mail.send(
        this.composer.compose(account.email, subject, {
          greeting: `Xin chào ${account.fullName},`,
          blocks: [
            ...blocksFromLines(lines),
            {
              action: 'Xem ví',
              url: `${this.composer.webApp()}${WALLET_PATH}`,
            },
          ],
          reason:
            'Bạn nhận email này vì đã nạp tiền vào ví StayReco của tài khoản dùng địa chỉ email này.',
        }),
      );
    } catch (err) {
      this.logger.error(
        `Top-up email to ${customerId} failed: ${(err as Error).message}`,
      );
    }
  }
}
