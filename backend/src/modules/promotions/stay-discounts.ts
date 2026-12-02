import type { AppliedDiscount } from '@stayreco/shared';
import { toNumber } from '../../common/http/decimal';
import { Prisma } from '../../generated/prisma/client';

/**
 * The discounts of one stay (BR-06, money-rules §2.1, decided 2026-12-03): the hotel's promotion, then the customer's
 * voucher on what the promotion left. Loyalty points come after both and are not part of this.
 */

/** One of the two discounts, with its amount still in decimals. */
export interface StayDiscountPart {
  kind: 'PROMOTION' | 'VOUCHER';
  promotionId: string;
  voucherId: string | null;
  name: string;
  code: string | null;
  amount: Prisma.Decimal;
  /** A platform campaign (`hotel_id` null): paid by the platform out of its commission (money-rules §5.4). */
  platform: boolean;
}

export interface StayDiscounts {
  /** The promotion that applied by itself; null when none did. */
  promotion: StayDiscountPart | null;
  /** The code the customer typed; null without one. */
  voucher: StayDiscountPart | null;
  /** Both together: what comes off the rooms before the points. */
  amount: Prisma.Decimal;
  /** The part of `amount` platform campaigns gave, which the commission pays back (money-rules §5.4). */
  platformAmount: Prisma.Decimal;
}

export function stayDiscounts(
  promotion: StayDiscountPart | null,
  voucher: StayDiscountPart | null,
): StayDiscounts {
  const parts = [promotion, voucher].filter(
    (p): p is StayDiscountPart => p !== null,
  );
  const sum = (list: StayDiscountPart[]) =>
    list.reduce((n, p) => n.plus(p.amount), new Prisma.Decimal(0));
  return {
    promotion,
    voucher,
    amount: sum(parts),
    platformAmount: sum(parts.filter((p) => p.platform)),
  };
}

export const NO_DISCOUNTS = stayDiscounts(null, null);

/** A part as the API shows it. */
export function publicDiscount(
  part: StayDiscountPart | null,
): AppliedDiscount | null {
  if (!part) return null;
  return {
    kind: part.kind,
    promotionId: part.promotionId,
    voucherId: part.voucherId,
    name: part.name,
    code: part.code,
    amount: toNumber(part.amount),
  };
}

/**
 * The single `discount` older app builds read, kept while they are in use: one part as it is, or both as one line
 * (the voucher's campaign and code, both names, the sum), so `subtotal − discount − points` still adds up.
 */
export function combinedDiscount(d: StayDiscounts): AppliedDiscount | null {
  if (!d.promotion || !d.voucher) {
    return publicDiscount(d.voucher ?? d.promotion);
  }
  return {
    ...publicDiscount(d.voucher)!,
    name: `${d.promotion.name} + ${d.voucher.name}`,
    amount: toNumber(d.amount),
  };
}

/**
 * What `BOOKING_DISCOUNT_APPLIED` keeps of a booking's discounts, written in the booking's transaction. The top level
 * is the shape every reader has used since one discount per booking: `amount` the total off the rooms, `kind`,
 * `promotionId` and `code` the voucher's when there is one. `promotion`, `voucher` and `platformAmount` came with
 * stacking (2026-12-03): the amount each part took, and the platform's share the commission pays back, read as stored
 * because a hotel may edit a campaign's terms afterwards.
 */
export function discountRecord(bookingId: string, d: StayDiscounts) {
  const main = (d.voucher ?? d.promotion)!;
  const part = (p: StayDiscountPart | null) =>
    p && {
      promotionId: p.promotionId,
      voucherId: p.voucherId,
      code: p.code,
      amount: toNumber(p.amount),
      platform: p.platform,
    };
  return {
    bookingId,
    kind: main.kind,
    promotionId: main.promotionId,
    code: main.code,
    amount: toNumber(d.amount),
    platformAmount: toNumber(d.platformAmount),
    promotion: part(d.promotion),
    voucher: part(d.voucher),
  };
}

/** The parts a `BOOKING_DISCOUNT_APPLIED` row kept, as `discountRecord` wrote them. */
export interface RecordedPart {
  promotionId: string;
  voucherId: string | null;
  code: string | null;
  amount: number;
  platform: boolean;
}

/**
 * The stacked parts of a `BOOKING_DISCOUNT_APPLIED` value, or null for a row written before stacking (one discount,
 * no `platformAmount`), which its readers still work out as before.
 */
export function recordedParts(value: string | null): {
  promotion: RecordedPart | null;
  voucher: RecordedPart | null;
  platformAmount: number;
} | null {
  const v = JSON.parse(value ?? '{}') as Record<string, unknown>;
  if (typeof v.platformAmount !== 'number') return null;
  const part = (p: unknown): RecordedPart | null => {
    if (!p || typeof p !== 'object') return null;
    const r = p as Record<string, unknown>;
    return {
      promotionId: String(r.promotionId),
      voucherId: typeof r.voucherId === 'string' ? r.voucherId : null,
      code: typeof r.code === 'string' ? r.code : null,
      amount: Number(r.amount ?? 0),
      platform: r.platform === true,
    };
  };
  return {
    promotion: part(v.promotion),
    voucher: part(v.voucher),
    platformAmount: v.platformAmount,
  };
}
