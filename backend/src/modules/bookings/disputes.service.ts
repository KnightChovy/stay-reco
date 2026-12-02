import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import {
  DISPUTE_LIMITS,
  type BookingDispute,
  type DisputeEvidence,
  type DisputeFacts,
  type DisputeListQuery,
  type DisputeSide,
  type EvidenceLink,
  type OpenDisputeInput,
  type RequestDisputeEvidenceInput,
  type ResolveDisputeInput,
  type RespondDisputeInput,
  type SupplementDisputeInput,
} from '@stayreco/shared';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { ErrorCode } from '../../common/errors/error-code';
import {
  addDays,
  toCalendarDate,
  todayInVietnam,
} from '../../common/http/calendar-date';
import { escapeLike } from '../../common/db/like';
import { bookingIdsByPhone, phoneQuery } from '../../common/db/phone';
import { Paginated } from '../../common/http/api-response';
import { pageArgs } from '../../common/http/pagination';
import {
  HotelAccessService,
  isUuid,
} from '../../common/hotel-access/hotel-access.service';
import type { RequestMeta } from '../../common/decorators/request-meta.decorator';
import { sniffMimeType } from '../../common/upload/upload-file';
import { Prisma } from '../../generated/prisma/client';
import { AlertDetectionService } from '../alerts/alert-detection.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditAction } from '../audit/audit.service';
import { LoyaltyService } from '../loyalty/loyalty.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CASE_ENTITY } from '../platform/compliance-events';
import { payoutDueBy as workingDaysAfter } from '../payouts/payout-events';
import { DiscountService } from '../promotions/discount.service';
import { StorageService } from '../storage/storage.service';
import { WalletLedger } from '../wallets/wallet-ledger';
import { bookingNotFound } from './booking-access';
import { chargeCancellationCommission } from './commission';
import {
  closePendingChange,
  loadBookingHistory,
  recordBookingEvent,
} from './booking-history';

const ENTITY = 'booking_dispute';

/** A side that has not answered after this long lets the other side's account stand (whoever holds the records proves). */
const SILENT_HOURS = DISPUTE_LIMITS.answerHours;

/** Signed evidence links live 5 minutes, like compliance evidence and verification documents. */
const LINK_SECONDS = 300;
/** An upload not attached within a day can no longer be: it was a draft the person gave up on. */
const UNATTACHED_MS = 24 * 3_600_000;
/** Lookups closer than this are one visit to the desk (the screen may look a booking up more than once). */
const VISIT_GAP_MS = 15 * 60_000;
const evidenceFolder = (accountId: string) => `stayreco/disputes/${accountId}`;

/** Who reads a dispute: a platform manager sees everything, each side only its own files and never the facts. */
type Viewer = 'MANAGER' | DisputeSide;
const SIDE_LABEL = { CUSTOMER: 'Khách', HOTEL: 'Khách sạn' } as const;

const at = (date: Date) =>
  date.toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
const vnd = (n: number) => `${n.toLocaleString('vi-VN')} đ`;

type Fact = DisputeFacts['lines'][number];

const DISPUTE_STATUSES_OF_BOOKING = [
  'CONFIRMED',
  'CHECKED_IN',
  'COMPLETED',
  'NO_SHOW',
] as const;

const notAllowed = (message: string) =>
  new ConflictException({ code: ErrorCode.DISPUTE_NOT_ALLOWED, message });
const disputeNotFound = () =>
  new NotFoundException({
    code: ErrorCode.DISPUTE_NOT_FOUND,
    message: 'Dispute not found',
  });
const statusConflict = (message: string) =>
  new ConflictException({ code: ErrorCode.DISPUTE_STATUS_CONFLICT, message });
const outcomeInvalid = (message: string) =>
  new BadRequestException({
    code: ErrorCode.VALIDATION_ERROR,
    message: 'Validation failed',
    details: [{ field: 'outcome', message }],
  });
const invalidEvidence = (field: string, message: string) =>
  new BadRequestException({
    code: ErrorCode.VALIDATION_ERROR,
    message: 'Validation failed',
    details: [{ field, message }],
  });

const disputeInclude = {
  booking: {
    select: {
      bookingId: true,
      customerId: true,
      hotelId: true,
      guestName: true,
      status: true,
      checkInDate: true,
      checkOutDate: true,
      totalAmount: true,
      hotel: { select: { name: true, hotelPartnerId: true } },
      invoice: { select: { invoiceNumber: true } },
    },
  },
  evidence: { orderBy: [{ attachedAt: 'asc' }, { createdAt: 'asc' }] },
} satisfies Prisma.BookingDisputeInclude;
type DisputeRow = Prisma.BookingDisputeGetPayload<{
  include: typeof disputeInclude;
}>;

/** A lost NO_ROOM is the overbooking case; the others are a refund or a record kept wrongly. */
const SEVERITY_OF = {
  NO_ROOM: 'HIGH',
  WRONG_NO_SHOW: 'MEDIUM',
  REFUND_REFUSED: 'MEDIUM',
  OTHER: 'LOW',
} as const;

const REASON_LABEL = {
  NO_ROOM: 'Tới nơi không có phòng',
  WRONG_NO_SHOW: 'Bị ghi không đến dù đã tới',
  REFUND_REFUSED: 'Bị từ chối hoàn tiền không đúng',
  OTHER: 'Sự cố khác',
} as const;

/**
 * Booking disputes (money-rules §7.4): the customer's way to the platform when the hotel did wrong - no room on
 * arrival (overbooking, rooms that do not exist), a no-show marked on a guest who came, a refund refused without a
 * BR-20 reason. One per booking, open until a platform manager decides it.
 *
 * While a dispute is OPEN the booking is not settled (`SettlementService`), so its money stays in the hotel's pending
 * balance where the platform can give it back. A decision for the customer refunds from the hotel wallet: first what
 * the booking still holds in pending, then the available balance, which may go below zero. A hotel below zero cannot
 * withdraw until later stays bring it back up, the way the big platforms take it from the next payout.
 */
