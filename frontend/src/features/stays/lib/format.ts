import { usePreferencesStore, VND_PER_USD } from "@/lib/preferences-store";

const moneyFormat = new Intl.NumberFormat("vi-VN", {
  style: "currency",
  currency: "VND",
  maximumFractionDigits: 0,
});

const usdFormat = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 2,
});

/** Dates in the language picked in the header. */
const dateLocale = () => (usePreferencesStore.getState().language === "en" ? "en-US" : "vi-VN");

/** A VND amount in the currency picked in the header (USD at a fixed rate, for display only). */
export function formatMoney(amount: number | null | undefined) {
  if (amount == null) return "—";
  if (usePreferencesStore.getState().currency === "USD") return usdFormat.format(amount / VND_PER_USD);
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
