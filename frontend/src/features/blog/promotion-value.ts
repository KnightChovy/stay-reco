import type { PublicPromotion } from "@stayreco/shared";
import { formatMoney } from "@/features/stays/lib/format";

/** "Giảm 15%", "Giảm đến 8%" (platform campaigns are capped) or "Giảm 200.000 ₫". */
export function promotionValue(promo: PublicPromotion, t: (key: string, opts?: Record<string, unknown>) => string) {
  if (promo.discountType === 'FIXED_AMOUNT') return t('promotions.active.offAmount', { amount: formatMoney(promo.discountValue) });
  const pct = promo.maxDiscountPercent != null ? Math.min(promo.discountValue, promo.maxDiscountPercent) : promo.discountValue;
  return promo.maxDiscountPercent != null ? t('promotions.active.upTo', { pct }) : t('promotions.active.offPct', { pct });
}
