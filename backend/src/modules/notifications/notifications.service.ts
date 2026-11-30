import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  Notification,
  NotificationListQuery,
  ReadAllResult,
  UnreadCount,
} from '@stayreco/shared';
import { ErrorCode } from '../../common/errors/error-code';
import { Paginated } from '../../common/http/api-response';
import { pageArgs } from '../../common/http/pagination';
import { isUuid } from '../../common/hotel-access/hotel-access.service';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import {
  type Notification as NotificationRow,
  type NotificationType,
  Prisma,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PushService } from './push.service';

/** One in-app notification to write; `link` is the app path it opens. */
export interface NewNotification {
  userAccountId: string;
  type: NotificationType;
  title: string;
  message: string;
  link: string | null;
}

const toNotification = (n: NotificationRow): Notification => ({
  id: n.notificationId,
  type: n.type,
  title: n.title,
  message: n.message,
  link: n.link,
  isRead: n.isRead,
  createdAt: n.createdAt.toISOString(),
});

/**
 * In-app notifications (decision O12): written next to the booking, refund and change-request emails, read by every
 * signed-in role from `/me/notifications`. A notification is only ever visible to its recipient.
 */
@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
  ) {}

  /** Writes the in-app notification, then pushes it to the recipient's phones in the background. */
  async create(notification: NewNotification) {
    const created = await this.prisma.notification.create({
      data: {
        ...notification,
        // The column is VARCHAR(255); email subjects stay well below it, but never fail on a long one.
        title: notification.title.slice(0, 255),
      },
      select: { notificationId: true },
    });
    this.push.notify(notification.userAccountId, {
      title: notification.title,
      body: notification.message,
      data: {
        notificationId: created.notificationId,
        type: notification.type,
        link: notification.link,
      },
    });
  }

  /**
   * Keeps the phone's push token on the caller's session. A token belongs to one session: the one that registered it
   * last, so a phone that signs in to another account stops getting the first one's pushes.
   */
  async setPushToken(user: AuthUser, token: string) {
    const write = () =>
      this.prisma.$transaction([
        this.prisma.authSession.updateMany({
          where: { pushToken: token, NOT: { authSessionId: user.sessionId } },
          data: { pushToken: null },
        }),
        this.prisma.authSession.updateMany({
          where: {
            authSessionId: user.sessionId,
            userAccountId: user.accountId,
          },
          data: { pushToken: token },
        }),
      ]);
    try {
      await write();
    } catch (err) {
      // Two sessions registering the same phone at once: the unique key refused one; the second try settles it.
      if (
        !(err instanceof Prisma.PrismaClientKnownRequestError) ||
        err.code !== 'P2002'
      ) {
        throw err;
      }
      await write();
    }
  }

  /** Stops the pushes to the phone of the caller's session (the app turned notifications off). */
  async clearPushToken(user: AuthUser) {
    await this.prisma.authSession.updateMany({
      where: { authSessionId: user.sessionId, userAccountId: user.accountId },
      data: { pushToken: null },
    });
  }

  /** Newest first; `unread=true` keeps only the unread ones (`false` or nothing lists all); `type` keeps those kinds. */
  async list(
    accountId: string,
    query: NotificationListQuery,
  ): Promise<Paginated<Notification>> {
    const where = {
      userAccountId: accountId,
      ...(query.unread && { isRead: false }),
      ...(query.type && { type: { in: query.type } }),
    } satisfies Prisma.NotificationWhereInput;
    const [rows, total] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { notificationId: 'asc' }],
        ...pageArgs(query),
      }),
      this.prisma.notification.count({ where }),
    ]);
    return Paginated.of(rows.map(toNotification), { ...query, total });
  }

  async unreadCount(accountId: string): Promise<UnreadCount> {
    return {
      count: await this.prisma.notification.count({
        where: { userAccountId: accountId, isRead: false },
      }),
    };
  }

  /** Marking a read notification again is fine; someone else's is not found. */
  async markRead(
    accountId: string,
    notificationId: string,
  ): Promise<Notification> {
    const { count } = isUuid(notificationId)
      ? await this.prisma.notification.updateMany({
          where: { notificationId, userAccountId: accountId },
          data: { isRead: true },
        })
      : { count: 0 };
    if (!count) {
      throw new NotFoundException({
        code: ErrorCode.NOTIFICATION_NOT_FOUND,
        message: 'Notification not found',
      });
    }
    return toNotification(
      await this.prisma.notification.findUniqueOrThrow({
        where: { notificationId },
      }),
    );
  }

  async markAllRead(accountId: string): Promise<ReadAllResult> {
    const { count } = await this.prisma.notification.updateMany({
      where: { userAccountId: accountId, isRead: false },
      data: { isRead: true },
    });
    return { updated: count };
  }
}
