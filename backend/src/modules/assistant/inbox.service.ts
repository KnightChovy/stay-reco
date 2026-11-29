import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  InboxBooking,
  InboxConversation,
  InboxConversationSummary,
  InboxCount,
  InboxQuery,
} from '@stayreco/shared';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import type { RequestMeta } from '../../common/decorators/request-meta.decorator';
import { ErrorCode } from '../../common/errors/error-code';
import { toCalendarDate } from '../../common/http/calendar-date';
import { Paginated } from '../../common/http/api-response';
import { pageArgs } from '../../common/http/pagination';
import {
  HotelAccessService,
  isUuid,
} from '../../common/hotel-access/hotel-access.service';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditAction } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  type ConversationRow,
  conversationSelect,
  handlerOf,
  toMessage,
} from './assistant.service';

const conversationNotFound = () =>
  new NotFoundException({
    code: ErrorCode.CONVERSATION_NOT_FOUND,
    message: 'Conversation not found',
  });
const handlerConflict = (message: string) =>
  new ConflictException({
    code: ErrorCode.CONVERSATION_HANDLER_CONFLICT,
    message,
  });

const summarySelect = {
  ...conversationSelect,
  customer: {
    select: {
      userAccount: { select: { fullName: true, email: true, phone: true } },
    },
  },
  booking: { select: { invoice: { select: { invoiceNumber: true } } } },
  messages: {
    orderBy: { createdAt: 'desc' },
    take: 1,
    select: { role: true, content: true, createdAt: true },
  },
} satisfies Prisma.ConversationSelect;
type SummaryRow = Prisma.ConversationGetPayload<{
  select: typeof summarySelect;
}>;

function toSummary(c: SummaryRow): InboxConversationSummary {
  const last = c.messages[0];
  return {
    id: c.conversationId,
    customerName: c.customer?.userAccount.fullName ?? 'Khách',
    handler: handlerOf(c),
    reason: c.handoffReason,
    lastMessage: last
      ? {
          role: last.role,
          content: last.content.slice(0, 200),
          createdAt: last.createdAt.toISOString(),
        }
      : null,
    bookingCode: c.booking?.invoice?.invoiceNumber ?? null,
    updatedAt: c.updatedAt.toISOString(),
  };
}

/**
 * The hotel's Unified Inbox (SRS 3.8.1, UC40, UC41): every assistant chat about the hotel, those that asked for a
 * person first. A staff member with CUSTOMER_CARE (or the owner) watches the AI's chats, takes one over (the AI stops
 * answering it), writes to the customer, and hands it back. Only the hotel's own chats are visible.
 */
