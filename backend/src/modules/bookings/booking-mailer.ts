import { Injectable, Logger } from '@nestjs/common';
import { daysBetween } from '@stayreco/shared';
import {
  addDays,
  toCalendarDate,
  vietnamDateTime,
} from '../../common/http/calendar-date';
import type { NotificationType, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  fromTime,
  lateCheckoutPolicyOf,
  lateCheckoutRowsSelect,
} from '../hotels/hotel.mapper';
import { MailComposer } from '../mail/mail-composer';
import { blocksFromLines } from '../mail/mail-layout';
import { type MailMessage, MailService } from '../mail/mail.service';
import { NotificationsService } from '../notifications/notifications.service';
import { DEFAULT_CHECK_IN_TIME, DEFAULT_CHECK_OUT_TIME } from '../stays/offer';
import { type GuestChanges, loadBookingHistory } from './booking-history';

const detailsSelect = {
  bookingId: true,
  status: true,
  checkInDate: true,
  checkOutDate: true,
  numGuests: true,
  totalAmount: true,
  guestName: true,
  freeCancelUntil: true,
  cancelFeePercent: true,
  invoice: { select: { invoiceNumber: true } },
  // Role rows share the account id, so these are the notification recipients too.
  customerId: true,
  customer: {
    select: { userAccount: { select: { email: true, fullName: true } } },
  },
  items: {
    select: { numRooms: true, roomType: { select: { name: true } } },
    orderBy: [{ roomType: { name: 'asc' } }, { bookingItemId: 'asc' }],
  },
  hotel: {
    select: {
      name: true,
      checkInTime: true,
      checkOutTime: true,
      hotelProperties: lateCheckoutRowsSelect,
      hotelPartnerId: true,
      hotelPartner: {
        select: { userAccount: { select: { email: true } } },
      },
      // The staff who handle refunds (slide 08), bookings (change requests) or the front desk (automatic check-outs),
      // only while their account is active.
      hotelStaffs: {
        where: {
          permissions: { hasSome: ['REFUND', 'BOOKING', 'FRONT_DESK'] },
          userAccount: { status: 'ACTIVE' },
        },
        select: {
          hotelStaffId: true,
          permissions: true,
          userAccount: { select: { email: true } },
        },
      },
    },
  },
} satisfies Prisma.BookingSelect;

type Details = Prisma.BookingGetPayload<{ select: typeof detailsSelect }>;

/** 2000000 → "2.000.000 ₫". */
const money = (amount: number | Prisma.Decimal) =>
  `${new Intl.NumberFormat('vi-VN').format(Number(amount))} ₫`;

/** "2026-11-20" → "20/11/2026". */
const day = (date: string) => date.split('-').reverse().join('/');

/** An instant shown in Vietnam time, "14:00 17/11/2026". */
const moment = (at: Date) => {
  const local = new Date(at.getTime() + 7 * 3_600_000).toISOString();
  return `${local.slice(11, 16)} ${day(local.slice(0, 10))}`;
};

/**
 * Booking emails in Vietnamese (decision P10, extended 2026-10-24 and in phase 3): to the customer on payment,
 * cancellation, the refund decision and the change-request decision, and to the hotel (owner, staff with REFUND or
 * BOOKING) when a refund or a change request needs them. Every email also writes an in-app notification for the same
 * person (O12). Called after the change is committed; sends in the background and never throws, so a mail problem
 * cannot slow down or undo a booking change.
 */
@Injectable()
export class BookingMailer {
  private readonly logger = new Logger('BookingMailer');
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

  bookingConfirmed(bookingId: string) {
    return this.safely(bookingId, async (b, out) => {
      const policy = b.freeCancelUntil
        ? `Hủy miễn phí trước ${moment(b.freeCancelUntil)}; sau đó phí hủy ${Number(b.cancelFeePercent)}% số tiền đã trả.`
        : `Đơn này không có thời gian hủy miễn phí; phí hủy ${Number(b.cancelFeePercent)}% số tiền đã trả.`;
      await this.toCustomer(out, b, `Xác nhận đặt phòng ${code(b)}`, [
        `Đơn đặt phòng ${code(b)} đã được thanh toán và xác nhận.`,
        '',
        ...stay(b),
        `Đã thanh toán: ${money(b.totalAmount)}`,
        policy,
        ...lateCheckoutLine(b),
        '',
        `Xem đơn và voucher nhận phòng: ${this.customerLink(b)}`,
        '',
        'Cảm ơn bạn đã đặt phòng qua StayReco.',
      ]);
    });
  }

