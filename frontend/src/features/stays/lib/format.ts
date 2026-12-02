import { usePreferencesStore } from "@/lib/preferences-store";

const moneyFormat = new Intl.NumberFormat("vi-VN", {
  style: "currency",
  currency: "VND",
  maximumFractionDigits: 0,
});

/** Dates in the language picked in the header. */
const dateLocale = () => (usePreferencesStore.getState().language === "en" ? "en-US" : "vi-VN");

/** A VND amount, e.g. "2.600.000 ₫". */
export function formatMoney(amount: number | null | undefined) {
  if (amount == null) return "—";
  return moneyFormat.format(amount);
}

/** `YYYY-MM-DD` → "dd/MM/yyyy" without a time-zone shift. */
export function formatDate(date: string | null | undefined) {
  if (!date) return "—";
  const [year, month, day] = date.split("-");
  return `${day}/${month}/${year}`;
}

/** ISO instant → "dd/MM/yyyy HH:mm". */
export function formatDateTime(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(dateLocale(), {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}


export function formatWeekday(date: string) {
  return new Intl.DateTimeFormat(dateLocale(), { weekday: "long" }).format(new Date(`${date}T00:00:00`));
}

/** "-15%" from what a campaign takes off a stay and the price before it; nothing when there is no discount. */
export function discountLabel(amount: number | null | undefined, before: number | null | undefined) {
  if (!amount || !before) return undefined;
  return `-${Math.max(1, Math.round((amount / before) * 100))}%`;
}

/** The campaign terms the automatic discount is worked out from (`GET /promotions?hotelId=`). */
export type AutoCampaign = {
  discountType: "PERCENTAGE" | "FIXED_AMOUNT";
  discountValue: number;
  maxDiscountPercent?: number | null;
  minBookingAmount?: number | null;
};

/**
 * What the campaigns that apply by themselves take off `subtotal`, by the backend's own rule (discount.ts): the one
 * that saves most, once the stay reaches its minimum, a platform campaign capped at its percent, never below 0.
 */
export function autoDiscount(subtotal: number, campaigns: readonly AutoCampaign[] | undefined) {
  let best = 0;
  for (const c of campaigns ?? []) {
    if (c.minBookingAmount != null && subtotal < c.minBookingAmount) continue;
    let amount = c.discountType === "PERCENTAGE" ? Math.round((subtotal * c.discountValue) / 100) : c.discountValue;
    if (c.maxDiscountPercent != null) amount = Math.min(amount, Math.floor((subtotal * c.maxDiscountPercent) / 100));
    best = Math.max(best, Math.min(amount, subtotal));
  }
  return best;
}