@Injectable()
export class DisputesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HotelAccessService,
    private readonly ledger: WalletLedger,
    private readonly notifications: NotificationsService,
    private readonly discounts: DiscountService,
    private readonly loyalty: LoyaltyService,
    private readonly storage: StorageService,
    private readonly alerts: AlertDetectionService,
  ) {}

  /**
   * One proof file (JPG, PNG or PDF, 10 MB), stored privately with its SHA-256. It belongs to the uploader until it is
   * attached to a dispute by opening, answering or supplementing it (within a day).
   */
  async uploadEvidence(user: AuthUser, file: Buffer): Promise<DisputeEvidence> {
    const fileId = await this.storage.uploadPrivate(
      file,
      evidenceFolder(user.accountId),
    );
    const row = await this.prisma.disputeEvidence.create({
      data: {
        uploadedBy: user.accountId,
        fileId,
        contentType: sniffMimeType(file) ?? 'application/octet-stream',
        sizeBytes: file.length,
        sha256: createHash('sha256').update(file).digest('hex'),
      },
    });
    return toEvidence(row);
  }

  /** The customer of the booking opens it (one per booking). */
  async open(
    user: AuthUser,
    bookingId: string,
    input: OpenDisputeInput,
    meta: RequestMeta = {},
    now = new Date(),
  ): Promise<BookingDispute> {
    const booking = isUuid(bookingId)
      ? await this.prisma.booking.findUnique({
          where: { bookingId },
          select: {
            customerId: true,
            status: true,
            checkInDate: true,
            checkOutDate: true,
            hotel: { select: { name: true, hotelPartnerId: true } },
            invoice: { select: { paymentStatus: true, invoiceNumber: true } },
            dispute: { select: { disputeId: true } },
          },
        })
      : null;
    if (!booking || booking.customerId !== user.accountId) {
      throw bookingNotFound();
    }
    if (booking.dispute) {
      throw new ConflictException({
        code: ErrorCode.DISPUTE_EXISTS,
        message: 'This booking already has a dispute',
      });
    }
    await this.assertDisputable(bookingId, booking, now);

    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.bookingDispute.create({
        data: {
          bookingId,
          reason: input.reason,
          description: input.description,
        },
        select: { disputeId: true },
      });
      await this.attach(
        tx,
        user.accountId,
        row.disputeId,
        'CUSTOMER',
        input.evidence,
        now,
        false,
      );
      await tx.auditLog.create({
        data: {
          action: AuditAction.DISPUTE_OPENED,
          customerId: user.accountId,
          entityType: ENTITY,
          entityId: row.disputeId,
          newValue: JSON.stringify({
            bookingId,
            reason: input.reason,
            evidence: input.evidence?.length ?? 0,
          }),
          ipAddress: meta.ip,
        },
      });
      return row;
    });

    const code = booking.invoice!.invoiceNumber;
    await this.notifications.create({
      userAccountId: booking.hotel.hotelPartnerId,
      type: 'ALERT',
      title: `Khách báo sự cố đơn ${code}`,
      message: `${REASON_LABEL[input.reason]}. Tiền của đơn được giữ lại tới khi StayReco phân xử; hãy gửi phần giải trình của khách sạn.`,
      link: `/partner/bookings?booking=${bookingId}`,
    });
    return this.toDispute(await this.load(created.disputeId), 'CUSTOMER');
  }

  /** The hotel's side: the owner or staff with REFUND, once, while the dispute is open, with its proof files. */
  async respond(
    user: AuthUser,
    bookingId: string,
    input: RespondDisputeInput,
    meta: RequestMeta = {},
    now = new Date(),
  ): Promise<BookingDispute> {
    const dispute = await this.forHotel(user, bookingId);
    const role = await this.assertCanAnswer(user, dispute.booking.hotelId);
    const { count } = await this.prisma.$transaction(async (tx) => {
      const result = await tx.bookingDispute.updateMany({
        where: {
          disputeId: dispute.disputeId,
          status: 'OPEN',
          hotelResponse: null,
        },
        data: { hotelResponse: input.response, hotelRespondedAt: now },
      });
      if (result.count) {
        await this.attach(
          tx,
          user.accountId,
          dispute.disputeId,
          'HOTEL',
          input.evidence,
          now,
          false,
        );
        await tx.auditLog.create({
          data: {
            action: AuditAction.DISPUTE_RESPONDED,
            ...(role === 'STAFF'
              ? { hotelStaffId: user.accountId }
              : { hotelPartnerId: user.accountId }),
            entityType: ENTITY,
            entityId: dispute.disputeId,
            newValue: JSON.stringify({
              bookingId,
              evidence: input.evidence?.length ?? 0,
            }),
            ipAddress: meta.ip,
          },
        });
      }
      return result;
    });
    if (!count) {
      throw statusConflict('The dispute is decided or already answered');
    }
    return this.toDispute(await this.load(dispute.disputeId), 'HOTEL');
  }

  /** The dispute of a booking, for its customer, a member of its hotel, or a platform manager. */
  async ofBooking(user: AuthUser, bookingId: string): Promise<BookingDispute> {
    const { row, viewer } = await this.visible(user, bookingId);
    return this.toDispute(row, viewer);
  }

  /**
   * A platform manager asks one side for more proof, saying what is missing (the way Shopee and PayPal ask). The side
   * is notified and has 48 hours; past that the facts count its silence against it. A new request replaces the last.
   */
  async requestEvidence(
    user: AuthUser,
    disputeId: string,
    input: RequestDisputeEvidenceInput,
    meta: RequestMeta = {},
    now = new Date(),
  ): Promise<BookingDispute> {
    if (!isUuid(disputeId)) throw disputeNotFound();
    const dispute = await this.load(disputeId);
    const { count } = await this.prisma.$transaction(async (tx) => {
      const result = await tx.bookingDispute.updateMany({
        where: { disputeId, status: 'OPEN' },
        data: {
          evidenceRequestedFrom: input.from,
          evidenceRequestNote: input.note,
          evidenceRequestedAt: now,
        },
      });
      if (result.count) {
        await tx.auditLog.create({
          data: {
            action: AuditAction.DISPUTE_EVIDENCE_REQUESTED,
            platformManagerId: user.accountId,
            entityType: ENTITY,
            entityId: disputeId,
            newValue: JSON.stringify({
              bookingId: dispute.bookingId,
              from: input.from,
            }),
            ipAddress: meta.ip,
          },
        });
      }
      return result;
    });
    if (!count) throw statusConflict('The dispute is already decided');

    const { booking } = dispute;
    const code = booking.invoice!.invoiceNumber;
    await this.notifications.create({
      userAccountId:
        input.from === 'CUSTOMER'
          ? booking.customerId
          : booking.hotel.hotelPartnerId,
      type: 'ALERT',
      title: `StayReco cần thêm bằng chứng cho khiếu nại đơn ${code}`,
      message: `${input.note} Hãy gửi trong ${SILENT_HOURS} giờ; quá hạn StayReco phân xử với những gì đã có.`,
      link:
        input.from === 'CUSTOMER'
          ? `/account/bookings/${booking.bookingId}`
          : `/partner/bookings?booking=${booking.bookingId}`,
    });
    return this.toDispute(await this.load(disputeId), 'MANAGER');
  }

  /**
   * The side a platform manager asked sends what it has: a note and up to 5 more files. Only while that request is
   * open, which this closes. On the hotel's side the owner or staff with REFUND.
   */
  async supplement(
    user: AuthUser,
    bookingId: string,
    input: SupplementDisputeInput,
    meta: RequestMeta = {},
    now = new Date(),
  ): Promise<BookingDispute> {
    const { row, viewer } = await this.visible(user, bookingId);
    if (viewer === 'MANAGER') throw disputeNotFound();
    const role =
      viewer === 'HOTEL'
        ? await this.assertCanAnswer(user, row.booking.hotelId)
        : 'CUSTOMER';
    const entry = `[${at(now)}] ${input.note}`;
    const { count } = await this.prisma.$transaction(async (tx) => {
      const current = await tx.bookingDispute.findUniqueOrThrow({
        where: { disputeId: row.disputeId },
        select: { customerAddendum: true, hotelAddendum: true },
      });
      const before =
        viewer === 'CUSTOMER'
          ? current.customerAddendum
          : current.hotelAddendum;
      const addendum = (before ? `${before}\n\n${entry}` : entry).slice(-4000);
      const result = await tx.bookingDispute.updateMany({
        where: {
          disputeId: row.disputeId,
          status: 'OPEN',
          evidenceRequestedFrom: viewer,
        },
        data: {
          evidenceRequestedFrom: null,
          evidenceRequestNote: null,
          evidenceRequestedAt: null,
          ...(viewer === 'CUSTOMER'
            ? { customerAddendum: addendum }
            : { hotelAddendum: addendum }),
        },
      });
      if (result.count) {
        await this.attach(
          tx,
          user.accountId,
          row.disputeId,
          viewer,
          input.evidence,
          now,
          true,
        );
        await tx.auditLog.create({
          data: {
            action: AuditAction.DISPUTE_EVIDENCE_ADDED,
            ...(role === 'CUSTOMER'
              ? { customerId: user.accountId }
              : role === 'STAFF'
                ? { hotelStaffId: user.accountId }
                : { hotelPartnerId: user.accountId }),
            entityType: ENTITY,
            entityId: row.disputeId,
            newValue: JSON.stringify({
              bookingId,
              side: viewer,
              evidence: input.evidence?.length ?? 0,
            }),
            ipAddress: meta.ip,
          },
        });
      }
      return result;
    });
    if (!count) {
      throw statusConflict(
        'StayReco has not asked this side for more evidence, or the dispute is decided',
      );
    }
    return this.toDispute(await this.load(row.disputeId), viewer);
  }

  /** A 5-minute link to one proof file: a platform manager opens any, each side only its own. */
  async evidenceLink(
    user: AuthUser,
    bookingId: string,
    evidenceId: string,
  ): Promise<EvidenceLink> {
    const { row, viewer } = await this.visible(user, bookingId);
    const file = row.evidence.find(
      (e) =>
        e.evidenceId === evidenceId &&
        (viewer === 'MANAGER' || e.side === viewer),
    );
    if (!file) {
      throw new NotFoundException({
        code: ErrorCode.DISPUTE_NOT_FOUND,
        message: 'Evidence not found',
      });
    }
    return {
      url: this.storage.signedUrl(file.fileId, LINK_SECONDS),
      expiresAt: new Date(Date.now() + LINK_SECONDS * 1000).toISOString(),
    };
  }

  /** The platform's queue: OPEN by default, oldest first; decided ones newest first. */
  async list(query: DisputeListQuery): Promise<Paginated<BookingDispute>> {
    // `search`: the booking code, the guest name, or a phone number (contact or account phone, digits only).
    const search = query.search && escapeLike(query.search);
    const phone = phoneQuery(query.search);
    const byPhone = phone ? await bookingIdsByPhone(this.prisma, phone) : [];
    const where = {
      status: query.status,
      booking: search
        ? {
            OR: [
              {
                invoice: {
                  invoiceNumber: { contains: search, mode: 'insensitive' },
                },
              },
              { guestName: { contains: search, mode: 'insensitive' } },
              ...(byPhone.length ? [{ bookingId: { in: byPhone } }] : []),
            ],
          }
        : undefined,
    } satisfies Prisma.BookingDisputeWhereInput;
    const [rows, total] = await Promise.all([
      this.prisma.bookingDispute.findMany({
        where,
        include: disputeInclude,
        orderBy:
          query.status === 'OPEN'
            ? [{ createdAt: 'asc' }, { disputeId: 'asc' }]
            : [{ resolvedAt: 'desc' }, { disputeId: 'asc' }],
        ...pageArgs(query),
      }),
      this.prisma.bookingDispute.count({ where }),
    ]);
    const disputes = await Promise.all(
      rows.map((r) => this.toDispute(r, 'MANAGER')),
    );
    return Paginated.of(disputes, { ...query, total });
  }

  /**
   * A platform manager decides. For the customer: the refund leaves the hotel wallet (pending first, then available)
   * for the customer wallet's available balance, the invoice becomes REFUNDED or PARTIALLY_REFUNDED, a booking still
   * CONFIRMED is cancelled with its nights released, and a compliance case is opened on the partner. For the hotel:
   * nothing moves. Either way the booking can be settled again.
   */
  async resolve(
    user: AuthUser,
    disputeId: string,
    input: ResolveDisputeInput,
    meta: RequestMeta = {},
    now = new Date(),
  ): Promise<BookingDispute> {
    if (!isUuid(disputeId)) throw disputeNotFound();
    const dispute = await this.load(disputeId);
    const { booking } = dispute;
    // A no-show the customer wins says whether the guest stayed or was turned away: one fixes the record, the other
    // refunds a stay that never happened.
    // "No room" on a booking marked no-show can only mean the guest was turned away.
    const noShowWon =
      input.decision === 'CUSTOMER' && booking.status === 'NO_SHOW';
    const outcome =
      input.outcome ??
      (noShowWon && dispute.reason === 'NO_ROOM' ? 'TURNED_AWAY' : undefined);
    if (noShowWon && dispute.reason === 'WRONG_NO_SHOW' && !outcome) {
      throw outcomeInvalid('Say whether the guest stayed or was turned away');
    }
    if (outcome && !noShowWon) {
      throw outcomeInvalid('Only for a booking marked no-show');
    }

    await this.prisma.$transaction(async (tx) => {
      // Conditional on OPEN: two managers deciding at once apply once.
      const { count } = await tx.bookingDispute.updateMany({
        where: { disputeId, status: 'OPEN' },
        data: {
          status:
            input.decision === 'CUSTOMER'
              ? 'RESOLVED_FOR_CUSTOMER'
              : 'RESOLVED_FOR_HOTEL',
          refundAmount:
            input.decision === 'CUSTOMER' ? (input.refundAmount ?? null) : null,
          outcome: outcome ?? null,
          resolutionNote: input.note,
          resolvedById: user.accountId,
          resolvedAt: now,
        },
      });
      if (!count) throw statusConflict('The dispute is already decided');

      if (input.decision === 'CUSTOMER') {
        if (input.refundAmount) {
          await this.refundForCustomer(tx, dispute, input.refundAmount, now);
        }
        if (outcome) {
          await this.reverseNoShow(tx, dispute, outcome, now);
        }
        const caseRow = await tx.policyViolation.create({
          data: {
            platformManagerId: user.accountId,
            hotelPartnerId: booking.hotel.hotelPartnerId,
            violationType: 'BOOKING_DISPUTE',
            description: `${REASON_LABEL[dispute.reason]} - đơn ${booking.invoice!.invoiceNumber}. Khách: ${dispute.description}\nPhân xử: ${input.note}`,
            severity: SEVERITY_OF[dispute.reason],
          },
          select: { policyViolationId: true },
        });
        await tx.auditLog.create({
          data: {
            action: AuditAction.VIOLATION_OPENED,
            platformManagerId: user.accountId,
            entityType: CASE_ENTITY,
            entityId: caseRow.policyViolationId,
            newValue: JSON.stringify({
              hotelId: booking.hotelId,
              evidence: [],
            }),
            ipAddress: meta.ip,
          },
        });
      }
      await tx.auditLog.create({
        data: {
          action: AuditAction.DISPUTE_RESOLVED,
          platformManagerId: user.accountId,
          entityType: ENTITY,
          entityId: disputeId,
          newValue: JSON.stringify({
            bookingId: booking.bookingId,
            decision: input.decision,
            refund: input.refundAmount ?? 0,
            ...(outcome && { outcome }),
          }),
          ipAddress: meta.ip,
        },
      });
    });

    // A refund taken from the available balance may leave it below zero (3.8.5).
    if (input.refundAmount)
      await this.alerts.afterWalletChange(booking.hotelId);

    const code = booking.invoice!.invoiceNumber;
    const refundText = input.refundAmount
      ? `StayReco hoàn ${input.refundAmount.toLocaleString('vi-VN')} đ vào ví của khách.`
      : '';
    const result =
      input.decision === 'HOTEL'
        ? 'StayReco giữ nguyên đơn, không hoàn tiền.'
        : outcome === 'STAYED'
          ? `Đơn được ghi lại là đã ở xong, không còn tính là không đến; điểm thưởng được cộng. ${refundText}`.trim()
          : outcome === 'TURNED_AWAY'
            ? `Khách tới mà không được nhận phòng: đơn được huỷ, không tính là không đến. ${refundText}`.trim()
            : refundText;
    await this.notifications.create({
      userAccountId: booking.customerId,
      type: 'PAYMENT',
      title: `Kết quả khiếu nại đơn ${code}`,
      message: `${result} ${input.note}`,
      link: `/account/bookings/${booking.bookingId}`,
    });
    await this.notifications.create({
      userAccountId: booking.hotel.hotelPartnerId,
      type: 'ALERT',
      title: `Kết quả khiếu nại đơn ${code}`,
      message: `${result} ${input.note}`,
      link: `/partner/bookings?booking=${booking.bookingId}`,
    });
    return this.toDispute(await this.load(disputeId), 'MANAGER');
  }

  /**
   * Rewrites a no-show the customer won (money-rules §7.4). STAYED: the guest was there, so the booking becomes
   * COMPLETED and earns its points on what is still paid; the commission was charged at the no-show, nothing else
   * moves. TURNED_AWAY: the guest came and was refused, so the booking becomes CANCELLED (the refund was made just
   * before), the points and voucher it used come back, and it no longer counts as a no-show. Conditional on NO_SHOW.
   */
  private async reverseNoShow(
    tx: Prisma.TransactionClient,
    dispute: DisputeRow,
    outcome: 'STAYED' | 'TURNED_AWAY',
    now: Date,
  ) {
    const { booking } = dispute;
    const bookingId = booking.bookingId;
    const { count } = await tx.booking.updateMany({
      where: { bookingId, status: 'NO_SHOW' },
      data:
        outcome === 'STAYED'
          ? { status: 'COMPLETED' }
          : { status: 'CANCELLED', cancelledAt: now },
    });
    if (!count) throw statusConflict('The booking is no longer NO_SHOW');

    let points = 0;
    if (outcome === 'STAYED') {
      const { paid, refunded } = await moneyOf(tx, bookingId);
      points = await this.loyalty.earn(tx, {
        customerId: booking.customerId,
        bookingId,
        hotelId: booking.hotelId,
        amountPaid: Prisma.Decimal.max(paid.minus(refunded), 0),
      });
    } else {
      await this.discounts.release(tx, bookingId);
      await this.loyalty.refund(tx, bookingId);
    }
    await recordBookingEvent(tx, {
      action:
        outcome === 'STAYED'
          ? AuditAction.BOOKING_STAY_RESTORED
          : AuditAction.BOOKING_TURNED_AWAY,
      bookingId,
      actor: null,
      at: now,
      value: {
        disputeId: dispute.disputeId,
        ...(points && { loyaltyPoints: points }),
      },
    });
  }

  /**
   * Attaches files the account uploaded (within a day, not attached yet) to one side of the dispute, at most 10 per
   * side. Inside the caller's transaction, so a bad id undoes the whole submission.
   */
  private async attach(
    tx: Prisma.TransactionClient,
    accountId: string,
    disputeId: string,
    side: DisputeSide,
    ids: string[] | undefined,
    now: Date,
    supplement: boolean,
  ) {
    if (!ids?.length) return;
    const rows = await tx.disputeEvidence.findMany({
      where: {
        evidenceId: { in: ids },
        uploadedBy: accountId,
        disputeId: null,
        createdAt: { gte: new Date(now.getTime() - UNATTACHED_MS) },
      },
      select: { evidenceId: true },
    });
    const found = new Set(rows.map((r) => r.evidenceId));
    const missing = ids.findIndex((id) => !found.has(id));
    if (missing >= 0) {
      throw invalidEvidence(
        `evidence.${missing}`,
        'Upload the file with POST /disputes/evidence first, from the same account, within a day',
      );
    }
    const already = await tx.disputeEvidence.count({
      where: { disputeId, side },
    });
    if (already + ids.length > DISPUTE_LIMITS.evidencePerSide) {
      throw invalidEvidence(
        'evidence',
        `At most ${DISPUTE_LIMITS.evidencePerSide} files per side (${already} sent already)`,
      );
    }
    await tx.disputeEvidence.updateMany({
      where: { evidenceId: { in: ids }, disputeId: null },
      data: { disputeId, side, attachedAt: now, supplement },
    });
  }

  /** The owner, or staff with REFUND, speak for the hotel. */
  private async assertCanAnswer(user: AuthUser, hotelId: string) {
    const access = await this.access.assertResource(
      user,
      hotelId,
      'member',
      bookingNotFound,
    );
    if (access.role === 'STAFF' && !access.permissions.includes('REFUND')) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Only the owner or staff with REFUND answer a dispute',
      });
    }
    return access.role;
  }

  /** The booking's dispute and who is reading it; outsiders get BOOKING_NOT_FOUND. */
  private async visible(
    user: AuthUser,
    bookingId: string,
  ): Promise<{ row: DisputeRow; viewer: Viewer }> {
    if (user.role === 'PLATFORM_MANAGER') {
      const row = isUuid(bookingId)
        ? await this.prisma.bookingDispute.findUnique({
            where: { bookingId },
            include: disputeInclude,
          })
        : null;
      if (!row) throw disputeNotFound();
      return { row, viewer: 'MANAGER' };
    }
    if (user.role === 'CUSTOMER') {
      const booking = isUuid(bookingId)
        ? await this.prisma.booking.findUnique({
            where: { bookingId },
            select: { customerId: true },
          })
        : null;
      if (!booking || booking.customerId !== user.accountId) {
        throw bookingNotFound();
      }
      const row = await this.prisma.bookingDispute.findUnique({
        where: { bookingId },
        include: disputeInclude,
      });
      if (!row) throw disputeNotFound();
      return { row, viewer: 'CUSTOMER' };
    }
    return { row: await this.forHotel(user, bookingId), viewer: 'HOTEL' };
  }

  private async refundForCustomer(
    tx: Prisma.TransactionClient,
    dispute: DisputeRow,
    amount: number,
    now: Date,
  ) {
    const { booking } = dispute;
    const bookingId = booking.bookingId;
    const { paid, refunded, hotelWalletId } = await moneyOf(tx, bookingId);
    const refund = new Prisma.Decimal(amount);
    if (refund.gt(paid.minus(refunded))) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Validation failed',
        details: [
          {
            field: 'refundAmount',
            message: `At most ${paid.minus(refunded).toString()} is still refundable`,
          },
        ],
      });
    }

    // What the booking still holds in the hotel's pending balance: nothing once it was settled.
    const settled = await tx.walletTransaction.count({
      where: { bookingId, type: 'SETTLEMENT' },
    });
    const { _sum } = settled
      ? { _sum: { amount: new Prisma.Decimal(0) } }
      : await tx.walletTransaction.aggregate({
          where: { walletId: hotelWalletId, bookingId },
          _sum: { amount: true },
        });
    const pendingLeft = Prisma.Decimal.max(_sum.amount ?? 0, 0);
    const fromPending = Prisma.Decimal.min(refund, pendingLeft);
    const fromAvailable = refund.minus(fromPending);
    const code = booking.invoice!.invoiceNumber;
    const description = `Dispute refund of ${code}`;
    const id = dispute.disputeId;

    if (fromPending.gt(0)) {
      await this.ledger.post(tx, {
        walletId: hotelWalletId,
        type: 'REFUND',
        amount: fromPending.negated(),
        balance: 'pending',
        idempotencyKey: `dispute:${id}:hotel:pending`,
        bookingId,
        description,
      });
    }
    if (fromAvailable.gt(0)) {
      await this.ledger.post(tx, {
        walletId: hotelWalletId,
        type: 'REFUND',
        amount: fromAvailable.negated(),
        balance: 'available',
        idempotencyKey: `dispute:${id}:hotel:available`,
        bookingId,
        description,
      });
    }
    const customerWallet = await this.ledger.customerWallet(
      tx,
      booking.customerId,
    );
    await this.ledger.post(tx, {
      walletId: customerWallet.walletId,
      type: 'REFUND',
      amount: refund,
      balance: 'available',
      idempotencyKey: `dispute:${id}:customer`,
      bookingId,
      description,
    });

    // A stay already completed earned points on this money: the same share goes back (a stay still to come earns
    // on what is left at check-out).
    if (paid.gt(0)) {
      await this.loyalty.revokeEarned(tx, bookingId, refund.div(paid));
    }

    await tx.invoice.update({
      where: { bookingId },
      data: {
        paymentStatus: refunded.plus(refund).gte(paid)
          ? 'REFUNDED'
          : 'PARTIALLY_REFUNDED',
      },
    });
    // A booking still waiting to be stayed in (no room on arrival) ends here, like an approved cancellation.
    if (booking.status === 'CONFIRMED') {
      await tx.booking.update({
        where: { bookingId },
        data: { status: 'CANCELLED', cancelledAt: now },
      });
      await tx.roomCalendars.deleteMany({ where: { bookingId } });
      await closePendingChange(tx, bookingId, now);
      // What the refund left the hotel pays commission, like any cancellation fee (money-rules §5.4); before the code
      // goes back, since the platform's share of the discount is read from it.
      await chargeCancellationCommission(tx, this.ledger, bookingId);
      await this.discounts.release(tx, bookingId);
      await this.loyalty.refund(tx, bookingId);
    }
  }

  /** Paid, a refund still waiting, the window, and a CONFIRMED booking only from check-in or after a refusal. */
  private async assertDisputable(
    bookingId: string,
    booking: {
      status: string;
      checkInDate: Date;
      checkOutDate: Date;
      invoice: { paymentStatus: string } | null;
    },
    now: Date,
  ) {
    if (
      !(DISPUTE_STATUSES_OF_BOOKING as readonly string[]).includes(
        booking.status,
      )
    ) {
      throw notAllowed(`A ${booking.status} booking cannot be disputed`);
    }
    const payment = booking.invoice?.paymentStatus;
    if (payment === 'REFUND_PENDING') {
      throw notAllowed(
        'A refund request is waiting for the hotel: wait for its decision',
      );
    }
    if (payment !== 'PAID' && payment !== 'PARTIALLY_REFUNDED') {
      throw notAllowed('Only a paid booking can be disputed');
    }
    const today = todayInVietnam(now);
    const closes = addDays(
      toCalendarDate(booking.checkOutDate),
      DISPUTE_LIMITS.daysAfterCheckOut,
    );
    if (today > closes) {
      throw notAllowed(`Disputes on this booking closed on ${closes}`);
    }
    if (
      booking.status === 'CONFIRMED' &&
      today < toCalendarDate(booking.checkInDate)
    ) {
      // Before the stay a customer cancels; only a refused refund comes to the platform.
      const { rejection } = await loadBookingHistory(this.prisma, bookingId);
      if (!rejection) {
        throw notAllowed(
          'Before the check-in date, cancel the booking; a dispute is for a refused refund',
        );
      }
    }
  }

  /** The booking's dispute for a member of its hotel; outsiders get BOOKING_NOT_FOUND. */
  private async forHotel(user: AuthUser, bookingId: string) {
    const booking = isUuid(bookingId)
      ? await this.prisma.booking.findUnique({
          where: { bookingId },
          select: { hotelId: true },
        })
      : null;
    await this.access.assertResource(
      user,
      booking?.hotelId,
      'member',
      bookingNotFound,
    );
    const row = await this.prisma.bookingDispute.findUnique({
      where: { bookingId },
      include: disputeInclude,
    });
    if (!row) throw disputeNotFound();
    return row;
  }

  private async load(disputeId: string) {
    const row = await this.prisma.bookingDispute.findUnique({
      where: { disputeId },
      include: disputeInclude,
    });
    if (!row) throw disputeNotFound();
    return row;
  }

  private async toDispute(
    row: DisputeRow,
    viewer: Viewer,
  ): Promise<BookingDispute> {
    const { booking } = row;
    const { paid, refunded } = await moneyOf(this.prisma, booking.bookingId);
    const facts =
      viewer === 'MANAGER' ? await this.facts(row, refunded.toNumber()) : null;
    const request =
      row.evidenceRequestedFrom && row.evidenceRequestedAt
        ? {
            from: row.evidenceRequestedFrom,
            note: row.evidenceRequestNote ?? '',
            requestedAt: row.evidenceRequestedAt.toISOString(),
            dueAt: new Date(
              row.evidenceRequestedAt.getTime() + SILENT_HOURS * 3_600_000,
            ).toISOString(),
          }
        : null;
    const decideBy = workingDaysAfter(
      row.createdAt,
      DISPUTE_LIMITS.decisionWorkingDays,
    );
    const late = Date.now() - decideBy.getTime();
    return {
      id: row.disputeId,
      bookingId: booking.bookingId,
      bookingCode: booking.invoice?.invoiceNumber ?? '',
      hotelId: booking.hotelId,
      hotelName: booking.hotel.name,
      customerName: booking.guestName,
      bookingStatus: booking.status,
      checkInDate: toCalendarDate(booking.checkInDate),
      checkOutDate: toCalendarDate(booking.checkOutDate),
      paid: paid.toNumber(),
      refundable: paid.minus(refunded).toNumber(),
      reason: row.reason,
      description: row.description,
      hotelResponse: row.hotelResponse,
      hotelRespondedAt: row.hotelRespondedAt?.toISOString() ?? null,
      status: row.status,
      refundAmount: row.refundAmount?.toNumber() ?? null,
      outcome: row.outcome,
      resolutionNote: row.resolutionNote,
      createdAt: row.createdAt.toISOString(),
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
      decideBy: decideBy.toISOString(),
      overdueDays:
        row.status === 'OPEN' && late > 0
          ? Math.max(1, Math.floor(late / 86_400_000))
          : 0,
      evidence: row.evidence
        .filter((e) => viewer === 'MANAGER' || e.side === viewer)
        .map(toEvidence),
      // A side sees a request meant for it; the manager sees any.
      evidenceRequest:
        request && (viewer === 'MANAGER' || request.from === viewer)
          ? request
          : null,
      customerAddendum: row.customerAddendum,
      hotelAddendum: row.hotelAddendum,
      facts,
    };
  }

  /**
   * What the platform's own records say (money-rules §7.4), each fact marked with the side it points to. The rule of
   * thumb is that whoever holds the records proves: the hotel keeps the front desk, so a hotel silent for 48 hours, or a
   * desk that looked the booking up, counts for the customer. `suggestion` is the side with more facts; never a verdict.
   */
  private async facts(
    row: DisputeRow,
    refunded: number,
    now = new Date(),
  ): Promise<DisputeFacts> {
    const { booking, reason } = row;
    const { bookingId, hotelId, customerId } = booking;
    const lines: Fact[] = [];
    const night = booking.checkInDate;

    const [items, rooms, nights, events, hotelPast, customerPast] =
      await Promise.all([
        this.prisma.bookingItem.findMany({
          where: { bookingId },
          select: { roomTypeId: true, roomType: { select: { name: true } } },
        }),
        this.prisma.room.findMany({
          where: { roomType: { hotelId } },
          select: { roomTypeId: true, status: true },
        }),
        // Every room of the hotel taken that night, with the booking that holds it.
        this.prisma.roomCalendars.findMany({
          where: {
            date: night,
            bookingId: { not: null },
            room: { roomType: { hotelId } },
            booking: { status: { notIn: ['CANCELLED', 'EXPIRED'] } },
          },
          select: { bookingId: true, room: { select: { roomTypeId: true } } },
        }),
        this.prisma.auditLog.findMany({
          where: {
            entityType: 'booking',
            entityId: bookingId,
            action: {
              in: [
                AuditAction.BOOKING_LOOKED_UP,
                AuditAction.BOOKING_CHECKED_IN,
                AuditAction.BOOKING_NO_SHOW,
                AuditAction.BOOKING_CANCEL_REQUESTED,
                AuditAction.REFUND_REJECTED,
              ],
            },
          },
          orderBy: { createdAt: 'asc' },
          select: {
            action: true,
            createdAt: true,
            newValue: true,
            hotelStaffId: true,
            hotelPartnerId: true,
          },
        }),
        this.prisma.bookingDispute.groupBy({
          by: ['status'],
          where: { booking: { hotelId }, disputeId: { not: row.disputeId } },
          _count: true,
        }),
        this.prisma.bookingDispute.groupBy({
          by: ['status'],
          where: { booking: { customerId }, disputeId: { not: row.disputeId } },
          _count: true,
        }),
      ]);
    const of = (action: AuditAction) =>
      events.filter((e) => e.action === String(action));
    const value = (e: { newValue: string | null }) =>
      JSON.parse(e.newValue ?? '{}') as Record<string, unknown>;

    // Occupancy of the first night, for the room type the guest booked: rooms free in a cheaper type are not the room
    // that was paid for. A type sold out is where a hotel that also sells elsewhere turns a paid guest away.
    const day = toCalendarDate(night);
    const bookedTypes = new Set(items.map((i) => i.roomTypeId));
    for (const item of items) {
      const ofType = rooms.filter((r) => r.roomTypeId === item.roomTypeId);
      const maintenance = ofType.filter(
        (r) => r.status === 'MAINTENANCE',
      ).length;
      const usable = ofType.length - maintenance;
      const taken = nights.filter((n) => n.room.roomTypeId === item.roomTypeId);
      const held = taken.filter((n) => n.bookingId === bookingId).length;
      const full = taken.length >= usable;
      const heldText = held
        ? ` ${held} phòng trong số đó đang được StayReco giữ cho đơn này${reason === 'NO_ROOM' ? ': nếu khách tới mà bị báo hết phòng, phòng giữ cho khách đã bị giao cho người khác' : ''}.`
        : ' Phòng của đơn này không còn được giữ (đã trả lại khi đơn bị huỷ hoặc ghi không đến).';
      lines.push({
        text: `Đêm ${day}, loại ${item.roomType.name}: đã bán ${taken.length}/${usable} phòng${maintenance ? ` (thêm ${maintenance} phòng đang bảo trì)` : ''}${full ? ', tức là kín loại phòng này' : ''}.${heldText}`,
        favours: reason === 'NO_ROOM' && full ? 'CUSTOMER' : null,
      });
    }
    if (reason === 'NO_ROOM') {
      const others = rooms.filter(
        (r) => !bookedTypes.has(r.roomTypeId) && r.status !== 'MAINTENANCE',
      ).length;
      const othersTaken = nights.filter(
        (n) => !bookedTypes.has(n.room.roomTypeId),
      ).length;
      if (others) {
        lines.push({
          text: `Các loại phòng khác còn ${Math.max(others - othersTaken, 0)} phòng trống đêm đó: khách sạn có thể đã đổi phòng cho khách, xem giải trình.`,
          favours: null,
        });
      }
    }

    // The front desk. A lookup shows the guest was at the desk only if it came before the no-show was marked (or,
    // with no no-show, before the complaint); lookups minutes apart are one visit.
    const [noShow] = of(AuditAction.BOOKING_NO_SHOW);
    const cutoff = noShow?.createdAt ?? row.createdAt;
    const until = noShow
      ? 'trước khi đơn bị ghi "không đến"'
      : 'trước khi khách khiếu nại';
    const lookups = of(AuditAction.BOOKING_LOOKED_UP);
    const counted = lookups.filter((e) => e.createdAt <= cutoff);
    const visits = counted.filter(
      (e, i) =>
        i === 0 ||
        e.createdAt.getTime() - counted[i - 1].createdAt.getTime() >
          VISIT_GAP_MS,
    ).length;
    if (visits) {
      lines.push({
        text: `Lễ tân đã tra cứu hoặc quét mã của đơn ${visits} lượt ${until}, lượt đầu lúc ${at(counted[0].createdAt)}: khách đã có mặt ở quầy.`,
        favours:
          reason === 'WRONG_NO_SHOW' || reason === 'NO_ROOM'
            ? 'CUSTOMER'
            : null,
      });
    } else if (reason === 'WRONG_NO_SHOW' || reason === 'NO_ROOM') {
      lines.push({
        text: `Lễ tân chưa từng tra cứu hay quét mã của đơn ${until}.`,
        favours: reason === 'WRONG_NO_SHOW' ? 'HOTEL' : null,
      });
    }
    const late = lookups.length - counted.length;
    if (late) {
      lines.push({
        text: `Có ${late} lần tra cứu sau thời điểm đó: không tính, vì không cho thấy khách có mặt lúc cần.`,
        favours: null,
      });
    }
    const [checkedIn] = of(AuditAction.BOOKING_CHECKED_IN);
    if (checkedIn) {
      lines.push({
        text: `Đơn đã được nhận phòng lúc ${at(checkedIn.createdAt)}.`,
        favours:
          reason === 'NO_ROOM'
            ? 'HOTEL'
            : reason === 'WRONG_NO_SHOW'
              ? 'CUSTOMER'
              : null,
      });
    }
    if (noShow) {
      const by = noShow.hotelStaffId
        ? 'nhân viên khách sạn'
        : noShow.hotelPartnerId
          ? 'chủ khách sạn'
          : 'hệ thống (tới giờ trả phòng mà chưa nhận phòng)';
      lines.push({
        text: `Đơn bị ghi "không đến" lúc ${at(noShow.createdAt)}, bởi ${by}.`,
        favours: null,
      });
    }

    // A refused refund against the policy fixed on the booking.
    const cancels = of(AuditAction.BOOKING_CANCEL_REQUESTED);
    const cancel = cancels[cancels.length - 1];
    if (cancel) {
      const v = value(cancel);
      const free = Number(v.fee) === 0;
      lines.push({
        text: free
          ? `Khách huỷ lúc ${at(cancel.createdAt)}, trong hạn huỷ miễn phí: theo chính sách được hoàn ${vnd(Number(v.refund))}.`
          : `Khách huỷ lúc ${at(cancel.createdAt)}, sau hạn miễn phí: theo chính sách được hoàn ${vnd(Number(v.refund))} (phí ${vnd(Number(v.fee))}).`,
        favours:
          reason === 'REFUND_REFUSED' && Number(v.refund) > 0
            ? 'CUSTOMER'
            : null,
      });
    }
    const rejections = of(AuditAction.REFUND_REJECTED);
    const rejection = rejections[rejections.length - 1];
    if (rejection) {
      const v = value(rejection);
      if (v.code === 'DUPLICATE') {
        lines.push({
          text:
            refunded > 0
              ? `Khách sạn từ chối vì "đã hoàn hoặc trùng yêu cầu", và đơn đúng là đã được hoàn ${vnd(refunded)} trước đó.`
              : 'Khách sạn từ chối vì "đã hoàn hoặc trùng yêu cầu", nhưng đơn chưa từng được hoàn đồng nào.',
          favours: refunded > 0 ? 'HOTEL' : 'CUSTOMER',
        });
      } else if (v.code === 'FRAUD_SUSPECTED') {
        lines.push({
          text: 'Khách sạn từ chối vì nghi gian lận: cần xem bằng chứng khách sạn nêu.',
          favours: null,
        });
      } else {
        lines.push({
          text: `Khách sạn từ chối bằng lý do tự do (trước khi có danh sách lý do): "${String(v.reason)}".`,
          favours: null,
        });
      }
    }

    // Whoever holds the records proves: the hotel has the desk and the rooms. Words alone are not proof, except on a
    // no-show, where the desk's own record (no lookup) is the hotel's evidence.
    const hoursSince = (date: Date) =>
      Math.floor((now.getTime() - date.getTime()) / 3_600_000);
    const hours = hoursSince(row.createdAt);
    const files = (side: DisputeSide) =>
      row.evidence.filter((e) => e.side === side).length;
    const customerFiles = files('CUSTOMER');
    const hotelFiles = files('HOTEL');
    lines.push({
      text: customerFiles
        ? `Khách gửi ${customerFiles} tệp bằng chứng: mở xem bên dưới.`
        : 'Khách chưa gửi tệp bằng chứng nào.',
      favours: null,
    });
    if (row.hotelResponse) {
      lines.push(
        hotelFiles
          ? {
              text: `Khách sạn đã gửi giải trình kèm ${hotelFiles} tệp bằng chứng: mở xem bên dưới.`,
              favours: null,
            }
          : {
              text: 'Khách sạn giải trình nhưng không kèm tệp bằng chứng nào: bên giữ hồ sơ chỉ đưa lời nói.',
              favours: reason === 'WRONG_NO_SHOW' ? null : 'CUSTOMER',
            },
      );
    } else if (hours >= SILENT_HOURS) {
      lines.push({
        text: `Khách sạn chưa giải trình sau ${hours} giờ: người giữ hồ sơ không chứng minh được.`,
        favours: 'CUSTOMER',
      });
    } else {
      lines.push({
        text: `Khách sạn chưa giải trình (còn ${SILENT_HOURS - hours} giờ trước khi được tính là im lặng).`,
        favours: null,
      });
    }

    // More evidence the platform asked for.
    const asked = row.evidenceRequestedFrom;
    if (asked && row.evidenceRequestedAt) {
      const waited = hoursSince(row.evidenceRequestedAt);
      lines.push(
        waited >= SILENT_HOURS
          ? {
              text: `${SIDE_LABEL[asked]} chưa bổ sung bằng chứng StayReco yêu cầu sau ${waited} giờ.`,
              favours: asked === 'CUSTOMER' ? 'HOTEL' : 'CUSTOMER',
            }
          : {
              text: `Đang chờ ${SIDE_LABEL[asked].toLowerCase()} bổ sung bằng chứng (còn ${SILENT_HOURS - waited} giờ).`,
              favours: null,
            },
      );
    }
    if (row.customerAddendum) {
      lines.push({ text: 'Khách đã bổ sung theo yêu cầu.', favours: null });
    }
    if (row.hotelAddendum) {
      lines.push({
        text: 'Khách sạn đã bổ sung theo yêu cầu.',
        favours: null,
      });
    }

    // Both sides' track records.
    const count = (
      groups: { status: string; _count: number }[],
      status: string,
    ) => groups.find((g) => g.status === status)?._count ?? 0;
    const hotelLost = count(hotelPast, 'RESOLVED_FOR_CUSTOMER');
    if (hotelLost) {
      lines.push({
        text: `Khách sạn này đã thua ${hotelLost} khiếu nại khác.`,
        favours: 'CUSTOMER',
      });
    }
    const customerLost = count(customerPast, 'RESOLVED_FOR_HOTEL');
    if (customerLost) {
      lines.push({
        text: `Khách này đã ${customerLost} lần khiếu nại không thành ở các đơn khác.`,
        favours: 'HOTEL',
      });
    }

    const forCustomer = lines.filter((l) => l.favours === 'CUSTOMER').length;
    const forHotel = lines.filter((l) => l.favours === 'HOTEL').length;
    return {
      lines,
      suggestion:
        forCustomer > forHotel
          ? 'CUSTOMER'
          : forHotel > forCustomer
            ? 'HOTEL'
            : null,
    };
  }
}