  /**
   * A transfer below the booking total was credited to the wallet (W4) and the wallet still does not pay the booking:
   * either it is still short, or the booking stopped waiting for payment and the money stays in the wallet.
   */
  walletToppedUp(
    bookingId: string,
    topUp: { amount: number; walletBalance: number },
  ) {
    return this.safely(bookingId, async (b, out) => {
      const received = `StayReco đã nhận ${money(topUp.amount)} chuyển khoản với nội dung ${code(b)} và cộng vào ví của bạn. Số dư ví: ${money(topUp.walletBalance)}.`;
      const lines =
        b.status === 'PENDING'
          ? [
              received,
              `Đơn ${code(b)} cần ${money(b.totalAmount)}, ví còn thiếu ${money(Number(b.totalAmount) - topUp.walletBalance)}.`,
              `Hãy chuyển thêm số còn thiếu với cùng nội dung ${code(b)} trước khi hết thời gian giữ phòng; khi ví đủ, đơn được thanh toán trọn bằng ví và xác nhận tự động.`,
              '',
              `Xem đơn: ${this.customerLink(b)}`,
            ]
          : [
              received,
              `Đơn ${code(b)} không còn chờ thanh toán, nên số tiền này vẫn nằm trong ví. Bạn có thể dùng ví để thanh toán trọn một đơn khác.`,
              '',
              `Xem đơn: ${this.customerLink(b)}`,
            ];
      await this.toCustomer(
        out,
        b,
        `Đã nạp ${money(topUp.amount)} vào ví cho đơn ${code(b)}`,
        lines,
        'PAYMENT',
      );
    });
  }

  /** Nothing to refund: the booking is already cancelled. */
  cancelledAtOnce(bookingId: string) {
    return this.safely(bookingId, async (b, out) => {
      const { cancelRequest } = await loadBookingHistory(
        this.prisma,
        bookingId,
      );
      await this.toCustomer(out, b, `Đơn ${code(b)} đã được hủy`, [
        `Đơn đặt phòng ${code(b)} đã được hủy theo yêu cầu của bạn.`,
        `Lý do: ${cancelRequest?.reason ?? ''}`,
        '',
        'Theo chính sách hủy đã chốt khi đặt phòng, đơn này không có tiền hoàn lại.',
        '',
        `Xem đơn: ${this.customerLink(b)}`,
      ]);
    });
  }

  /** Money to refund: the customer is told it is waiting, the hotel that it has to decide. */
  refundRequested(bookingId: string) {
    return this.safely(bookingId, async (b, out) => {
      const { cancelRequest } = await loadBookingHistory(
        this.prisma,
        bookingId,
      );
      if (!cancelRequest) return;
      const checkInAt = checkInMoment(b);
      // Only requests made before the check-in time are approved automatically (P11).
      const autoApproval =
        cancelRequest.at < checkInAt
          ? [
              `Nếu khách sạn chưa quyết định trước ${moment(checkInAt)} (giờ nhận phòng), yêu cầu sẽ được duyệt tự động.`,
            ]
          : [];

      await this.toCustomer(
        out,
        b,
        `Đã nhận yêu cầu hủy đơn ${code(b)}`,
        [
          `Chúng tôi đã nhận yêu cầu hủy đơn ${code(b)}.`,
          `Số tiền dự kiến hoàn: ${money(cancelRequest.refund)} (phí hủy ${money(cancelRequest.fee)}).`,
          '',
          'Khách sạn sẽ xem xét yêu cầu; phòng vẫn được giữ cho bạn cho tới khi có quyết định.',
          ...autoApproval,
          '',
          `Xem đơn: ${this.customerLink(b)}`,
        ],
        'PAYMENT',
      );
      await this.toHotel(
        out,
        b,
        'REFUND',
        `Yêu cầu hoàn tiền mới: ${code(b)}`,
        [
          `Khách vừa hủy đơn ${code(b)} và có tiền cần hoàn.`,
          '',
          ...stay(b),
          `Khách: ${b.guestName}`,
          `Lý do: ${cancelRequest.reason}`,
          `Số tiền hoàn: ${money(cancelRequest.refund)} (phí hủy ${money(cancelRequest.fee)})`,
          ...autoApproval,
          '',
          `Xử lý yêu cầu: ${this.partnerLink()}`,
        ],
        'PAYMENT',
      );
    });
  }

