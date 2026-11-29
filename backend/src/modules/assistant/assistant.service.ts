import type { Content, Part } from '@google/genai';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type {
  AssistantHotel,
  AssistantMessage,
  AssistantReply,
  Booking,
  BookingProposal,
  CancellationProposal,
  Conversation,
  ConversationHandler,
  ConversationSummary,
  RequestStaffInput,
  SendAssistantMessageInput,
} from '@stayreco/shared';
import type { RequestMeta } from '../../common/decorators/request-meta.decorator';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { ErrorCode } from '../../common/errors/error-code';
import { isUuid } from '../../common/hotel-access/hotel-access.service';
import { todayInVietnam } from '../../common/http/calendar-date';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { BookingCancellationService } from '../bookings/booking-cancellation.service';
import { BookingsService } from '../bookings/bookings.service';
import { AiSettingsService } from '../ai-settings/ai-settings.service';
import { AuditAction } from '../audit/audit.service';
import { AiService } from '../marketing/ai.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  maskCardNumbers,
  splitSuggestions,
  stripInternalNotes,
} from './assistant-text';
import { systemPrompt } from './assistant.prompt';
import {
  AssistantTools,
  KNOWLEDGE_TOOL,
  STAFF_TOOL,
  TOOL_DECLARATIONS,
  type ToolCustomer,
  type TurnState,
} from './assistant.tools';

/** Tool rounds per customer message. A search, a look at the rooms and a proposal is three; five leaves slack. */
const MAX_TOOL_ROUNDS = 5;
/** Earlier messages sent back to the model. Older ones rarely matter and every one is paid for on every turn. */
const HISTORY = 20;

/** What a stored message carries besides its text (`message.metadata`). */
interface MessageMeta {
  hotels?: AssistantHotel[];
  proposal?: BookingProposal & { claimedAt?: string };
  cancellation?: CancellationProposal & { claimedAt?: string };
  /** Room types the tools looked at this turn: replayed to the model, not shown to the customer. */
  roomTypes?: { id: string; hotelName: string; name: string }[];
  suggestions?: string[];
  askTrip?: AssistantMessage['askTrip'];
  feedback?: AssistantMessage['feedback'];
  /** Knowledge the answer was written from. */
  sources?: AssistantMessage['sources'];
  /** Who wrote a STAFF message, and for whom (StayReco support or the hotel). */
  author?: string;
  team?: 'PLATFORM' | 'HOTEL';
}

/**
 * What a streamed turn reports while it runs (POST …/stream): what the assistant is doing, the answer's text as it
 * is written, and `onReset` when text already sent belongs to a round that turned into tool calls after all.
 */
export interface TurnEvents {
  onStatus: (text: string) => void;
  onText: (text: string) => void;
  onReset: () => void;
}

/** What the customer reads while a tool runs, in place of the dots. */
const TOOL_STATUS: Record<string, string> = {
  search_hotels: 'Đang tìm phòng còn trống…',
  recommend_hotels: 'Đang chọn khách sạn hợp với bạn…',
  get_hotel_rooms: 'Đang xem các loại phòng…',
  propose_booking: 'Đang tính giá…',
  propose_cancellation: 'Đang tính phí huỷ…',
  my_vouchers: 'Đang xem mã giảm giá của bạn…',
  my_wallet: 'Đang xem ví và điểm của bạn…',
  my_bookings: 'Đang xem các chuyến đi của bạn…',
  search_knowledge: 'Đang tra cứu chính sách…',
  request_staff: 'Đang chuyển cho người hỗ trợ…',
};

/** What a conversation row needs to say who answers it (3.8.1). */
export const conversationSelect = {
  conversationId: true,
  customerId: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  hotelId: true,
  bookingId: true,
  supportTarget: true,
  handledById: true,
  handoffRequestedAt: true,
  handoffReason: true,
  hotel: { select: { name: true } },
  handledBy: { select: { fullName: true } },
  booking: {
    select: {
      bookingId: true,
      hotelId: true,
      status: true,
      invoice: { select: { invoiceNumber: true } },
      hotel: { select: { name: true } },
    },
  },
} satisfies Prisma.ConversationSelect;
export type ConversationRow = Prisma.ConversationGetPayload<{
  select: typeof conversationSelect;
}>;

/** A booking whose hotel's front desk a customer can write to: confirmed, or the stay in progress. */
export const MESSAGEABLE_BOOKING = ['CONFIRMED', 'CHECKED_IN'] as const;

/**
 * The AI answers; a person was asked for and nobody took it yet; or a person answers (UC41), from StayReco's support
 * or from the front desk of the booking's hotel.
 */
export function handlerOf(c: ConversationRow): ConversationHandler {
  const toHotel = c.supportTarget === 'HOTEL' && c.booking;
  return {
    mode: c.handledById ? 'STAFF' : c.handoffRequestedAt ? 'WAITING' : 'AI',
    target: c.supportTarget,
    hotelId: toHotel ? c.booking!.hotelId : c.hotelId,
    hotelName: toHotel ? c.booking!.hotel.name : (c.hotel?.name ?? null),
    staffName: c.handledBy?.fullName ?? null,
    requestedAt: c.handoffRequestedAt?.toISOString() ?? null,
    booking: c.booking
      ? {
          id: c.booking.bookingId,
          code: c.booking.invoice?.invoiceNumber ?? '',
          hotelName: c.booking.hotel.name,
          canMessageHotel: (MESSAGEABLE_BOOKING as readonly string[]).includes(
            c.booking.status,
          ),
        }
      : null,
  };
}

