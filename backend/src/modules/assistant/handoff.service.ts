import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AssistantMessage,
  Conversation,
  EscalateConversationInput,
  HotelConversation,
  HotelConversationListQuery,
  HotelConversationSummary,
  StaffMessageInput,
} from '@stayreco/shared';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { ErrorCode } from '../../common/errors/error-code';
import { isUuid } from '../../common/hotel-access/hotel-access.service';
import { Paginated } from '../../common/http/api-response';
import { pageArgs } from '../../common/http/pagination';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AiSettingsService } from '../ai-settings/ai-settings.service';
import { NotificationsService } from '../notifications/notifications.service';
import { type MessageMeta, toMessage } from './assistant-message';

const notFound = () =>
  new NotFoundException({
    code: ErrorCode.CONVERSATION_NOT_FOUND,
    message: 'Conversation not found',
  });

const conflict = (message: string) =>
  new ConflictException({
    code: ErrorCode.CONVERSATION_STATUS_CONFLICT,
    message,
  });

/** Who handed a conversation over: the customer's button, or the assistant's `escalate_to_staff` tool. */
export type HandoffBy = 'CUSTOMER' | 'ASSISTANT';

const summarySelect = {
  conversationId: true,
  status: true,
  hotelStaffId: true,
  updatedAt: true,
  customer: {
    select: { customerId: true, userAccount: { select: { fullName: true } } },
  },
  hotelStaff: {
    select: { hotelStaffId: true, userAccount: { select: { fullName: true } } },
  },
  // The last thing someone said: the platform's notes are left out of the preview.
  messages: {
    where: { role: { not: 'SYSTEM' } },
    orderBy: { createdAt: 'desc' },
    take: 1,
    select: { role: true, content: true, createdAt: true },
  },
} satisfies Prisma.ConversationSelect;

type SummaryRow = Prisma.ConversationGetPayload<{
  select: typeof summarySelect;
}>;

/**
 * A conversation handed from the assistant to a hotel's staff (decisions C1, C6, H1–H7).
 *
 * The customer (a button) or the assistant (the `escalate_to_staff` tool) hands it to **one hotel**: one the
 * conversation showed or booked, or one the customer has a booking at. From then on the assistant is silent
 * (`ESCALATED`); staff with `CUSTOMER_CARE` see it in their inbox, one of them takes it, answers, and either gives it
 * back to the assistant (`OPEN`) or ends it (`CLOSED`). The owner reads the inbox but does not answer: only staff do,
 * so `conversation.hotel_staff_id` is always the person answering and no column is added.
 *
 * Every step is a conditional update on the status (and the holder), so two staff taking the same conversation, or a
 * close racing a reply, apply once. Each step leaves a `SYSTEM` note the customer reads in the chat.
 */