  refundForwarded(bookingId: string, note: string) {
    return this.safely(bookingId, async (b, out) => {
      await this.toOwner(
        out,
        b,
        `Yêu cầu hoàn tiền ${code(b)} đã được nhân viên chuyển tới`,
        [
          `Nhân viên đã kiểm tra yêu cầu hoàn tiền của đơn ${code(b)} và chuyển tới bạn để quyết định.`,
          `Ghi chú: ${note}`,
          '',
          `Xử lý yêu cầu: ${this.partnerLink()}`,
        ],
        'PAYMENT',
      );
    });
  }

  /** `automatic`: approved by the system at the check-in time; the owner is told too. */
  refundApproved(bookingId: string, automatic = false) {
    return this.safely(bookingId, async (b, out) => {
      const { cancelRequest } = await loadBookingHistory(
        this.prisma,
        bookingId,
      );
      const refund = money(cancelRequest?.refund ?? 0);
      await this.toCustomer(
        out,
        b,
        `Hoàn tiền đơn ${code(b)} đã được duyệt`,
        [
          `Yêu cầu hủy đơn ${code(b)} đã được duyệt. Đơn đã được hủy.`,
          `${refund} đã được cộng vào ví StayReco của bạn.`,
          '',
          `Xem đơn: ${this.customerLink(b)}`,
        ],
        'PAYMENT',
      );
      if (automatic) {
        await this.toOwner(
          out,
          b,
          `Đã tự động duyệt hoàn tiền đơn ${code(b)}`,
          [
            `Yêu cầu hoàn tiền của đơn ${code(b)} chưa được quyết định khi tới giờ nhận phòng, nên hệ thống đã tự động duyệt.`,
            `Số tiền hoàn: ${refund}. Đơn đã được hủy và phòng đã được mở bán lại.`,
          ],
          'PAYMENT',
        );
      }
    });
  }

  /**
   * The hotel had no room for the guest and cancelled (decision 06/12): the customer is told everything paid is back
   * in their wallet and that compensation is between them and the hotel; the owner hears of it when staff did it.
   */
  cancelledForNoRoom(
    bookingId: string,
    reason: string,
    refund: number,
    byStaff: boolean,
  ) {
    return this.safely(bookingId, async (b, out) => {
      await this.toCustomer(
        out,
        b,
        `Khách sạn đã hủy đơn ${code(b)}`,
        [
          `${b.hotel.name} không thể bố trí phòng cho đơn ${code(b)} nên đã hủy đơn.`,
          `Lý do: ${reason}`,
          '',
          `Toàn bộ số tiền bạn đã trả (${money(refund)}) đã được cộng vào ví StayReco của bạn. Điểm và mã giảm giá đã dùng cho đơn cũng được trả lại.`,
          'Khoản bồi thường thêm (nếu có), ví dụ chuyển bạn sang khách sạn khác, do bạn và khách sạn tự thỏa thuận trực tiếp.',
          '',
          `Xem đơn: ${this.customerLink(b)}`,
        ],
        'PAYMENT',
      );
      if (byStaff) {
        await this.toOwner(
          out,
          b,
          `Đơn ${code(b)} đã bị hủy vì không có phòng`,
          [
            `Lễ tân đã hủy đơn ${code(b)} vì khách sạn không thể bố trí phòng cho khách.`,
            `Lý do: ${reason}`,
            `Đã hoàn ${money(refund)} cho khách. Hoa hồng StayReco của đơn vẫn được tính như một lượt lưu trú.`,
          ],
          'PAYMENT',
        );
      }
    });
  }