/** Where a handoff goes: StayReco's support, or the hotel of one of the customer's bookings. */
export type HandoffTarget =
  | { target: 'PLATFORM' }
  | {
      target: 'HOTEL';
      bookingId: string;
      bookingCode: string;
      hotelId: string;
      hotelName: string;
    };

const handoffNotAllowed = (message: string) =>
  new ConflictException({ code: ErrorCode.HANDOFF_NOT_ALLOWED, message });

const conversationNotFound = () =>
  new NotFoundException({
    code: ErrorCode.CONVERSATION_NOT_FOUND,
    message: 'Conversation not found',
  });

const messageNotFound = () =>
  new NotFoundException({
    code: ErrorCode.MESSAGE_NOT_FOUND,
    message: 'Message not found',
  });

/**
 * The customer assistant: a chat that answers from the platform's own data and ends, when the customer wants, in a
 * booking they confirm themselves.
 *
 * Each customer message is one request: the history is replayed to the model with the tools of AssistantTools, the
 * tools it asks for are run, and the loop stops at a text answer. Only then are the customer's message and the reply
 * stored, together, so a failed turn (budget, model down) leaves no half-answered question behind.
 */
@Injectable()
export class AssistantService {
  private readonly logger = new Logger(AssistantService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiService,
    private readonly tools: AssistantTools,
    private readonly bookings: BookingsService,
    private readonly cancellations: BookingCancellationService,
    private readonly settings: AiSettingsService,
    private readonly notifications: NotificationsService,
  ) {}

  async listMine(customerId: string): Promise<ConversationSummary[]> {
    const rows = await this.prisma.conversation.findMany({
      where: { customerId },
      orderBy: { updatedAt: 'desc' },
      take: 50,
      select: {
        conversationId: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        messages: {
          where: { role: 'USER' },
          orderBy: { createdAt: 'asc' },
          take: 1,
          select: { content: true },
        },
      },
    });
    return rows.map((c) => ({
      id: c.conversationId,
      status: c.status,
      preview: (c.messages[0]?.content ?? '').slice(0, 120),
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    }));
  }

