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
import { conversationSelect, handlerOf, toMessage } from './assistant.service';

/**
 * Whose inbox: a hotel's front desk (chats about the customer's bookings at that hotel), or StayReco's support (chats
 * handed to the platform).
 */
export type InboxScope =
  { kind: 'HOTEL'; hotelId: string } | { kind: 'PLATFORM' };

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
 * The two inboxes of the assistant's chats (SRS 3.8.1, UC40, UC41), modelled on Booking.com keeping customer service
 * apart from messaging the property:
 *
 * - a hotel's front desk sees the chats about the customer's bookings at that hotel (the AI's, which it may take over
 *   to answer itself, and those handed to it), never a chat merely browsing its rooms;
 * - StayReco's support (platform managers) sees the chats handed to the platform: account, payment, refunds,
 *   disputes, anything the AI could not settle.
 *
 * A person takes a chat over (the AI stops), writes to the customer, and hands it back.
 */
@Injectable()
export class InboxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HotelAccessService,
    private readonly notifications: NotificationsService,
  ) {}

  /** A hotel's inbox: the owner, or staff with CUSTOMER_CARE. The platform's: its managers (checked by the route). */
  private async assertScope(user: AuthUser, scope: InboxScope) {
    if (scope.kind === 'PLATFORM') return;
    const access = await this.access.assertResource(
      user,
      scope.hotelId,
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

  private scopeWhere(scope: InboxScope): Prisma.ConversationWhereInput {
    return scope.kind === 'PLATFORM'
      ? { supportTarget: 'PLATFORM' }
      : {
          booking: { hotelId: scope.hotelId },
          OR: [{ supportTarget: null }, { supportTarget: 'HOTEL' }],
        };
  }

  private filterOf(
    user: AuthUser,
    filter: InboxQuery['filter'],
  ): Prisma.ConversationWhereInput {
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
    scope: InboxScope,
    query: InboxQuery,
  ): Promise<Paginated<InboxConversationSummary>> {
    await this.assertScope(user, scope);
    const where: Prisma.ConversationWhereInput = {
      AND: [this.scopeWhere(scope), this.filterOf(user, query.filter)],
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

  async count(user: AuthUser, scope: InboxScope): Promise<InboxCount> {
    await this.assertScope(user, scope);
    const base = this.scopeWhere(scope);
    const [waiting, mine] = await Promise.all([
      this.prisma.conversation.count({
        where: { AND: [base, this.filterOf(user, 'waiting')] },
      }),
      this.prisma.conversation.count({
        where: { AND: [base, this.filterOf(user, 'mine')] },
      }),
    ]);
    return { waiting, mine };
  }

  private async load(scope: InboxScope, conversationId: string) {
    const row = isUuid(conversationId)
      ? await this.prisma.conversation.findFirst({
          where: { AND: [{ conversationId }, this.scopeWhere(scope)] },
          select: summarySelect,
        })
      : null;
    if (!row) throw conversationNotFound();
    return row;
  }

  /** The thread, the customer, and the booking it is about (else the customer's latest, at this hotel for a hotel). */
  async detail(
    user: AuthUser,
    scope: InboxScope,
    conversationId: string,
  ): Promise<InboxConversation> {
    await this.assertScope(user, scope);
    const row = await this.load(scope, conversationId);
    const messages = await this.prisma.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'asc' },
    });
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
      booking: await this.bookingOf(row, scope),
    };
  }

  private async bookingOf(
    c: SummaryRow,
    scope: InboxScope,
  ): Promise<InboxBooking | null> {
    if (!c.customerId) return null;
    const atHotel = scope.kind === 'HOTEL' ? { hotelId: scope.hotelId } : {};
    const b = await this.prisma.booking.findFirst({
      where: c.bookingId
        ? { bookingId: c.bookingId, ...atHotel }
        : { customerId: c.customerId, ...atHotel },
      orderBy: { createdAt: 'desc' },
      select: {
        bookingId: true,
        status: true,
        checkInDate: true,
        checkOutDate: true,
        numGuests: true,
        specialRequests: true,
        hotel: { select: { name: true } },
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
    if (!b) return null;
    return {
      id: b.bookingId,
      code: b.invoice?.invoiceNumber ?? '',
      hotelName: b.hotel.name,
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

  /** Who the customer reads as having joined: the hotel's front desk, or StayReco's support. */
  private teamOf(row: SummaryRow, scope: InboxScope) {
    return scope.kind === 'PLATFORM'
      ? 'đội hỗ trợ StayReco'
      : `lễ tân ${row.booking?.hotel.name ?? 'khách sạn'}`;
  }

  /**
   * The caller answers instead of the AI (UC41). Conditional on nobody having taken it: two people pressing at once,
   * one gets it. The customer sees who joined.
   */
  async takeOver(
    user: AuthUser,
    scope: InboxScope,
    conversationId: string,
    meta: RequestMeta = {},
  ): Promise<InboxConversation> {
    await this.assertScope(user, scope);
    const row = await this.load(scope, conversationId);
    const { count } = await this.prisma.conversation.updateMany({
      where: { conversationId, handledById: null },
      data: {
        handledById: user.accountId,
        takenOverAt: new Date(),
        supportTarget: scope.kind,
        status: 'ESCALATED',
      },
    });
    if (!count) throw handlerConflict('Someone else answers this chat');
    const name = await this.nameOf(user.accountId);
    const team = this.teamOf(row, scope);
    await this.prisma.message.create({
      data: {
        conversationId,
        role: 'SYSTEM',
        content: `${name} (${team}) đã tham gia cuộc trò chuyện. Trợ lý AI tạm dừng.`,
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
        title: `${team[0].toUpperCase()}${team.slice(1)} đang hỗ trợ bạn`,
        message: `${name} đã tham gia cuộc trò chuyện với trợ lý.`,
        link: `/assistant?c=${conversationId}`,
      });
    }
    return this.detail(user, scope, conversationId);
  }

  /** A message to the customer, only from the person who took the chat over. */
  async send(
    user: AuthUser,
    scope: InboxScope,
    conversationId: string,
    content: string,
  ): Promise<InboxConversation> {
    await this.assertScope(user, scope);
    const row = await this.load(scope, conversationId);
    if (row.handledById !== user.accountId) {
      throw handlerConflict(
        row.handledById
          ? 'Someone else answers this chat'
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
          metadata: { author: name, team: scope.kind },
        },
      }),
      this.prisma.conversation.update({
        where: { conversationId },
        data: { updatedAt: new Date() },
      }),
    ]);
    // Told once per reply streak, not for every line.
    if (row.customerId && last?.role !== 'STAFF') {
      const team = this.teamOf(row, scope);
      await this.notifications.create({
        userAccountId: row.customerId,
        type: 'SYSTEM',
        title: `${team[0].toUpperCase()}${team.slice(1)} đã trả lời bạn`,
        message: content.slice(0, 200),
        link: `/assistant?c=${conversationId}`,
      });
    }
    return this.detail(user, scope, conversationId);
  }

  /** Back to the AI: it answers the next message again, with the replies of the person in its history. */
  async handBack(
    user: AuthUser,
    scope: InboxScope,
    conversationId: string,
    meta: RequestMeta = {},
  ): Promise<InboxConversation> {
    await this.assertScope(user, scope);
    await this.load(scope, conversationId);
    const { count } = await this.prisma.conversation.updateMany({
      where: { conversationId, handledById: user.accountId },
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
        content: 'Cuộc trò chuyện đã được chuyển lại cho trợ lý AI.',
      },
    });
    await this.log(
      AuditAction.CONVERSATION_HANDED_BACK,
      user,
      conversationId,
      meta,
    );
    return this.detail(user, scope, conversationId);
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
    const actor =
      user.role === 'HOTEL_STAFF'
        ? { hotelStaffId: user.accountId }
        : user.role === 'PLATFORM_MANAGER'
          ? { platformManagerId: user.accountId }
          : { hotelPartnerId: user.accountId };
    return this.prisma.auditLog.create({
      data: {
        action,
        ...actor,
        entityType: 'conversation',
        entityId: conversationId,
        ipAddress: meta.ip,
      },
    });
  }
}
