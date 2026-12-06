import type { Voucher } from '@stayreco/shared';
import { formatVnd } from './stay';

/** Điều khoản khuyến mãi tự áp dụng (`GET /promotions?hotelId=`) dùng để tính giảm giá hiển thị. */
export type AutoCampaign = {
  discountType: 'PERCENTAGE' | 'FIXED_AMOUNT';
  discountValue: number;
  /** Chỉ khuyến mãi của StayReco có: chặn ở phần trăm này của tiền phòng. */
  maxDiscountPercent?: number | null;
  minBookingAmount?: number | null;
};

/**
 * Số tiền các khuyến mãi tự áp dụng trừ khỏi `subtotal`, theo đúng quy tắc của backend (promotions/discount.ts), như
 * autoDiscount của web: lấy khuyến mãi giảm nhiều nhất trong số đạt mức tối thiểu; khuyến mãi của StayReco chặn ở phần
 * trăm của nó; không bao giờ quá tiền phòng.
 */
export function autoDiscount(subtotal: number, campaigns: readonly AutoCampaign[] | undefined) {
  let best = 0;
  for (const c of campaigns ?? []) {
    if (c.minBookingAmount != null && subtotal < c.minBookingAmount) continue;
    let amount = c.discountType === 'PERCENTAGE' ? Math.round((subtotal * c.discountValue) / 100) : c.discountValue;
    if (c.maxDiscountPercent != null) amount = Math.min(amount, Math.floor((subtotal * c.maxDiscountPercent) / 100));
    best = Math.max(best, Math.min(amount, subtotal));
  }
  return best;
}

/** "-10%": phần đã giảm so với giá gốc, ít nhất 1%. */
export const discountLabel = (amount: number, before: number) => (amount > 0 && before > 0 ? `-${Math.max(1, Math.round((amount / before) * 100))}%` : undefined);

/** "Giảm 10%, tối đa 200.000 ₫" hoặc "Giảm 100.000 ₫". */
export const voucherValue = (v: Pick<Voucher, 'discountType' | 'discountValue' | 'maxDiscount'>) =>
  v.discountType === 'PERCENTAGE'
    ? `Giảm ${v.discountValue}%${v.maxDiscount ? `, tối đa ${formatVnd(v.maxDiscount)}` : ''}`
    : `Giảm ${formatVnd(v.discountValue)}`;