  async get(customerId: string, conversationId: string): Promise<Conversation> {
    const c = await this.own(customerId, conversationId);
    const messages = await this.prisma.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'asc' },
    });
    const firstQuestion = messages.find((m) => m.role === 'USER');
    return {
      id: c.conversationId,
      status: c.status,
      preview: (firstQuestion?.content ?? '').slice(0, 120),
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
      handler: handlerOf(c),
      messages: messages.map(toMessage),
    };
  }

  /**
   * The customer asks for a person: StayReco's support by default (account, payment, refunds, disputes), or the front
   * desk of the hotel of one of their bookings (`HOTEL`, the booking confirmed or in progress), as Booking.com keeps
   * customer service apart from messaging the property. The AI stops answering until the person hands it back.
   */
  async requestStaff(
    user: AuthUser,
    conversationId: string,
    input: RequestStaffInput,
    meta: RequestMeta = {},
  ): Promise<Conversation> {
    const c = await this.own(user.accountId, conversationId);
    if (!(await this.settings.settings()).handoffEnabled) {
      throw handoffNotAllowed('Handing chats to a person is switched off');
    }
    if (handlerOf(c).mode !== 'AI') {
      throw handoffNotAllowed('A person already answers or is asked for');
    }
    const to: HandoffTarget =
      input.target === 'HOTEL'
        ? await this.hotelOfBooking(
            user.accountId,
            input.bookingId ?? c.bookingId,
          )
        : { target: 'PLATFORM' };
    await this.handOff(user.accountId, conversationId, to, input.reason, meta);
    return this.get(user.accountId, conversationId);
  }

  /**
   * "Nhắn khách sạn" on the booking page: the chat about that booking (the latest, else a new one) goes to the
   * hotel's front desk, with the customer's first message if given.
   */
  async messageHotel(
    user: AuthUser,
    bookingId: string,
    content: string | undefined,
    meta: RequestMeta = {},
  ): Promise<Conversation> {
    const to = await this.hotelOfBooking(user.accountId, bookingId);
    if (!(await this.settings.settings()).handoffEnabled) {
      throw handoffNotAllowed('Handing chats to a person is switched off');
    }
    const existing = await this.prisma.conversation.findFirst({
      where: {
        customerId: user.accountId,
        bookingId,
        status: { not: 'CLOSED' },
      },
      orderBy: { updatedAt: 'desc' },
      select: conversationSelect,
    });
    let conversationId = existing?.conversationId;
    if (!conversationId) {
      ({ conversationId } = await this.prisma.conversation.create({
        data: {
          customerId: user.accountId,
          channel: 'WEB',
          bookingId,
          hotelId: to.target === 'HOTEL' ? to.hotelId : null,
        },
        select: { conversationId: true },
      }));
    }
    const current =
      existing ?? (await this.own(user.accountId, conversationId));
    const handler = handlerOf(current);
    // Already with this hotel's front desk: only the message is added.
    if (!(handler.mode !== 'AI' && current.supportTarget === 'HOTEL')) {
      if (handler.mode !== 'AI') {
        throw handoffNotAllowed('StayReco support answers this chat now');
      }
      await this.handOff(user.accountId, conversationId, to, content, meta);
    }
    if (content) {
      await this.prisma.message.create({
        data: { conversationId, role: 'USER', content },
      });
    }
    return this.get(user.accountId, conversationId);
  }

  /** The customer's booking whose hotel can be messaged; 409 otherwise (not theirs, not confirmed or in progress). */
  private async hotelOfBooking(
    customerId: string,
    bookingId: string | null | undefined,
  ): Promise<HandoffTarget> {
    const booking =
      bookingId && isUuid(bookingId)
        ? await this.prisma.booking.findFirst({
            where: { bookingId, customerId },
            select: {
              bookingId: true,
              hotelId: true,
              status: true,
              invoice: { select: { invoiceNumber: true } },
              hotel: { select: { name: true } },
            },
          })
        : null;
    if (
      !booking ||
      !(MESSAGEABLE_BOOKING as readonly string[]).includes(booking.status)
    ) {
      throw handoffNotAllowed(
        'Only the hotel of a booking of yours that is confirmed or in progress can be messaged',
      );
    }
    return {
      target: 'HOTEL',
      bookingId: booking.bookingId,
      bookingCode: booking.invoice?.invoiceNumber ?? '',
      hotelId: booking.hotelId,
      hotelName: booking.hotel.name,
    };
  }

  /** Marks the chat as waiting for `to`, says so in the thread, tells the people who answer, and audits it. */
  private async handOff(
    customerId: string,
    conversationId: string,
    to: HandoffTarget,
    reason: string | undefined,
    meta: RequestMeta = {},
  ) {
    const why = reason?.trim() || 'Khách muốn gặp người hỗ trợ.';
    await this.prisma.$transaction([
      this.prisma.conversation.update({
        where: { conversationId },
        data: this.handoffData(to, why),
      }),
      this.prisma.message.create({
        data: {
          conversationId,
          role: 'SYSTEM',
          content:
            to.target === 'HOTEL'
              ? `Bạn đã nhắn lễ tân ${to.hotelName} về đơn ${to.bookingCode}. Khách sạn sẽ trả lời ngay trong khung chat này; trợ lý AI tạm dừng.`
              : 'Bạn đã yêu cầu gặp đội hỗ trợ StayReco. Nhân viên sẽ trả lời ngay trong khung chat này; trợ lý AI tạm dừng.',
        },
      }),
    ]);
    await this.afterHandoff(customerId, conversationId, to, why, meta);
  }

  /** The columns a handoff writes. */
  private handoffData(
    to: HandoffTarget,
    reason: string,
  ): Prisma.ConversationUncheckedUpdateInput {
    return {
      supportTarget: to.target,
      handoffRequestedAt: new Date(),
      handoffReason: reason,
      status: 'ESCALATED',
      ...(to.target === 'HOTEL' && {
        hotelId: to.hotelId,
        bookingId: to.bookingId,
      }),
    };
  }

  /** While nobody has taken it yet, the customer may go back to the assistant. */
  async backToAssistant(
    user: AuthUser,
    conversationId: string,
  ): Promise<Conversation> {
    await this.own(user.accountId, conversationId);
    const { count } = await this.prisma.conversation.updateMany({
      where: {
        conversationId,
        handledById: null,
        handoffRequestedAt: { not: null },
      },
      data: { handoffRequestedAt: null, handoffReason: null, status: 'OPEN' },
    });
    if (!count) {
      throw handoffNotAllowed(
        'Only a chat waiting for staff goes back to the assistant',
      );
    }
    await this.prisma.message.create({
      data: {
        conversationId,
        role: 'SYSTEM',
        content: 'Bạn đã quay lại trò chuyện với trợ lý AI.',
      },
    });
    return this.get(user.accountId, conversationId);
  }

  /**
   * Who answers hears of it: StayReco's platform managers, or the hotel's CUSTOMER_CARE staff and its owner. Audited.
   */
  private async afterHandoff(
    customerId: string,
    conversationId: string,
    to: HandoffTarget,
    reason: string,
    meta: RequestMeta = {},
  ) {
    await this.prisma.auditLog.create({
      data: {
        action: AuditAction.CONVERSATION_HANDOFF_REQUESTED,
        customerId,
        entityType: 'conversation',
        entityId: conversationId,
        newValue: JSON.stringify({
          target: to.target,
          ...(to.target === 'HOTEL' && {
            hotelId: to.hotelId,
            bookingId: to.bookingId,
          }),
          reason,
        }),
        ipAddress: meta.ip,
      },
    });
    const customer = await this.prisma.userAccount.findUnique({
      where: { userAccountId: customerId },
      select: { fullName: true },
    });
    const message = `${customer?.fullName ?? 'Khách'}: ${reason}`;
    if (to.target === 'PLATFORM') {
      const managers = await this.prisma.userAccount.findMany({
        where: { role: 'PLATFORM_MANAGER', status: 'ACTIVE' },
        select: { userAccountId: true },
      });
      for (const m of managers) {
        await this.notifications.create({
          userAccountId: m.userAccountId,
          type: 'ALERT',
          title: 'Khách cần hỗ trợ StayReco',
          message,
          link: `/manager/inbox?c=${conversationId}`,
        });
      }
      return;
    }
    const hotel = await this.prisma.hotel.findUnique({
      where: { hotelId: to.hotelId },
      select: {
        hotelPartnerId: true,
        hotelStaffs: {
          where: { permissions: { has: 'CUSTOMER_CARE' } },
          select: { hotelStaffId: true },
        },
      },
    });
    const title = `Khách nhắn ${to.hotelName} về đơn ${to.bookingCode}`;
    for (const s of hotel?.hotelStaffs ?? []) {
      await this.notifications.create({
        userAccountId: s.hotelStaffId,
        type: 'ALERT',
        title,
        message,
        link: `/staff/inbox?c=${conversationId}`,
      });
    }
    if (hotel) {
      await this.notifications.create({
        userAccountId: hotel.hotelPartnerId,
        type: 'ALERT',
        title,
        message: hotel.hotelStaffs.length
          ? message
          : `${message} Khách sạn chưa có nhân viên nào được phân quyền chăm sóc khách hàng (CUSTOMER_CARE).`,
        link: '/partner/staff',
      });
    }
  }

  /**
   * The admin's checks before the model is called (UC81): the assistant switched off, a banned word, or the
   * customer's messages for today used up.
   */
  private async assertAllowed(customerId: string, content: string) {
    const settings = await this.settings.settings();
    if (!settings.assistantEnabled) {
      throw new ServiceUnavailableException({
        code: ErrorCode.AI_UNAVAILABLE,
        message: 'The assistant is switched off by the admin',
      });
    }
    const term = await this.settings.blockedTerm(content);
    if (term) {
      throw new BadRequestException({
        code: ErrorCode.AI_BLOCKED_CONTENT,
        message: 'The message holds a word the assistant does not take',
      });
    }
    const limit = settings.limits.assistantMessagesPerDay;
    if (limit !== null) {
      const today = new Date(`${todayInVietnam()}T00:00:00+07:00`);
      const sent = await this.prisma.message.count({
        where: {
          role: 'USER',
          createdAt: { gte: today },
          conversation: { customerId },
        },
      });
      if (sent >= limit) {
        throw new HttpException(
          {
            code: ErrorCode.AI_LIMIT_REACHED,
            message: `You have sent the assistant ${limit} messages today; it answers again tomorrow`,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }
    return settings;
  }

  /**
   * A message while a person answers instead of the AI: stored for them, no model call. The staff member who took
   * the chat over is told when it was waiting on them (the last message was not already the customer's).
   */
  private async toStaff(
    c: ConversationRow,
    input: SendAssistantMessageInput,
  ): Promise<AssistantReply> {
    const last = await this.prisma.message.findFirst({
      where: { conversationId: c.conversationId },
      orderBy: { createdAt: 'desc' },
      select: { role: true },
    });
    const [, message] = await this.prisma.$transaction([
      this.prisma.conversation.update({
        where: { conversationId: c.conversationId },
        data: { updatedAt: new Date() },
      }),
      this.prisma.message.create({
        data: {
          conversationId: c.conversationId,
          role: 'USER',
          content: input.content,
        },
      }),
    ]);
    if (c.handledById && last?.role !== 'USER') {
      await this.notifications.create({
        userAccountId: c.handledById,
        type: 'BOOKING',
        title: 'Khách vừa nhắn trong hộp thư',
        message: input.content.slice(0, 200),
        link: `/staff/inbox?c=${c.conversationId}`,
      });
    }
    return {
      conversationId: c.conversationId,
      message: toMessage(message),
      reply: null,
      handler: handlerOf(c),
    };
  }

  /** A new conversation, opened with its first message. */
  start(user: AuthUser, input: SendAssistantMessageInput, events?: TurnEvents) {
    return this.turn(user, null, input, events);
  }

  async send(
    user: AuthUser,
    conversationId: string,
    input: SendAssistantMessageInput,
    events?: TurnEvents,
  ) {
    await this.own(user.accountId, conversationId);
    return this.turn(user, conversationId, input, events);
  }

  /** 👍 or 👎 on one of the assistant's answers in the customer's own conversation; null takes it back. */
  async feedback(
    customerId: string,
    conversationId: string,
    messageId: string,
    value: 'UP' | 'DOWN' | null,
  ): Promise<AssistantMessage> {
    await this.own(customerId, conversationId);
    const message = isUuid(messageId)
      ? await this.prisma.message.findFirst({
          where: { messageId, conversationId, role: 'ASSISTANT' },
        })
      : null;
    if (!message) throw messageNotFound();
    const updated = await this.prisma.message.update({
      where: { messageId },
      data: {
        metadata: {
          ...((message.metadata ?? {}) as object),
          feedback: value,
        },
      },
    });
    return toMessage(updated);
  }

  /**
   * The customer pressed "Xác nhận đặt phòng" on a proposal: books it through the same service as POST /bookings.
   *
   * The proposal is claimed first with a conditional update, so a double click books once. If booking fails (the
   * price moved, the room went), the claim is released and the error returned as is: the customer can ask the
   * assistant for a fresh proposal.
   */
  async confirmBooking(
    user: AuthUser,
    conversationId: string,
    proposalId: string,
  ): Promise<Booking> {
    await this.own(user.accountId, conversationId);
    const message = await this.prisma.message.findFirst({
      where: {
        conversationId,
        metadata: { path: ['proposal', 'id'], equals: proposalId },
      },
      select: { messageId: true, metadata: true },
    });
    if (!message) {
      throw new NotFoundException({
        code: ErrorCode.BOOKING_PROPOSAL_NOT_FOUND,
        message: 'Booking proposal not found',
      });
    }
    const proposal = (message.metadata as MessageMeta).proposal!;
    const invalid = (why: string) =>
      new ConflictException({
        code: ErrorCode.BOOKING_PROPOSAL_INVALID,
        message: why,
      });
    if (proposal.bookingId) throw invalid('This proposal is already booked');
    if (new Date(proposal.expiresAt) < new Date()) {
      throw invalid('This proposal has expired; ask the assistant again');
    }

    const claimed = await this.prisma.$executeRaw`
      UPDATE message
      SET metadata = jsonb_set(metadata, '{proposal,claimedAt}', to_jsonb(now()::text))
      WHERE message_id = ${message.messageId}::uuid AND NOT (metadata->'proposal' ? 'claimedAt')`;
    if (!claimed) throw invalid('This proposal is being booked already');

    let booking: Booking;
    try {
      booking = await this.bookings.create(user, {
        recommendationId: proposal.recommendationId,
        items: [{ roomTypeId: proposal.roomTypeId, rooms: proposal.rooms }],
        checkIn: proposal.checkIn,
        checkOut: proposal.checkOut,
        guests: proposal.guests,
        guestName: proposal.guestName,
        contactPhone: proposal.contactPhone,
        specialRequests: proposal.specialRequests ?? undefined,
        // What the proposal was priced with, sent again so the booking is priced the same way (or answers
        // BOOKING_PRICE_CHANGED, VOUCHER_* when the code went in between).
        code: proposal.discount?.code ?? undefined,
        pointsToUse: proposal.points?.used || undefined,
        addOns: proposal.addOns?.length
          ? proposal.addOns.map((a) => ({
              addOnId: a.id,
              quantity: a.quantity,
            }))
          : undefined,
        expectedTotal: proposal.total,
      });
    } catch (err) {
      await this.prisma.$executeRaw`
        UPDATE message SET metadata = metadata #- '{proposal,claimedAt}'
        WHERE message_id = ${message.messageId}::uuid`;
      throw err;
    }

    await this.prisma.$transaction([
      this.prisma.message.update({
        where: { messageId: message.messageId },
        data: {
          metadata: {
            ...(message.metadata as object),
            proposal: { ...proposal, bookingId: booking.id },
          },
        },
      }),
      this.prisma.conversation.update({
        where: { conversationId },
        data: { bookingId: booking.id, hotelId: proposal.hotelId },
      }),
      this.prisma.message.create({
        data: {
          conversationId,
          role: 'SYSTEM',
          content: `Đã giữ phòng ${proposal.roomTypeName} tại ${proposal.hotelName}, mã đặt phòng ${booking.code}. Quét mã QR bên dưới hoặc trả bằng ví trong 15 phút để hoàn tất.`,
        },
      }),
    ]);
    return booking;
  }

  /**
   * The customer pressed "Xác nhận huỷ" on a cancellation proposal: cancels through the same service as
   * POST /bookings/:id/cancel, so the policy, the refund and the hotel's approval are exactly the website's.
   *
   * Claimed first like a booking proposal, so a double click cancels once. The outcome is stored on the proposal and
   * said in a system note: cancelled at once (nothing to refund), or a refund request waiting for the hotel, after
   * which the money reaches the customer wallet.
   */
  async confirmCancellation(
    user: AuthUser,
    conversationId: string,
    proposalId: string,
  ): Promise<Booking> {
    await this.own(user.accountId, conversationId);
    const message = await this.prisma.message.findFirst({
      where: {
        conversationId,
        metadata: { path: ['cancellation', 'id'], equals: proposalId },
      },
      select: { messageId: true, metadata: true },
    });
    if (!message) {
      throw new NotFoundException({
        code: ErrorCode.BOOKING_PROPOSAL_NOT_FOUND,
        message: 'Cancellation proposal not found',
      });
    }
    const proposal = (message.metadata as MessageMeta).cancellation!;
    const invalid = (why: string) =>
      new ConflictException({
        code: ErrorCode.BOOKING_PROPOSAL_INVALID,
        message: why,
      });
    if (proposal.outcome) throw invalid('This booking is already cancelled');
    if (new Date(proposal.expiresAt) < new Date()) {
      throw invalid('This proposal has expired; ask the assistant again');
    }

    const claimed = await this.prisma.$executeRaw`
      UPDATE message
      SET metadata = jsonb_set(metadata, '{cancellation,claimedAt}', to_jsonb(now()::text))
      WHERE message_id = ${message.messageId}::uuid AND NOT (metadata->'cancellation' ? 'claimedAt')`;
    if (!claimed) throw invalid('This cancellation is being processed already');

    let booking: Booking;
    try {
      booking = await this.cancellations.cancel(user, proposal.bookingId, {
        reason: proposal.reason,
      });
    } catch (err) {
      await this.prisma.$executeRaw`
        UPDATE message SET metadata = metadata #- '{cancellation,claimedAt}'
        WHERE message_id = ${message.messageId}::uuid`;
      throw err;
    }

    const outcome: CancellationProposal['outcome'] =
      booking.paymentStatus === 'REFUND_PENDING'
        ? 'REFUND_PENDING'
        : 'CANCELLED';
    const money = (n: number) => `${n.toLocaleString('vi-VN')} đ`;
    const note =
      outcome === 'REFUND_PENDING'
        ? `Đã gửi yêu cầu huỷ đơn ${proposal.bookingCode}. Khách sạn sẽ duyệt hoàn ${money(proposal.refund)}; tiền về ví StayReco ngay khi được duyệt. Phòng vẫn giữ cho bạn tới lúc đó.`
        : `Đã huỷ đơn ${proposal.bookingCode}.${proposal.refund > 0 ? ` ${money(proposal.refund)} đã về ví StayReco.` : ' Đơn này không được hoàn tiền theo chính sách huỷ.'}`;
    await this.prisma.$transaction([
      this.prisma.message.update({
        where: { messageId: message.messageId },
        data: {
          metadata: {
            ...(message.metadata as object),
            cancellation: { ...proposal, claimedAt: undefined, outcome },
          },
        },
      }),
      this.prisma.message.create({
        data: { conversationId, role: 'SYSTEM', content: note },
      }),
    ]);
    return booking;
  }

  // ── The turn ──────────────────────────────────────────────

  private async turn(
    user: AuthUser,
    conversationId: string | null,
    input: SendAssistantMessageInput,
    events?: TurnEvents,
  ): Promise<AssistantReply> {
    // A card typed into the chat is hidden before it is stored or reaches the model (the chat never takes payment).
    input = { ...input, content: maskCardNumbers(input.content) };
    const existing = conversationId
      ? await this.own(user.accountId, conversationId)
      : null;
    // A person answers this chat: the message is theirs to read, the AI stays silent (UC41).
    if (existing && handlerOf(existing).mode !== 'AI') {
      return this.toStaff(existing, input);
    }
    const settings = await this.assertAllowed(user.accountId, input.content);
    const customer = await this.customer(user.accountId);
    const priorRecommendations = new Map<string, string>();
    const { contents: history, lookup } = conversationId
      ? await this.history(conversationId, priorRecommendations)
      : { contents: [], lookup: [] };
    const contents: Content[] = merge([
      ...history,
      { role: 'user', parts: [{ text: input.content }] },
    ]);
    const state: TurnState = {
      hotels: new Map(),
      priorRecommendations,
      proposal: null,
      cancellation: null,
      roomTypes: new Map(),
      askTrip: null,
      sources: new Map(),
      focusHotelId: null,
      focusBookingId: null,
      conversationHotelId: existing?.hotelId ?? null,
      staffRequest: null,
    };
    const tools = [
      ...TOOL_DECLARATIONS,
      KNOWLEDGE_TOOL,
      ...(settings.handoffEnabled ? [STAFF_TOOL] : []),
    ];
    const calls: Prisma.AiFunctionCallCreateManyInput[] = [];
    const context = {
      customerId: customer.id,
      purpose: 'assistant',
    } as const;
    const system = systemPrompt({
      today: todayInVietnam(),
      customerName: customer.fullName,
      hasPhone: customer.phone !== null,
      preferences: customer.preferences,
      lookup,
      grounded: settings.groundedAnswers,
      handoff: settings.handoffEnabled,
      hotelName: existing?.hotel?.name ?? null,
    });

    let text = '';
    let suggestions: string[] = [];
    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const response = await this.ai.chat(
        context,
        {
          system,
          contents,
          tools: round < MAX_TOOL_ROUNDS ? tools : [],
        },
        events?.onText,
      );
      const requested = response.functionCalls ?? [];
      if (!requested.length) {
        // The last layer: whatever the model wrote, no internal note with an id is stored or shown.
        ({ text, suggestions } = splitSuggestions(
          stripInternalNotes(response.text ?? ''),
        ));
        break;
      }
      // Words the model wrote before asking for a tool are not the answer: the customer's screen drops them.
      if (response.text) events?.onReset();
      if (response.content) contents.push(response.content);
      const results: Part[] = [];
      for (const call of requested) {
        const status = TOOL_STATUS[call.name ?? ''];
        if (status) events?.onStatus(status);
        const started = Date.now();
        const args = call.args ?? {};
        const result = await this.tools.run(
          call.name ?? '',
          args,
          customer,
          state,
        );
        calls.push({
          messageId: '',
          functionName: call.name ?? '',
          arguments: args as Prisma.InputJsonValue,
          result: result as Prisma.InputJsonValue,
          durationMs: Date.now() - started,
        });
        results.push({
          functionResponse: { id: call.id, name: call.name, response: result },
        });
      }
      contents.push({ role: 'user', parts: results });
    }
    if (!text) {
      text = state.staffRequest
        ? state.staffRequest.target === 'HOTEL'
          ? `Mình đã chuyển cho lễ tân ${state.staffRequest.hotelName}. Khách sạn sẽ trả lời bạn ngay trong khung chat này.`
          : 'Mình đã chuyển cho đội hỗ trợ StayReco. Nhân viên sẽ trả lời bạn ngay trong khung chat này.'
        : state.proposal
          ? 'Mình đã chuẩn bị đề xuất đặt phòng bên dưới, bạn kiểm tra và bấm "Xác nhận đặt phòng" nhé.'
          : state.cancellation
            ? 'Mình đã chuẩn bị đề xuất huỷ bên dưới, bạn kiểm tra số tiền hoàn rồi bấm "Xác nhận huỷ" nếu đồng ý nhé.'
            : state.askTrip
              ? 'Bạn chọn ngày và số khách ở khung bên dưới nhé.'
              : 'Xin lỗi, mình chưa tìm được câu trả lời. Bạn có thể nói rõ hơn nơi đến, ngày và số khách không?';
    }

    const hotels = [...state.hotels.values()].filter((h) =>
      mentions(text, h.name, state),
    );
    // A card or a picker to act on already says what to do next; otherwise, when the model offered nothing to tap
    // and there are hotels to look at, the obvious next steps.
    if (
      state.proposal ||
      state.cancellation ||
      state.askTrip ||
      state.staffRequest
    ) {
      suggestions = [];
    } else if (!suggestions.length && hotels.length) {
      suggestions = [`Xem phòng ở ${hotels[0].name}`, 'Tìm nơi rẻ hơn'].filter(
        (s) => s.length <= 60,
      );
    }
    const meta: MessageMeta = {
      hotels,
      ...(state.proposal && { proposal: state.proposal }),
      ...(state.cancellation && { cancellation: state.cancellation }),
      ...(state.roomTypes.size && {
        roomTypes: [...state.roomTypes].map(([id, rt]) => ({ id, ...rt })),
      }),
      ...(suggestions.length && { suggestions }),
      ...(state.askTrip && { askTrip: state.askTrip }),
      ...(state.sources.size && { sources: [...state.sources.values()] }),
    };
    // The hotel and booking the chat is about, so that hotel's staff see it (3.8.1); a request for staff sets both
    // the hotel and the flag that puts it on top of their inbox.
    const about: Prisma.ConversationUncheckedUpdateInput = {
      ...(state.focusHotelId && { hotelId: state.focusHotelId }),
      ...(state.focusBookingId && { bookingId: state.focusBookingId }),
      ...(state.staffRequest &&
        this.handoffData(
          state.staffRequest,
          state.staffRequest.reason || 'Khách muốn gặp người hỗ trợ.',
        )),
    };

    const { conversation, question, reply } = await this.prisma.$transaction(
      async (tx) => {
        const conversation = conversationId
          ? await tx.conversation.update({
              where: { conversationId },
              data: { updatedAt: new Date(), ...about },
              select: { conversationId: true },
            })
          : await tx.conversation.create({
              data: {
                ...(about as Omit<
                  Prisma.ConversationUncheckedCreateInput,
                  'channel'
                >),
                customerId: customer.id,
                channel: input.channel,
              },
              select: { conversationId: true },
            });
        const question = await tx.message.create({
          data: {
            conversationId: conversation.conversationId,
            role: 'USER',
            content: input.content,
          },
        });
        const reply = await tx.message.create({
          data: {
            conversationId: conversation.conversationId,
            role: 'ASSISTANT',
            content: text,
            metadata: meta as Prisma.InputJsonValue,
            // A moment after the question, so ordering by time never puts the answer first.
            createdAt: new Date(question.createdAt.getTime() + 1),
          },
        });
        if (calls.length) {
          await tx.aiFunctionCall.createMany({
            data: calls.map((c) => ({ ...c, messageId: reply.messageId })),
          });
        }
        return { conversation, question, reply };
      },
    );
    this.logger.debug(
      `assistant turn: ${calls.map((c) => c.functionName).join(', ') || 'no tools'}`,
    );
    if (state.staffRequest) {
      await this.afterHandoff(
        customer.id,
        conversation.conversationId,
        state.staffRequest,
        state.staffRequest.reason || 'Khách muốn gặp người hỗ trợ.',
      );
    }
    const stored = await this.prisma.conversation.findUniqueOrThrow({
      where: { conversationId: conversation.conversationId },
      select: conversationSelect,
    });
    return {
      conversationId: conversation.conversationId,
      message: toMessage(question),
      reply: toMessage(reply),
      handler: handlerOf(stored),
    };
  }

  /**
   * The stored messages as model turns, and the ids of what was shown in them as separate lookup lines.
   *
   * The model needs the ids to act on "the second one" without searching again, but they go in the system
   * instruction (`lookup`), never in its own past turns: written into a model turn, they taught the model to write
   * such notes into its answers, ids and all (FE request "Trợ lý AI lộ ghi chú nội bộ có ID").
   */
  private async history(
    conversationId: string,
    priorRecommendations: Map<string, string>,
  ): Promise<{ contents: Content[]; lookup: string[] }> {
    const rows = await this.prisma.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'desc' },
      take: HISTORY,
    });
    const lookup: string[] = [];
    const contents: Content[] = rows.reverse().map((m) => {
      if (m.role === 'USER')
        return { role: 'user', parts: [{ text: m.content }] };
      const meta = (m.metadata ?? {}) as MessageMeta;
      // What the hotel's staff said while they answered, so the AI picks up where they left off.
      if (m.role === 'STAFF') {
        return {
          role: 'model',
          parts: [
            {
              text: `(${meta.team === 'PLATFORM' ? 'Nhân viên hỗ trợ StayReco' : 'Lễ tân khách sạn'} ${meta.author ?? ''} đã trả lời khách:) ${m.content}`,
            },
          ],
        };
      }
      for (const hotel of meta.hotels ?? []) {
        if (hotel.recommendationId)
          priorRecommendations.set(hotel.id, hotel.recommendationId);
        lookup.push(`khách sạn ${hotel.name}: hotelId=${hotel.id}`);
      }
      for (const r of meta.roomTypes ?? []) {
        lookup.push(
          `loại phòng ${r.name} tại ${r.hotelName}: roomTypeId=${r.id}`,
        );
      }
      if (meta.proposal) {
        const p = meta.proposal;
        lookup.push(
          `đề xuất đặt ${p.roomTypeName} tại ${p.hotelName} (roomTypeId=${p.roomTypeId}), ${p.checkIn} → ${p.checkOut}, ${p.guests} khách, ${p.total} VND: ${p.bookingId ? 'khách ĐÃ XÁC NHẬN, đang chờ thanh toán hoặc đã thanh toán' : 'chưa xác nhận'}`,
        );
      }
      if (meta.cancellation) {
        const c = meta.cancellation;
        lookup.push(
          `đề xuất huỷ đơn ${c.bookingCode}, hoàn ${c.refund} VND: ${c.outcome ? `khách ĐÃ XÁC NHẬN (${c.outcome})` : 'chưa xác nhận'}`,
        );
      }
      // A system note (a booking made, a cancellation done) is the platform speaking: said as the model's own turn,
      // in words, with no ids, so there is nothing for the model to imitate.
      return {
        role: 'model',
        parts: [{ text: stripInternalNotes(m.content) }],
      };
    });
    // The newest first: when the same hotel comes back, the latest line is the one to read.
    return { contents, lookup: [...new Set(lookup.reverse())].slice(0, 40) };
  }

  private async own(
    customerId: string,
    conversationId: string,
  ): Promise<ConversationRow> {
    if (!isUuid(conversationId)) throw conversationNotFound();
    const c = await this.prisma.conversation.findFirst({
      where: { conversationId, customerId },
      select: conversationSelect,
    });
    if (!c) throw conversationNotFound();
    return c;
  }

  private async customer(
    customerId: string,
  ): Promise<ToolCustomer & { preferences: Record<string, string> }> {
    const account = await this.prisma.userAccount.findUniqueOrThrow({
      where: { userAccountId: customerId },
      select: {
        fullName: true,
        phone: true,
        customer: {
          select: {
            customerPreferences: {
              select: { preferenceKey: true, preferenceValue: true },
            },
          },
        },
      },
    });
    return {
      id: customerId,
      fullName: account.fullName,
      phone: account.phone,
      preferences: Object.fromEntries(
        (account.customer?.customerPreferences ?? []).map((p) => [
          p.preferenceKey,
          p.preferenceValue,
        ]),
      ),
    };
  }
}

