import { format } from "date-fns";
import { enUS, vi } from "date-fns/locale";
import i18n from "@/i18n";
import type {
  BookingStatus,
  DayOfWeek,
  HotelStatus,
  PaymentStatus,
  PriceRuleType,
  PricingRule,
  RoomStatus,
} from "@stayreco/shared";

export type StatusTone = "success" | "warning" | "danger" | "info" | "muted";

export const toneClasses: Record<StatusTone, string> = {
  success: "bg-emerald-50 text-emerald-700 border-emerald-200",
  warning: "bg-amber-50 text-amber-700 border-amber-200",
  danger: "bg-red-50 text-red-700 border-red-200",
  info: "bg-sky-50 text-sky-700 border-sky-200",
  muted: "bg-slate-100 text-slate-600 border-slate-200",
};

type Labelled = { label: string; tone: StatusTone };

/** Read at access time so the label follows the current language. */
function labelled(key: string, tone: StatusTone): Labelled {
  return {
    get label() {
      return i18n.t(`staffOps:${key}`);
    },
    tone,
  };
}

function translatedMap<K extends string>(prefix: string, keys: readonly K[]): Record<K, string> {
  const map = {} as Record<K, string>;
  for (const key of keys) {
    Object.defineProperty(map, key, { enumerable: true, get: () => i18n.t(`staffOps:${prefix}.${key}`) });
  }
  return map;
}

function dateLocale() {
  return i18n.language?.startsWith("en") ? enUS : vi;
}

export const hotelStatusLabels: Record<HotelStatus, Labelled> = {
  DRAFT: labelled("hotelStatus.DRAFT", "muted"),
  PENDING_VERIFICATION: labelled("hotelStatus.PENDING_VERIFICATION", "warning"),
  ACTIVE: labelled("hotelStatus.ACTIVE", "success"),
  SUSPENDED: labelled("hotelStatus.SUSPENDED", "danger"),
  INACTIVE: labelled("hotelStatus.INACTIVE", "muted"),
};

export const roomStatusLabels: Record<RoomStatus, Labelled> = {
  AVAILABLE: labelled("roomStatus.AVAILABLE", "success"),
  OCCUPIED: labelled("roomStatus.OCCUPIED", "info"),
  CLEANING: labelled("roomStatus.CLEANING", "warning"),
  MAINTENANCE: labelled("roomStatus.MAINTENANCE", "danger"),
};

export const bookingStatusLabels: Record<BookingStatus, Labelled> = {
  PENDING: labelled("bookingStatus.PENDING", "warning"),
  CONFIRMED: labelled("bookingStatus.CONFIRMED", "info"),
  CHECKED_IN: labelled("bookingStatus.CHECKED_IN", "success"),
  COMPLETED: labelled("bookingStatus.COMPLETED", "muted"),
  CANCELLED: labelled("bookingStatus.CANCELLED", "danger"),
  NO_SHOW: labelled("bookingStatus.NO_SHOW", "danger"),
  EXPIRED: labelled("bookingStatus.EXPIRED", "muted"),
};

export const paymentStatusLabels: Record<PaymentStatus, Labelled> = {
  UNPAID: labelled("paymentStatus.UNPAID", "warning"),
  PAID: labelled("paymentStatus.PAID", "success"),
  REFUND_PENDING: labelled("paymentStatus.REFUND_PENDING", "info"),
  PARTIALLY_REFUNDED: labelled("paymentStatus.PARTIALLY_REFUNDED", "info"),
  REFUNDED: labelled("paymentStatus.REFUNDED", "muted"),
  FAILED: labelled("paymentStatus.FAILED", "danger"),
};

const moneyFormat = new Intl.NumberFormat("vi-VN", {
  style: "currency",
  currency: "VND",
  maximumFractionDigits: 2,
});

export function formatMoney(amount: number | null | undefined) {
  return amount == null ? "—" : moneyFormat.format(amount);
}

/** `YYYY-MM-DD` → "dd/MM/yyyy" for a calendar date (no time-zone shift). */
export function formatCalendarDate(date: string) {
  const [year, month, day] = date.split("-");
  return `${day}/${month}/${year}`;
}

/** ISO instant → "dd/MM/yyyy HH:mm" in the viewer's time zone. */
export function formatDateTime(iso: string | null | undefined) {
  return iso ? format(new Date(iso), "dd/MM/yyyy HH:mm", { locale: dateLocale() }) : "—";
}

export function weekdayLabel(date: string) {
  return format(new Date(`${date}T00:00:00`), "EEEE", { locale: dateLocale() });
}

export const priceRuleTypeLabels: Record<PriceRuleType, string> = translatedMap<PriceRuleType>("priceRuleType", [
  "BASE",
  "SEASON",
  "EARLY_BIRD",
  "LAST_MINUTE",
]);

export const dayOfWeekLabels: Record<DayOfWeek, string> = translatedMap<DayOfWeek>("dayOfWeek", [
  "MON",
  "TUE",
  "WED",
  "THU",
  "FRI",
  "SAT",
  "SUN",
]);

/** "-15%", "+200.000 ₫" or "= 5.500.000 ₫": how the rule changes the base price. */
export function adjustmentLabel(rule: Pick<PricingRule, "adjustmentType" | "adjustmentValue">) {
  const value = rule.adjustmentValue;
  if (rule.adjustmentType === "SET_PRICE") return `= ${formatMoney(value)}`;
  const sign = value > 0 ? "+" : "−";
  const amount = Math.abs(value);
  return rule.adjustmentType === "PERCENT" ? `${sign}${amount}%` : `${sign}${formatMoney(amount)}`;
}