  refundRejected(bookingId: string, reason: string) {
    return this.safely(bookingId, async (b, out) => {
      await this.toCustomer(
        out,
        b,
        `Yêu cầu hoàn tiền đơn ${code(b)} bị từ chối`,
        [
          `Khách sạn đã từ chối yêu cầu hủy và hoàn tiền của đơn ${code(b)}.`,
          `Lý do: ${reason}`,
          '',
          'Đơn đặt phòng vẫn được giữ nguyên. Nếu bạn cho rằng lý do này không đúng, hãy bấm "Báo sự cố" trên đơn: StayReco sẽ xem xét và phân xử.',
          `Xem đơn: ${this.customerLink(b)}`,
        ],
        'PAYMENT',
      );
    });
  }

  /** A change request for the hotel (owner, staff with BOOKING) to decide (UC43). */
  changeRequested(bookingId: string, changes: GuestChanges) {
    return this.safely(bookingId, async (b, out) => {
      await this.toHotel(
        out,
        b,
        'BOOKING',
        `Yêu cầu đổi thông tin đơn ${code(b)}`,
        [
          `Khách yêu cầu đổi thông tin của đơn ${code(b)}:`,
          ...changeLines(changes),
          '',
          ...stay(b),
          '',
          `Xử lý yêu cầu: ${this.partnerLink()}`,
        ],
      );
    });
  }

  changeAccepted(bookingId: string, changes: GuestChanges) {
    return this.safely(bookingId, async (b, out) => {
      await this.toCustomer(out, b, `Đơn ${code(b)} đã được cập nhật`, [
        `Khách sạn đã chấp nhận yêu cầu đổi thông tin của đơn ${code(b)}:`,
        ...changeLines(changes),
        '',
        `Xem đơn: ${this.customerLink(b)}`,
      ]);
    });
  }

  changeRejected(bookingId: string, reason: string) {
    return this.safely(bookingId, async (b, out) => {
      await this.toCustomer(
        out,
        b,
        `Yêu cầu đổi thông tin đơn ${code(b)} bị từ chối`,
        [
          `Khách sạn đã từ chối yêu cầu đổi thông tin của đơn ${code(b)}.`,
          `Lý do: ${reason}`,
          '',
          'Đơn đặt phòng vẫn giữ thông tin cũ.',
          `Xem đơn: ${this.customerLink(b)}`,
        ],
      );
    });
  }

  /**
   * A stay the system checked out at 00:00 of the second day after its check-out date (decision 2026-12-11): an
   * in-app notification only, to the owner and the active staff with FRONT_DESK, so someone checks the rooms.
   */
  autoCheckedOut(bookingId: string) {
    return this.safely(bookingId, async (b) => {
      const { checkedInRooms } = await loadBookingHistory(
        this.prisma,
        bookingId,
      );
      const rooms = (checkedInRooms ?? []).map((r) => r.roomNumber).join(', ');
      const closedOn = day(addDays(toCalendarDate(b.checkOutDate), 2));
      const subject = `Đơn ${code(b)} đã được tự động trả phòng`;
      const lines = [
        `Đơn ${code(b)} (khách ${b.guestName}, trả phòng ngày ${day(toCalendarDate(b.checkOutDate))}) chưa được trả phòng nên hệ thống đã tự trả phòng lúc 00:00 ngày ${closedOn}.` +
          (rooms
            ? ` Phòng ${rooms} chuyển sang Đang dọn: hãy kiểm tra phòng rồi bấm Dọn xong.`
            : '') +
          ' Đơn tự trả phòng không ghi phí trả phòng muộn.',
      ];
      await this.notify(
        b.hotel.hotelPartnerId,
        'BOOKING',
        subject,
        lines,
        PARTNER_PATH,
      );
      for (const s of b.hotel.hotelStaffs) {
        if (!s.permissions.includes('FRONT_DESK')) continue;
        await this.notify(
          s.hotelStaffId,
          'BOOKING',
          subject,
          lines,
          staffPath(b),
        );
      }
    });
  }