export function toMessage(m: {
  messageId: string;
  role: AssistantMessage['role'];
  content: string;
  metadata: Prisma.JsonValue;
  createdAt: Date;
}): AssistantMessage {
  const meta = (m.metadata ?? {}) as MessageMeta;
  let proposal: BookingProposal | null = null;
  if (meta.proposal) {
    // claimedAt is bookkeeping for the double-click guard, not part of the proposal.
    proposal = { ...meta.proposal };
    delete (proposal as MessageMeta['proposal'])!.claimedAt;
  }
  let cancellation: CancellationProposal | null = null;
  if (meta.cancellation) {
    cancellation = { ...meta.cancellation };
    delete (cancellation as MessageMeta['cancellation'])!.claimedAt;
  }
  return {
    id: m.messageId,
    role: m.role,
    // Answers stored before the notes were kept out of model turns may carry one: never shown.
    content: m.role === 'ASSISTANT' ? stripInternalNotes(m.content) : m.content,
    author:
      m.role === 'STAFF'
        ? `${meta.author ?? 'Nhân viên'}${meta.team === 'PLATFORM' ? ' · Hỗ trợ StayReco' : ''}`
        : null,
    sources: meta.sources ?? [],
    // Hotels stored before the styles were kept have none.
    hotels: (meta.hotels ?? []).map((h) => ({ ...h, styles: h.styles ?? [] })),
    proposal,
    cancellation,
    suggestions: meta.suggestions ?? [],
    askTrip: meta.askTrip ?? null,
    feedback: meta.feedback ?? null,
    createdAt: m.createdAt.toISOString(),
  };
}

/**
 * The cards to show with a reply: the hotels the reply names. When it names none (a short "here are a few options"),
 * all the hotels the tools found this turn, so the customer still sees what the model saw.
 */
function mentions(text: string, name: string, state: TurnState) {
  const named = [...state.hotels.values()].some((h) => text.includes(h.name));
  return named ? text.includes(name) : true;
}

/** Gemini wants turns to alternate; history can hold two model turns in a row (a reply, then a booking note). */
function merge(contents: Content[]): Content[] {
  const out: Content[] = [];
  for (const c of contents) {
    const last = out[out.length - 1];
    if (last && last.role === c.role) {
      last.parts = [...(last.parts ?? []), ...(c.parts ?? [])];
    } else {
      out.push({ role: c.role, parts: [...(c.parts ?? [])] });
    }
  }
  // A conversation must open with the customer.
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}
