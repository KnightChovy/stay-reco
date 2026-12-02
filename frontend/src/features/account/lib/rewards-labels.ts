import type { LoyaltyEntry, LoyaltyTier, Voucher, WalletTxnType } from "@stayreco/shared";
import i18n from "@/i18n";
import { formatMoney } from "@/features/stays/lib/format";

/** A label map whose values are read from i18n each time one is accessed, so it follows the current language. */
function labelMap<K extends string>(keys: readonly K[], prefix: string): Record<K, string> {
  const map = {} as Record<K, string>;
  for (const key of keys) {
    Object.defineProperty(map, key, { enumerable: true, get: () => i18n.t(`account:${prefix}.${key}`) });
  }
  return map;
}

export const TIER_LABELS: Record<LoyaltyTier, string> = labelMap(
  ["MEMBER", "SILVER", "GOLD", "PLATINUM"] as const,
  "rewards.tiers",
);

/** Lifetime points where each tier starts (docs/api/loyalty.md "Tiers"); only used to draw the progress bar. */
export const TIER_THRESHOLDS: Record<LoyaltyTier, number> = {
  MEMBER: 0,
  SILVER: 10_000,
  GOLD: 30_000,
  PLATINUM: 100_000,
};

export const LOYALTY_ENTRY_LABELS: Record<LoyaltyEntry["kind"], string> = labelMap(
  ["EARNED", "SPENT", "REFUNDED", "REVOKED"] as const,
  "rewards.entryKinds",
);

export const WALLET_TXN_LABELS: Record<WalletTxnType, string> = labelMap(
  ["BOOKING_PAYMENT", "COMMISSION", "PAYOUT", "REFUND", "TOPUP", "SETTLEMENT", "ADJUSTMENT"] as const,
  "wallet.txnTypes",
);

export function formatPoints(points: number) {
  const formatted = new Intl.NumberFormat(i18n.language === "en" ? "en-US" : "vi-VN").format(points);
  return i18n.t("account:rewards.points", { count: points, formatted });
}

/** "Giảm 30%, tối đa 500.000 ₫" / "Giảm 200.000 ₫". */
export function describeVoucherDiscount(voucher: Pick<Voucher, "discountType" | "discountValue" | "maxDiscount">) {
  if (voucher.discountType === "PERCENTAGE") {
    const cap =
      voucher.maxDiscount != null ? i18n.t("account:rewards.discountCap", { amount: formatMoney(voucher.maxDiscount) }) : "";
    return i18n.t("account:rewards.discountPercent", { value: voucher.discountValue, cap });
  }
  return i18n.t("account:rewards.discountAmount", { amount: formatMoney(voucher.discountValue) });
}