  /**
   * The morning of the check-out day (decision 2026-12-13): the guest in house is reminded of the hotel's check-out time
   * and its late check-out fee, so they leave on time or tell the front desk first. In the app and on their phone only.
   */
  checkOutReminder(bookingId: string) {
    return this.safely(bookingId, async (b) => {
      const checkOut = fromTime(b.hotel.checkOutTime) ?? DEFAULT_CHECK_OUT_TIME;
      await this.notify(
        b.customerId,
        'BOOKING',
        `${CHECK_OUT_REMINDER_TITLE} trước ${checkOut} – đơn ${code(b)}`,
        [
          `Đơn ${code(b)} tại ${b.hotel.name} trả phòng hôm nay (${day(toCalendarDate(b.checkOutDate))}) trước ${checkOut}.`,
          ...lateCheckoutLine(b),
          'Cần ở thêm, hãy báo lễ tân trước giờ trả phòng.',
        ],
        customerPath(b),
      );
    });
  }

  /** Resolves once the emails already started are sent (tests wait on it instead of guessing a delay). */
  async idle() {
    while (this.pending.size) await Promise.all([...this.pending]);
  }

  /**
   * Sends in the background: the request (and SePay's webhook, which must answer within 30 s) never waits for SMTP.
   */
  private safely(
    bookingId: string,
    send: (booking: Details, out: MailMessage[]) => Promise<void>,
  ): void {
    const task: Promise<void> = this.deliver(bookingId, send).finally(() =>
      this.pending.delete(task),
    );
    this.pending.add(task);
  }

  /**
   * The notifications are written while `send` runs; the emails it queued in `out` go after, so a slow SMTP server
   * never delays a notification.
   */
  private async deliver(
    bookingId: string,
    send: (booking: Details, out: MailMessage[]) => Promise<void>,
  ) {
    try {
      const booking = await this.prisma.booking.findUnique({
        where: { bookingId },
        select: detailsSelect,
      });
      if (!booking) return;
      const out: MailMessage[] = [];
      await send(booking, out);
      for (const message of out) await this.mail.send(message);
    } catch (err) {
      this.logger.error(
        `Booking email for ${bookingId} failed: ${String(err)}`,
      );
    }
  }

  private async toCustomer(
    out: MailMessage[],
    b: Details,
    subject: string,
    lines: string[],
    type: NotificationType = 'BOOKING',
  ) {
    await this.notify(b.customerId, type, subject, lines, customerPath(b));
    out.push(
      this.composer.compose(b.customer.userAccount.email, subject, {
        // The email goes to the account that booked, who may have booked for another guest.
        greeting: `Xin chào ${b.customer.userAccount.fullName},`,
        blocks: blocksFromLines(lines),
        reason:
          'Bạn nhận email này vì đã đặt phòng qua StayReco bằng tài khoản dùng địa chỉ email này.',
      }),
    );
  }

  /** An email to the owner or a staff member of the booking's hotel. */
  private hotelEmail(to: string, b: Details, subject: string, lines: string[]) {
    return this.composer.compose(to, subject, {
      greeting: `Xin chào khách sạn ${b.hotel.name},`,
      blocks: blocksFromLines(lines),
      reason: `Bạn nhận email này vì là chủ hoặc nhân viên của khách sạn ${b.hotel.name} trên StayReco.`,
    });
  }

  private async toOwner(
    out: MailMessage[],
    b: Details,
    subject: string,
    lines: string[],
    type: NotificationType = 'BOOKING',
  ) {
    const owner = b.hotel;
    await this.notify(owner.hotelPartnerId, type, subject, lines, PARTNER_PATH);
    out.push(
      this.hotelEmail(owner.hotelPartner.userAccount.email, b, subject, lines),
    );
  }

  /** The owner and the active staff with `permission`: one notification and one email each. */
  private async toHotel(
    out: MailMessage[],
    b: Details,
    permission: 'REFUND' | 'BOOKING',
    subject: string,
    lines: string[],
    type: NotificationType = 'BOOKING',
  ) {
    await this.toOwner(out, b, subject, lines, type);
    const owner = b.hotel.hotelPartner.userAccount.email;
    for (const s of b.hotel.hotelStaffs) {
      if (!s.permissions.includes(permission)) continue;
      await this.notify(s.hotelStaffId, type, subject, lines, staffPath(b));
      // A staff account sharing the owner's address gets the email once.
      if (s.userAccount.email === owner) continue;
      out.push(this.hotelEmail(s.userAccount.email, b, subject, lines));
    }
  }