@Injectable()
export class InboxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HotelAccessService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Owner, or staff with CUSTOMER_CARE. */
  private async assertCare(user: AuthUser, hotelId: string | null | undefined) {
    const access = await this.access.assertResource(
      user,
      hotelId,
      'member',
      conversationNotFound,
    );
    if (
      access.role === 'STAFF' &&
      !access.permissions.includes('CUSTOMER_CARE')
    ) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'The inbox is for the owner and staff with CUSTOMER_CARE',
      });
    }
  }

  private filterOf(user: AuthUser, filter: InboxQuery['filter']) {
    switch (filter) {
      case 'waiting':
        return { handledById: null, handoffRequestedAt: { not: null } };
      case 'mine':
        return { handledById: user.accountId };
      case 'ai':
        return { handledById: null, handoffRequestedAt: null };
      default:
        return {};
    }
  }

  async list(
    user: AuthUser,
    hotelId: string,
    query: InboxQuery,
  ): Promise<Paginated<InboxConversationSummary>> {
    await this.assertCare(user, hotelId);
    const where: Prisma.ConversationWhereInput = {
      hotelId,
      ...this.filterOf(user, query.filter),
    };
    const [rows, total] = await Promise.all([
      this.prisma.conversation.findMany({
        where,
        select: summarySelect,
        // Those that asked for a person on top (3.8.1), then the latest.
        orderBy: [
          { handoffRequestedAt: { sort: 'desc', nulls: 'last' } },
          { updatedAt: 'desc' },
        ],
        ...pageArgs(query),
      }),
      this.prisma.conversation.count({ where }),
    ]);
    return Paginated.of(rows.map(toSummary), { ...query, total });
  }

  async count(user: AuthUser, hotelId: string): Promise<InboxCount> {
    await this.assertCare(user, hotelId);
    const [waiting, mine] = await Promise.all([
      this.prisma.conversation.count({
        where: { hotelId, ...this.filterOf(user, 'waiting') },
      }),
      this.prisma.conversation.count({
        where: { hotelId, ...this.filterOf(user, 'mine') },
      }),
    ]);
    return { waiting, mine };
  }

  private async load(hotelId: string, conversationId: string) {
    const row = isUuid(conversationId)
      ? await this.prisma.conversation.findFirst({
          where: { conversationId, hotelId },
          select: summarySelect,
        })
      : null;
    if (!row) throw conversationNotFound();
    return row;
  }

  /** The thread, the customer, and the booking it is about (else the customer's latest at the hotel). */
  async detail(
    user: AuthUser,
    hotelId: string,
    conversationId: string,
  ): Promise<InboxConversation> {
    await this.assertCare(user, hotelId);
    const row = await this.load(hotelId, conversationId);
    const messages = await this.prisma.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'asc' },
    });
    const booking = await this.bookingOf(row, hotelId);
    const account = row.customer?.userAccount;
    return {
      ...toSummary(row),
      handledByMe: row.handledById === user.accountId,
      customer: {
        name: account?.fullName ?? 'Khách',
        email: account?.email ?? '',
        phone: account?.phone ?? null,
      },
      messages: messages.map(toMessage),
      booking,
    };
  }

  private async bookingOf(
    c: ConversationRow,
    hotelId: string,
  ): Promise<InboxBooking | null> {
    const b = await this.prisma.booking.findFirst({
      where: c.bookingId
        ? { bookingId: c.bookingId, hotelId }
        : { customerId: c.customerId ?? undefined, hotelId },
      orderBy: { createdAt: 'desc' },
      select: {
        bookingId: true,
        status: true,
        checkInDate: true,
        checkOutDate: true,
        numGuests: true,
        specialRequests: true,
        invoice: {
          select: {
            invoiceNumber: true,
            totalAmount: true,
            paymentStatus: true,
          },
        },
        items: {
          select: { numRooms: true, roomType: { select: { name: true } } },
        },
      },
    });
    if (!b || !c.customerId) return null;
    return {
      id: b.bookingId,
      code: b.invoice?.invoiceNumber ?? '',
      status: b.status,
      paymentStatus: b.invoice?.paymentStatus ?? null,
      checkIn: toCalendarDate(b.checkInDate),
      checkOut: toCalendarDate(b.checkOutDate),
      guests: b.numGuests ?? 0,
      rooms: b.items.map((i) => ({
        roomTypeName: i.roomType.name,
        quantity: i.numRooms,
      })),
      total: b.invoice?.totalAmount.toNumber() ?? 0,
      specialRequests: b.specialRequests,
    };
  }

  /**
   * The caller answers instead of the AI (UC41). Conditional on nobody having taken it: two staff pressing at once,
   * one gets it. The customer sees who joined.
   */
  async takeOver(
    user: AuthUser,
    hotelId: string,
    conversationId: string,
    meta: RequestMeta = {},
  ): Promise<InboxConversation> {
    await this.assertCare(user, hotelId);
    const row = await this.load(hotelId, conversationId);
    const { count } = await this.prisma.conversation.updateMany({
      where: { conversationId, hotelId, handledById: null },
      data: {
        handledById: user.accountId,
        takenOverAt: new Date(),
        status: 'ESCALATED',
      },
    });
    if (!count) throw handlerConflict('Another staff member answers this chat');
    const name = await this.nameOf(user.accountId);
    await this.prisma.message.create({
      data: {
        conversationId,
        role: 'SYSTEM',
        content: `${name}, nhân viên của ${row.hotel?.name ?? 'khách sạn'}, đã tham gia cuộc trò chuyện. Trợ lý AI tạm dừng.`,
      },
    });
    await this.log(
      AuditAction.CONVERSATION_TAKEN_OVER,
      user,
      conversationId,
      meta,
    );
    if (row.customerId) {
      await this.notifications.create({
        userAccountId: row.customerId,
        type: 'SYSTEM',
        title: `${row.hotel?.name ?? 'Khách sạn'} đang hỗ trợ bạn`,
        message: `${name} đã tham gia cuộc trò chuyện với trợ lý.`,
        link: `/assistant?c=${conversationId}`,
      });
    }
    return this.detail(user, hotelId, conversationId);
  }

  /** A message to the customer, only from the staff member who took the chat over. */
  async send(
    user: AuthUser,
    hotelId: string,
    conversationId: string,
    content: string,
  ): Promise<InboxConversation> {
    await this.assertCare(user, hotelId);
    const row = await this.load(hotelId, conversationId);
    if (row.handledById !== user.accountId) {
      throw handlerConflict(
        row.handledById
          ? 'Another staff member answers this chat'
          : 'Take the chat over first',
      );
    }
    const name = await this.nameOf(user.accountId);
    const last = row.messages[0];
    await this.prisma.$transaction([
      this.prisma.message.create({
        data: {
          conversationId,
          role: 'STAFF',
          content,
          metadata: { author: name },
        },
      }),
      this.prisma.conversation.update({
        where: { conversationId },
        data: { updatedAt: new Date() },
      }),
    ]);
    // Told once per reply streak, not for every line.
    if (row.customerId && last?.role !== 'STAFF') {
      await this.notifications.create({
        userAccountId: row.customerId,
        type: 'SYSTEM',
        title: `${row.hotel?.name ?? 'Khách sạn'} đã trả lời bạn`,
        message: content.slice(0, 200),
        link: `/assistant?c=${conversationId}`,
      });
    }
    return this.detail(user, hotelId, conversationId);
  }

  /** Back to the AI: it answers the next message again, with the staff's replies in its history. */
  async handBack(
    user: AuthUser,
    hotelId: string,
    conversationId: string,
    meta: RequestMeta = {},
  ): Promise<InboxConversation> {
    await this.assertCare(user, hotelId);
    await this.load(hotelId, conversationId);
    const { count } = await this.prisma.conversation.updateMany({
      where: { conversationId, hotelId, handledById: user.accountId },
      data: {
        handledById: null,
        takenOverAt: null,
        handoffRequestedAt: null,
        handoffReason: null,
        status: 'OPEN',
      },
    });
    if (!count)
      throw handlerConflict('Only who took the chat over hands it back');
    await this.prisma.message.create({
      data: {
        conversationId,
        role: 'SYSTEM',
        content: 'Nhân viên đã chuyển cuộc trò chuyện lại cho trợ lý AI.',
      },
    });
    await this.log(
      AuditAction.CONVERSATION_HANDED_BACK,
      user,
      conversationId,
      meta,
    );
    return this.detail(user, hotelId, conversationId);
  }

  private async nameOf(accountId: string) {
    const a = await this.prisma.userAccount.findUnique({
      where: { userAccountId: accountId },
      select: { fullName: true },
    });
    return a?.fullName ?? 'Nhân viên';
  }

  private log(
    action: AuditAction,
    user: AuthUser,
    conversationId: string,
    meta: RequestMeta,
  ) {
    return this.prisma.auditLog.create({
      data: {
        action,
        ...(user.role === 'HOTEL_STAFF'
          ? { hotelStaffId: user.accountId }
          : { hotelPartnerId: user.accountId }),
        entityType: 'conversation',
        entityId: conversationId,
        ipAddress: meta.ip,
      },
    });
  }
}