@Injectable()
export class HandoffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly settings: AiSettingsService,
  ) {}

  // ── The customer's side ───────────────────────────────────

  /** `POST /conversations/:id/escalate`. */
  async escalate(
    customerId: string,
    conversationId: string,
    input: EscalateConversationInput,
  ): Promise<Conversation> {
    if (!isUuid(conversationId)) throw notFound();
    const c = await this.prisma.conversation.findFirst({
      where: { conversationId, customerId },
      select: { status: true, hotelId: true },
    });
    if (!c) throw notFound();
    if (!(await this.settings.settings()).handoffEnabled) {
      throw conflict(
        'Handing chats to the hotel staff is switched off by the admin',
      );
    }
    if (c.status !== 'OPEN') {
      throw conflict(
        c.status === 'ESCALATED'
          ? 'The conversation is already with the hotel staff'
          : 'The conversation is closed; start a new one',
      );
    }
    const hotelId = input.hotelId ?? c.hotelId;
    if (
      !hotelId ||
      !(await this.hotelAllowed(customerId, conversationId, hotelId))
    ) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Choose a hotel from this conversation or one you have booked',
        details: [
          { field: 'hotelId', message: 'not a hotel of this conversation' },
        ],
      });
    }
    await this.prisma.$transaction((tx) =>
      this.handOver(
        tx,
        conversationId,
        hotelId,
        input.reason ?? null,
        'CUSTOMER',
      ),
    );
    await this.tellStaff(conversationId, hotelId, input.reason ?? null);
    return this.customerView(customerId, conversationId);
  }

  /**
   * Whether the customer may hand this conversation to this hotel: the conversation is already about it, showed it
   * on a card or a proposal, or the customer has a booking there. Shared with the assistant's tool, which may only
   * name such a hotel too.
   */
  async hotelAllowed(
    customerId: string,
    conversationId: string | null,
    hotelId: string,
    shownNow: Iterable<string> = [],
  ): Promise<boolean> {
    if (!isUuid(hotelId)) return false;
    if ([...shownNow].includes(hotelId)) return true;
    if (conversationId) {
      const c = await this.prisma.conversation.findUnique({
        where: { conversationId },
        select: { hotelId: true },
      });
      if (c?.hotelId === hotelId) return true;
      const messages = await this.prisma.message.findMany({
        where: { conversationId, role: { in: ['ASSISTANT', 'SYSTEM'] } },
        select: { metadata: true },
      });
      const shown = messages.some((m) => {
        const meta = (m.metadata ?? {}) as MessageMeta;
        return (
          meta.hotels?.some((h) => h.id === hotelId) ||
          meta.proposal?.hotelId === hotelId
        );
      });
      if (shown) return true;
    }
    return (
      (await this.prisma.booking.count({ where: { customerId, hotelId } })) > 0
    );
  }

  /**
   * Hands the conversation over inside the caller's transaction: `OPEN` → `ESCALATED` for this hotel, nobody holding
   * it, and the note the customer reads. Conditional on `OPEN`, so a second hand-over (two clicks, or the button and
   * the assistant at once) fails instead of writing two notes.
   */
  async handOver(
    tx: Prisma.TransactionClient,
    conversationId: string,
    hotelId: string,
    reason: string | null,
    by: HandoffBy,
  ): Promise<void> {
    const { count } = await tx.conversation.updateMany({
      where: { conversationId, status: 'OPEN' },
      data: { status: 'ESCALATED', hotelId, hotelStaffId: null },
    });
    if (!count)
      throw conflict('The conversation is already with the hotel staff');
    const hotel = await tx.hotel.findUniqueOrThrow({
      where: { hotelId },
      select: { name: true },
    });
    await tx.message.create({
      data: {
        conversationId,
        role: 'SYSTEM',
        content: `Đã chuyển cuộc trò chuyện tới nhân viên ${hotel.name}. Trợ lý AI tạm dừng; nhân viên sẽ trả lời bạn ngay khi có thể và bạn sẽ nhận được thông báo.`,
        metadata: { handoff: { hotelId, reason, by } } satisfies MessageMeta,
      },
    });
  }

  /**
   * The customer writes while the conversation is with staff: the message is kept for them, and the answer is a short
   * note instead of the assistant's (the chat screens expect an answer to every message). The holder is told.
   */
  async customerMessage(
    conversationId: string,
    content: string,
  ): Promise<{ message: AssistantMessage; reply: AssistantMessage }> {
    const { question, note, holder } = await this.prisma.$transaction(
      async (tx) => {
        const c = await tx.conversation.update({
          where: { conversationId },
          data: { updatedAt: new Date() },
          select: {
            hotelStaffId: true,
            hotelStaff: {
              select: { userAccount: { select: { fullName: true } } },
            },
          },
        });
        const question = await tx.message.create({
          data: { conversationId, role: 'USER', content },
        });
        const note = await tx.message.create({
          data: {
            conversationId,
            role: 'SYSTEM',
            content: c.hotelStaff
              ? `Đã gửi tới ${c.hotelStaff.userAccount.fullName}.`
              : 'Đã gửi tới nhân viên khách sạn, bạn sẽ được trả lời sớm.',
            createdAt: new Date(question.createdAt.getTime() + 1),
          },
        });
        return { question, note, holder: c.hotelStaffId };
      },
    );
    if (holder) {
      await this.notifications.create({
        userAccountId: holder,
        type: 'SYSTEM',
        title: 'Khách vừa nhắn thêm',
        message: content.slice(0, 200),
        link: `/staff/inbox?conversation=${conversationId}`,
      });
    }
    return { message: toMessage(question), reply: toMessage(note) };
  }

  // ── The staff inbox ───────────────────────────────────────

  /** `GET /hotels/:hotelId/conversations`: the hotel's handed-over conversations, by tab, newest activity first. */
  async list(
    user: AuthUser,
    hotelId: string,
    query: HotelConversationListQuery,
  ): Promise<Paginated<HotelConversationSummary>> {
    const where: Prisma.ConversationWhereInput = {
      hotelId,
      ...{
        waiting: { status: 'ESCALATED' as const, hotelStaffId: null },
        mine: { status: 'ESCALATED' as const, hotelStaffId: user.accountId },
        handling: { status: 'ESCALATED' as const, hotelStaffId: { not: null } },
        closed: { status: 'CLOSED' as const },
      }[query.tab],
    };
    const [rows, total] = await Promise.all([
      this.prisma.conversation.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        ...pageArgs(query),
        select: summarySelect,
      }),
      this.prisma.conversation.count({ where }),
    ]);
    const handoffs = await this.lastHandoffs(rows.map((r) => r.conversationId));
    return Paginated.of(
      rows.map((r) => toSummary(r, handoffs.get(r.conversationId))),
      { ...query, total },
    );
  }

  /** `GET /hotels/:hotelId/conversations/:id`: every message, the assistant's part included. */
  async get(
    hotelId: string,
    conversationId: string,
    /** Only for the answer to a release: the conversation has just left the inbox. */
    left = false,
  ): Promise<HotelConversation> {
    const row = await this.inbox(hotelId, conversationId, left);
    const [messages, handoffs] = await Promise.all([
      this.prisma.message.findMany({
        where: { conversationId },
        orderBy: { createdAt: 'asc' },
      }),
      this.lastHandoffs([conversationId]),
    ]);
    return {
      ...toSummary(row, handoffs.get(conversationId)),
      messages: messages.map(toMessage),
    };
  }

  /** Takes a waiting conversation: one staff member wins, the others get `CONVERSATION_STATUS_CONFLICT`. */
  async takeOver(user: AuthUser, hotelId: string, conversationId: string) {
    const staff = await this.answering(user, hotelId, conversationId);
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.conversation.updateMany({
        where: {
          conversationId,
          hotelId,
          status: 'ESCALATED',
          hotelStaffId: null,
        },
        data: { hotelStaffId: staff.id },
      });
      if (!count) {
        throw conflict(
          'Someone has already taken this conversation, or it is no longer waiting',
        );
      }
      await tx.message.create({
        data: {
          conversationId,
          role: 'SYSTEM',
          content: `${staff.name} đang hỗ trợ bạn.`,
        },
      });
    });
    return this.get(hotelId, conversationId);
  }

  /** The holder answers; the customer is told. */
  async reply(
    user: AuthUser,
    hotelId: string,
    conversationId: string,
    input: StaffMessageInput,
  ): Promise<AssistantMessage> {
    const staff = await this.answering(user, hotelId, conversationId);
    const { message, customerId } = await this.prisma.$transaction(
      async (tx) => {
        const { count } = await tx.conversation.updateMany({
          where: {
            conversationId,
            hotelId,
            status: 'ESCALATED',
            hotelStaffId: staff.id,
          },
          data: { updatedAt: new Date() },
        });
        if (!count) throw conflict('Take the conversation before answering it');
        const message = await tx.message.create({
          data: {
            conversationId,
            role: 'STAFF',
            content: input.content,
            metadata: { staff } satisfies MessageMeta,
          },
        });
        const c = await tx.conversation.findUniqueOrThrow({
          where: { conversationId },
          select: { customerId: true },
        });
        return { message, customerId: c.customerId };
      },
    );
    if (customerId) {
      await this.notifications.create({
        userAccountId: customerId,
        type: 'SYSTEM',
        title: `${staff.name} đã trả lời bạn`,
        message: input.content.slice(0, 200),
        link: `/assistant?conversation=${conversationId}`,
      });
    }
    return toMessage(message);
  }

  /** The holder gives the conversation back to the assistant (`OPEN`); it can be handed over again later. */
  async release(user: AuthUser, hotelId: string, conversationId: string) {
    const staff = await this.answering(user, hotelId, conversationId);
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.conversation.updateMany({
        where: {
          conversationId,
          hotelId,
          status: 'ESCALATED',
          hotelStaffId: staff.id,
        },
        data: { status: 'OPEN', hotelStaffId: null },
      });
      if (!count)
        throw conflict(
          'Only the staff member holding the conversation can give it back',
        );
      await tx.message.create({
        data: {
          conversationId,
          role: 'SYSTEM',
          content: `${staff.name} đã chuyển bạn lại cho trợ lý AI. Cần gặp nhân viên, bạn cứ yêu cầu lại nhé.`,
        },
      });
    });
    return this.get(hotelId, conversationId, true);
  }

  /**
   * Ends the conversation (`CLOSED`): the holder, or anyone with `CUSTOMER_CARE` while nobody holds it (a question
   * answered elsewhere, a message sent by mistake). The customer starts a new conversation to write again.
   */
  async close(user: AuthUser, hotelId: string, conversationId: string) {
    const staff = await this.answering(user, hotelId, conversationId);
    const customerId = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.conversation.updateMany({
        where: {
          conversationId,
          hotelId,
          status: 'ESCALATED',
          OR: [{ hotelStaffId: staff.id }, { hotelStaffId: null }],
        },
        data: { status: 'CLOSED', hotelStaffId: staff.id },
      });
      if (!count)
        throw conflict(
          'Only an open hand-over that is yours or nobody’s can be closed',
        );
      await tx.message.create({
        data: {
          conversationId,
          role: 'SYSTEM',
          content: `${staff.name} đã kết thúc cuộc trò chuyện. Bạn có thể mở cuộc trò chuyện mới với trợ lý bất cứ lúc nào.`,
        },
      });
      const c = await tx.conversation.findUniqueOrThrow({
        where: { conversationId },
        select: { customerId: true },
      });
      return c.customerId;
    });
    if (customerId) {
      await this.notifications.create({
        userAccountId: customerId,
        type: 'SYSTEM',
        title: 'Cuộc trò chuyện với khách sạn đã kết thúc',
        message: `${staff.name} đã kết thúc cuộc trò chuyện.`,
        link: `/assistant?conversation=${conversationId}`,
      });
    }
    return this.get(hotelId, conversationId);
  }

  // ── Helpers ───────────────────────────────────────────────

  /** The customer's own view, as `GET /conversations/:id` answers it. */
  async customerView(
    customerId: string,
    conversationId: string,
  ): Promise<Conversation> {
    const c = await this.prisma.conversation.findFirstOrThrow({
      where: { conversationId, customerId },
      select: {
        conversationId: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        hotel: { select: { hotelId: true, name: true } },
        hotelStaff: { select: { userAccount: { select: { fullName: true } } } },
        messages: { orderBy: { createdAt: 'asc' } },
      },
    });
    const first = c.messages.find((m) => m.role === 'USER');
    return {
      id: c.conversationId,
      status: c.status,
      preview: (first?.content ?? '').slice(0, 120),
      hotel: c.hotel && { id: c.hotel.hotelId, name: c.hotel.name },
      handledBy: c.hotelStaff?.userAccount.fullName ?? null,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
      messages: c.messages.map(toMessage),
    };
  }

  /** Tells the staff who answer customers that a conversation waits; the owner when the hotel has none of them. */
  async tellStaff(
    conversationId: string,
    hotelId: string,
    reason: string | null,
  ) {
    const hotel = await this.prisma.hotel.findUniqueOrThrow({
      where: { hotelId },
      select: {
        name: true,
        hotelPartnerId: true,
        hotelStaffs: {
          where: {
            permissions: { has: 'CUSTOMER_CARE' },
            userAccount: { status: 'ACTIVE' },
          },
          select: { hotelStaffId: true },
        },
      },
    });
    const message = reason
      ? `Lý do: ${reason.slice(0, 180)}`
      : 'Khách cần nhân viên hỗ trợ.';
    const staff = hotel.hotelStaffs.map((s) => s.hotelStaffId);
    for (const userAccountId of staff) {
      await this.notifications.create({
        userAccountId,
        type: 'SYSTEM',
        title: `Khách cần hỗ trợ tại ${hotel.name}`,
        message,
        link: `/staff/inbox?conversation=${conversationId}`,
      });
    }
    if (!staff.length) {
      await this.notifications.create({
        userAccountId: hotel.hotelPartnerId,
        type: 'SYSTEM',
        title: `Khách cần hỗ trợ tại ${hotel.name}`,
        message: `${message} Khách sạn chưa có nhân viên quyền Chăm sóc khách hàng để trả lời: hãy cấp quyền cho một nhân viên.`,
        link: '/partner/staff',
      });
    }
  }

  /** The conversation, checked to be in this hotel's inbox (handed over or closed): otherwise not found. */
  private async inbox(
    hotelId: string,
    conversationId: string,
    anyStatus = false,
  ): Promise<SummaryRow> {
    const row = isUuid(conversationId)
      ? await this.prisma.conversation.findFirst({
          where: {
            conversationId,
            hotelId,
            ...(!anyStatus && { status: { in: ['ESCALATED', 'CLOSED'] } }),
          },
          select: summarySelect,
        })
      : null;
    if (!row) throw notFound();
    return row;
  }

  /** Only staff answer; the owner reads the inbox (decision 2026-11-30). The caller is checked as in the inbox. */
  private async answering(
    user: AuthUser,
    hotelId: string,
    conversationId: string,
  ) {
    if (user.role !== 'HOTEL_STAFF') {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'The owner reads the inbox; staff with CUSTOMER_CARE answer',
      });
    }
    await this.inbox(hotelId, conversationId);
    const account = await this.prisma.userAccount.findUniqueOrThrow({
      where: { userAccountId: user.accountId },
      select: { fullName: true },
    });
    return { id: user.accountId, name: account.fullName };
  }

  /** The latest hand-over note of each conversation: when, and why. */
  private async lastHandoffs(conversationIds: string[]) {
    // A conversation has few platform notes, so they are read and the hand-overs picked here.
    const notes = conversationIds.length
      ? await this.prisma.message.findMany({
          where: { conversationId: { in: conversationIds }, role: 'SYSTEM' },
          orderBy: { createdAt: 'desc' },
          select: { conversationId: true, metadata: true, createdAt: true },
        })
      : [];
    const out = new Map<string, { at: Date; reason: string | null }>();
    for (const n of notes) {
      const meta = (n.metadata ?? {}) as MessageMeta;
      if (!meta.handoff || out.has(n.conversationId)) continue;
      out.set(n.conversationId, {
        at: n.createdAt,
        reason: meta.handoff.reason,
      });
    }
    return out;
  }
}

function toSummary(
  r: SummaryRow,
  handoff: { at: Date; reason: string | null } | undefined,
): HotelConversationSummary {
  const last = r.messages[0];
  return {
    id: r.conversationId,
    status: r.status,
    customer: {
      id: r.customer!.customerId,
      name: r.customer!.userAccount.fullName,
    },
    handledBy: r.hotelStaff && {
      id: r.hotelStaff.hotelStaffId,
      name: r.hotelStaff.userAccount.fullName,
    },
    reason: handoff?.reason ?? null,
    lastMessage: last
      ? {
          role: last.role,
          content: last.content.slice(0, 120),
          createdAt: last.createdAt.toISOString(),
        }
      : null,
    // Still with staff and either nobody has taken it, or the customer wrote last.
    awaitingReply:
      r.status === 'ESCALATED' && (!r.hotelStaffId || last?.role === 'USER'),
    escalatedAt: handoff?.at.toISOString() ?? null,
    updatedAt: r.updatedAt.toISOString(),
  };
}