  /**
   * The in-app notification next to an email (O12): the subject as title, the first paragraph as message. Never
   * blocks the email: a failed insert is logged.
   */
  private async notify(
    userAccountId: string,
    type: NotificationType,
    title: string,
    lines: string[],
    link: string,
  ) {
    const end = lines.indexOf('');
    const message = (end < 0 ? lines : lines.slice(0, end)).join(' ');
    try {
      await this.notifications.create({
        userAccountId,
        type,
        title,
        message,
        link,
      });
    } catch (err) {
      this.logger.error(
        `Notification for ${userAccountId} failed: ${String(err)}`,
      );
    }
  }

  private customerLink(b: Details) {
    return `${this.composer.webApp()}/account/bookings/${b.bookingId}`;
  }

  private partnerLink() {
    return `${this.composer.webApp()}/partner/bookings`;
  }
}

const code = (b: Details) => b.invoice!.invoiceNumber;

/** How every check-out reminder's title starts: the reminder job finds the ones already sent by it. */
export const CHECK_OUT_REMINDER_TITLE = 'Hôm nay trả phòng';

/** App paths the notifications open (O12). */
export const customerBookingPath = (bookingId: string) =>
  `/account/bookings/${bookingId}`;
const customerPath = (b: Details) => customerBookingPath(b.bookingId);
const staffPath = (b: Details) => `/staff/bookings/${b.bookingId}`;
const PARTNER_PATH = '/partner/bookings';

function stay(b: Details) {
  const checkIn = toCalendarDate(b.checkInDate);
  const checkOut = toCalendarDate(b.checkOutDate);
  const rooms = b.items.reduce((n, i) => n + i.numRooms, 0);
  return [
    `Khách sạn: ${b.hotel.name}`,
    `Loại phòng: ${b.items.map((i) => `${i.roomType.name} × ${i.numRooms} phòng`).join(', ')}`,
    `Nhận phòng: ${day(checkIn)} – Trả phòng: ${day(checkOut)} (${daysBetween(checkIn, checkOut)} đêm)`,
    `Số khách: ${b.numGuests ?? rooms}`,
  ];
}

/** The hotel's late check-out policy in one line (L7), or nothing when checking out late is free. */
function lateCheckoutLine(b: Details) {
  const policy = lateCheckoutPolicyOf(b.hotel.hotelProperties);
  if (!policy) return [];
  const checkOut = fromTime(b.hotel.checkOutTime) ?? DEFAULT_CHECK_OUT_TIME;
  return [
    `Trả phòng sau ${checkOut}: miễn phí ${policy.graceMinutes} phút, sau đó ${policy.beforeCutoffPercent}% giá đêm cuối ` +
      `trước ${policy.cutoffTime} và ${policy.afterCutoffPercent}% từ ${policy.cutoffTime}; thanh toán tại khách sạn.`,
  ];
}

/** One line per changed guest detail; a cleared value shows as "(bỏ trống)". */
function changeLines(changes: GuestChanges) {
  const labels: Record<keyof GuestChanges, string> = {
    guestName: 'Tên khách',
    contactPhone: 'Số điện thoại',
    arrivalTime: 'Giờ đến dự kiến',
    specialRequests: 'Yêu cầu đặc biệt',
  };
  return (Object.keys(labels) as (keyof GuestChanges)[])
    .filter((field) => field in changes)
    .map((field) => `- ${labels[field]}: ${changes[field] ?? '(bỏ trống)'}`);
}

/** The hotel check-in time on the check-in date, in Vietnam time (14:00 when not set). */
function checkInMoment(b: Details) {
  return vietnamDateTime(
    toCalendarDate(b.checkInDate),
    fromTime(b.hotel.checkInTime) ?? DEFAULT_CHECK_IN_TIME,
  );
}