const toEvidence = (row: {
  evidenceId: string;
  side: DisputeSide | null;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  createdAt: Date;
  attachedAt: Date | null;
  supplement: boolean;
}): DisputeEvidence => ({
  id: row.evidenceId,
  side: row.side,
  contentType: row.contentType,
  sizeBytes: row.sizeBytes,
  sha256: row.sha256,
  uploadedAt: row.createdAt.toISOString(),
  attachedAt: row.attachedAt?.toISOString() ?? null,
  supplement: row.supplement,
});

/** What the booking paid into the hotel wallet, what the customer got back so far, and that hotel wallet. */
async function moneyOf(
  db: Pick<Prisma.TransactionClient, 'walletTransaction'>,
  bookingId: string,
) {
  const payment = await db.walletTransaction.findFirst({
    where: { bookingId, type: 'BOOKING_PAYMENT' },
    select: { amount: true, walletId: true },
  });
  const { _sum } = await db.walletTransaction.aggregate({
    where: {
      bookingId,
      type: 'REFUND',
      wallet: { ownerType: 'CUSTOMER' },
    },
    _sum: { amount: true },
  });
  return {
    paid: payment?.amount ?? new Prisma.Decimal(0),
    refunded: _sum.amount ?? new Prisma.Decimal(0),
    hotelWalletId: payment?.walletId ?? '',
  };
}
