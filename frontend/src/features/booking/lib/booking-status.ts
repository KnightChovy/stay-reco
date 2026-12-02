import type { Booking, BookingStatus, BookingSummary, PaymentStatus } from "@stayreco/shared";
import { formatDateTime } from "@/features/stays/lib/format";
import i18n from "@/i18n";
import { translatedLabels } from "./booking-labels";
import { daysBetween, todayInVietnam } from "./stay-calendar";

/**
 * One source for how a booking's state reads to a customer: labels, the colour of its status pill, which actions it
 * allows and how its free-cancellation deadline stands. Every /account and booking screen uses these.
 */

export const FALLBACK_HOTEL_IMAGE =
  "https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=800&q=80";

export const bookingStatusLabels: Record<BookingStatus, string> = translatedLabels(
  ["PENDING", "CONFIRMED", "CHECKED_IN", "COMPLETED", "CANCELLED", "EXPIRED", "NO_SHOW"] as const,
  "labels.bookingStatus",
);

export const paymentStatusLabels: Record<PaymentStatus, string> = translatedLabels(
  ["UNPAID", "PAID", "REFUND_PENDING", "PARTIALLY_REFUNDED", "REFUNDED", "FAILED"] as const,
  "labels.paymentStatus",
);

/** success: all good · warning: something waits on someone · danger: it did not happen · neutral: over · info: in progress. */
export type StatusTone = "success" | "warning" | "danger" | "neutral" | "info";

type StatusFields = Pick<BookingSummary, "status" | "paymentStatus">;

/** The payment wins when it is the thing that needs attention (a refund waiting, a failed payment). */
export function bookingTone({ status, paymentStatus }: StatusFields): StatusTone {
  if (paymentStatus === "FAILED") return "danger";
  if (paymentStatus === "REFUND_PENDING") return "warning";
  switch (status) {
    case "PENDING":
      return "warning";
    case "CONFIRMED":
      return "success";
    case "CHECKED_IN":
      return "info";
    case "COMPLETED":
    case "EXPIRED":
      return "neutral";
    case "CANCELLED":
    case "NO_SHOW":
      return "danger";
  }
}

/** "Đã xác nhận · Đã thanh toán"; the payment half is left out when it says nothing new. */
export function bookingStatusText({ status, paymentStatus }: StatusFields) {
  const stay = bookingStatusLabels[status];
  const quietPayment =
    (status === "PENDING" && paymentStatus === "UNPAID") || (status === "EXPIRED" && paymentStatus === "FAILED");
  return quietPayment ? stay : `${stay} · ${paymentStatusLabels[paymentStatus]}`;
}

export type BookingActions = {
  canPay: boolean;
  canVoucher: boolean;
  canCancel: boolean;
  canChange: boolean;
};

/** What the customer may do with a booking now; the backend still decides, these only choose which buttons to show. */
export function bookingActions(booking: StatusFields & { changeRequest?: Booking["changeRequest"] }): BookingActions {
  const paidAndConfirmed = booking.status === "CONFIRMED" && booking.paymentStatus === "PAID";
  return {
    canPay: booking.status === "PENDING",
    canVoucher: booking.status === "CONFIRMED" || booking.status === "CHECKED_IN",
    canCancel: paidAndConfirmed,
    canChange: paidAndConfirmed && booking.changeRequest?.status !== "PENDING",
  };
}

/** Whether cancelling is still free, said in words a customer can act on. `now` comes from the caller (render purity). */
export function freeCancelState(cancellation: Booking["cancellation"], now: number) {
  if (!cancellation.freeUntil) {
    return { open: false, label: i18n.t("booking:status.noFreeCancel", { percent: cancellation.feePercent }) };
  }
  const until = Date.parse(cancellation.freeUntil);
  if (until <= now) {
    return { open: false, label: i18n.t("booking:status.freeCancelPassed", { percent: cancellation.feePercent }) };
  }
  const days = daysBetween(todayInVietnam(), new Date(until).toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }));
  const left = days <= 0 ? i18n.t("booking:status.today") : i18n.t("booking:status.daysLeft", { count: days });
  return { open: true, label: i18n.t("booking:status.freeCancelUntil", { date: formatDateTime(cancellation.freeUntil), left }) };
}

/** "Còn 3 ngày nhận phòng", "Đang lưu trú, trả phòng ngày mai"… for a booking card; null when there is nothing ahead. */
export function stayRelativeLabel(booking: StatusFields & { checkIn: string; checkOut: string }, today = todayInVietnam()) {
  if (booking.status === "CHECKED_IN") {
    const left = daysBetween(today, booking.checkOut);
    return left <= 0
      ? i18n.t("booking:status.checkOutToday")
      : left === 1
        ? i18n.t("booking:status.checkOutTomorrow")
        : i18n.t("booking:status.checkOutIn", { count: left });
  }
  if (booking.status !== "CONFIRMED" && booking.status !== "PENDING") return null;
  const days = daysBetween(today, booking.checkIn);
  if (days < 0) return null;
  if (days === 0) return i18n.t("booking:status.checkInToday");
  if (days === 1) return i18n.t("booking:status.checkInTomorrow");
  return i18n.t("booking:status.checkInIn", { count: days });
}
