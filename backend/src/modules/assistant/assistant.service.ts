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
  AssistantMessage,
  AssistantReply,
  Booking,
  CancellationProposal,
  Conversation,
  ConversationSummary,
  SendAssistantMessageInput,
} from '@stayreco/shared';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { ErrorCode } from '../../common/errors/error-code';
import { isUuid } from '../../common/hotel-access/hotel-access.service';
import { todayInVietnam } from '../../common/http/calendar-date';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { BookingCancellationService } from '../bookings/booking-cancellation.service';
import { BookingsService } from '../bookings/bookings.service';
import { AiSettingsService } from '../ai-settings/ai-settings.service';
import { BookingLimitsService } from '../booking-limits/booking-limits.service';
import { AiService } from '../marketing/ai.service';
import {
  maskCardNumbers,
  splitSuggestions,
  stripInternalNotes,
} from './assistant-text';
import { type MessageMeta, toMessage } from './assistant-message';
import { systemPrompt } from './assistant.prompt';
import { HandoffService } from './handoff.service';
import {
  AssistantTools,
  KNOWLEDGE_TOOL,
  TOOL_DECLARATIONS,
  type ToolCustomer,
  type TurnState,
} from './assistant.tools';

/** Tool rounds per customer message. A search, a look at the rooms and a proposal is three; five leaves slack. */
const MAX_TOOL_ROUNDS = 5;
/** Earlier messages sent back to the model. Older ones rarely matter and every one is paid for on every turn. */
const HISTORY = 20;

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
};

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
    private readonly handoff: HandoffService,
    private readonly settings: AiSettingsService,
    private readonly limits: BookingLimitsService,
  ) {}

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
    if (await this.settings.blockedTerm(content)) {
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
        hotel: { select: { hotelId: true, name: true } },
        hotelStaff: {
          select: { userAccount: { select: { fullName: true } } },
        },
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
      hotel: c.hotel && { id: c.hotel.hotelId, name: c.hotel.name },
      handledBy: c.hotelStaff?.userAccount.fullName ?? null,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    }));
  }

  async get(customerId: string, conversationId: string): Promise<Conversation> {
    await this.own(customerId, conversationId);
    return this.handoff.customerView(customerId, conversationId);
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
  ): Promise<AssistantReply> {
    const c = await this.own(user.accountId, conversationId);
    if (c.status === 'CLOSED') {
      throw new ConflictException({
        code: ErrorCode.CONVERSATION_STATUS_CONFLICT,
        message: 'The conversation is closed; start a new one',
      });
    }
    // With the hotel's staff: the assistant stays silent and the message waits for them.
    if (c.status === 'ESCALATED') {
      const { message, reply } = await this.handoff.customerMessage(
        conversationId,
        maskCardNumbers(input.content),
      );
      return { conversationId, message, reply };
    }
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
        // Every room type of the proposal; one made before `items` existed has its one room type in the old fields.
        items: proposal.items?.length
          ? proposal.items.map((i) => ({
              roomTypeId: i.roomTypeId,
              rooms: i.rooms,
            }))
          : [{ roomTypeId: proposal.roomTypeId, rooms: proposal.rooms }],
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
      // Only for the refund the customer was shown: past the free period it answers CANCELLATION_QUOTE_CHANGED.
      booking = await this.cancellations.cancel(user, proposal.bookingId, {
        reason: proposal.reason,
        expectedRefund: proposal.refund,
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
      conversationId,
      escalate: null,
      sources: new Map(),
    };
    // The knowledge tool always; handing the chat to a hotel's staff only while the admin allows it (UC81).
    const tools = [
      ...TOOL_DECLARATIONS.filter(
        (t) => settings.handoffEnabled || t.name !== 'escalate_to_staff',
      ),
      KNOWLEDGE_TOOL,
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
      limits: await this.limits.limits(),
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
      text = state.proposal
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
    if (state.proposal || state.cancellation || state.askTrip) {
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

    const { conversation, question, reply } = await this.prisma.$transaction(
      async (tx) => {
        const conversation = conversationId
          ? await tx.conversation.update({
              where: { conversationId },
              data: { updatedAt: new Date() },
              select: { conversationId: true },
            })
          : await tx.conversation.create({
              data: { customerId: customer.id, channel: input.channel },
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
        // The assistant asked for a person: handed over with the answer that says so, or not at all.
        if (state.escalate) {
          await this.handoff.handOver(
            tx,
            conversation.conversationId,
            state.escalate.hotelId,
            state.escalate.reason,
            'ASSISTANT',
          );
        }
        return { conversation, question, reply };
      },
    );
    if (state.escalate) {
      await this.handoff.tellStaff(
        conversation.conversationId,
        state.escalate.hotelId,
        state.escalate.reason,
      );
    }
    this.logger.debug(
      `assistant turn: ${calls.map((c) => c.functionName).join(', ') || 'no tools'}`,
    );
    return {
      conversationId: conversation.conversationId,
      message: toMessage(question),
      reply: toMessage(reply),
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
        const lines: { roomTypeId: string; rooms: number }[] = p.items ?? [
          { roomTypeId: p.roomTypeId, rooms: p.rooms },
        ];
        const rooms = lines
          .map((i) => `${i.rooms} phòng roomTypeId=${i.roomTypeId}`)
          .join(', ');
        lookup.push(
          `đề xuất đặt ${p.roomTypeName} tại ${p.hotelName} (${rooms}), ${p.checkIn} → ${p.checkOut}, ${p.guests} khách, ${p.total} VND: ${p.bookingId ? 'khách ĐÃ XÁC NHẬN, đang chờ thanh toán hoặc đã thanh toán' : 'chưa xác nhận'}`,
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

  private async own(customerId: string, conversationId: string) {
    if (!isUuid(conversationId)) throw conversationNotFound();
    const c = await this.prisma.conversation.findFirst({
      where: { conversationId, customerId },
      select: {
        conversationId: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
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
