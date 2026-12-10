import { Prisma } from '../../generated/prisma/client';
import { AuditAction } from '../audit/audit.service';
import { campaignDiscount, type DiscountTerms } from '../promotions/discount';
import { recordedParts } from '../promotions/stay-discounts';
import { addOnsOf } from './booking-invoice';
import {
  PLATFORM_WALLET_ID,
  type WalletLedger,
} from '../wallets/wallet-ledger';

/** Booking total × the rate fixed at booking (a percent, e.g. 8.00), rounded half up to whole dong (O6). */
export function commissionOf(
  total: Prisma.Decimal,
  ratePercent: Prisma.Decimal,
): Prisma.Decimal {
  return total
    .times(ratePercent)
    .dividedBy(100)
    .toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP);
}

/**
 * The commission of a booking that took a **platform** discount (money-rules §2.1, §5.4): the platform pays for its
 * own discount out of its commission.
 *
 * The rate applies to the total as it would have been without the discount, and the discount comes off what the
 * platform keeps, so the hotel nets exactly what it would have without the voucher. A platform discount is capped at
 * the lowest commission rate (`PLATFORM_DISCOUNT_CAP_PERCENT`), so this is never below 0; the floor only guards a
 * figure written by hand. With no platform discount it is `commissionOf(total, rate)`.
 */
export function commissionAfterPlatformDiscount(
  total: Prisma.Decimal,
  ratePercent: Prisma.Decimal,
  platformDiscount: Prisma.Decimal,
): Prisma.Decimal {
  const commission = commissionOf(
    total.plus(platformDiscount),
    ratePercent,
  ).minus(platformDiscount);
  return commission.isNegative() ? new Prisma.Decimal(0) : commission;
}

/** What a booking carries that the platform discount is computed from. */
export interface PlatformDiscountSource {
  /** Sum of the booking items: the rooms the discount was taken from, add-ons excluded. */
  roomSubtotal: Prisma.Decimal;
  /** The campaign's terms when it is the platform's (`hotel_id` null), the voucher's when one was typed; else null. */
  terms: DiscountTerms | null;
}

/**
 * The platform discount of a booking made before discounts stacked (2026-12-03), worked out again from the room
 * subtotal and the voucher's (or campaign's) terms - by the same `campaignDiscount` the quote used. Later bookings
 * keep the amount given (`bookingPlatformDiscount`).
 */
export function platformDiscountOf(source: PlatformDiscountSource) {
  if (!source.terms) return new Prisma.Decimal(0);
  return campaignDiscount(source.roomSubtotal, source.terms, true);
}

/**
 * The platform discount of a booking, in the caller's transaction: the amount kept when it was made
 * (`BOOKING_DISCOUNT_APPLIED`, `platformAmount`), or for a booking made before that was kept, worked out again.
 */
export async function bookingPlatformDiscount(
  tx: Prisma.TransactionClient,
  bookingId: string,
): Promise<Prisma.Decimal> {
  const applied = await tx.auditLog.findFirst({
    where: {
      entityType: 'booking',
      entityId: bookingId,
      action: AuditAction.BOOKING_DISCOUNT_APPLIED,
    },
    select: { newValue: true },
  });
  const parts = applied && recordedParts(applied.newValue);
  if (parts) return new Prisma.Decimal(parts.platformAmount);
  return platformDiscountOf(await platformDiscountSource(tx, bookingId));
}

/** What a booking made before discounts stacked works its platform discount out from, in the caller's transaction. */
export async function platformDiscountSource(
  tx: Prisma.TransactionClient,
  bookingId: string,
): Promise<PlatformDiscountSource> {
  const booking = await tx.booking.findUniqueOrThrow({
    where: { bookingId },
    select: {
      items: { select: { subtotal: true } },
      voucher: {
        select: { discountType: true, discountValue: true, maxDiscount: true },
      },
      promotion: {
        select: { hotelId: true, discountType: true, discountValue: true },
      },
    },
  });
  const roomSubtotal = booking.items.reduce(
    (n, i) => n.plus(i.subtotal),
    new Prisma.Decimal(0),
  );
  const platformWide = booking.promotion && booking.promotion.hotelId === null;
  return {
    roomSubtotal,
    terms: platformWide ? (booking.voucher ?? booking.promotion) : null,
  };
}

/**
 * The platform commission of a completed stay or a no-show (money-rules §5.4), as a pair: hotel wallet pending
 * −commission, platform wallet available +commission. The idempotency keys write it once per booking. Resolves to the
 * commission. A booking the hotel cancelled for no room pays it too, from the available balance (`from`): everything
 * it paid went back, so nothing is left in pending to settle (decision 06/12).
 */
export async function chargeCommission(
  tx: Prisma.TransactionClient,
  ledger: WalletLedger,
  bookingId: string,
  from: 'pending' | 'available' = 'pending',
): Promise<Prisma.Decimal> {
  const booking = await tx.booking.findUniqueOrThrow({
    where: { bookingId },
    select: {
      totalAmount: true,
      commissionRate: true,
      invoice: { select: { invoiceNumber: true } },
      hotelId: true,
    },
  });
  const commission = commissionAfterPlatformDiscount(
    booking.totalAmount,
    booking.commissionRate,
    await bookingPlatformDiscount(tx, bookingId),
  );
  await postCommission(tx, ledger, {
    bookingId,
    hotelId: booking.hotelId,
    commission,
    description: `Commission on ${booking.invoice!.invoiceNumber}`,
    from,
  });
  return commission;
}

/** What a cancellation that left the hotel money is charged on (money-rules §5.4). */
export interface KeptAmounts {
  /** What the hotel keeps: paid − refunded to the customer. */
  kept: Prisma.Decimal;
  /** The part of the payment the cancellation fee is a percent of: paid − prepaid add-ons (§7.1). */
  roomPart: Prisma.Decimal;
  /** The booking's platform discount (`bookingPlatformDiscount`). */
  platformDiscount: Prisma.Decimal;
}

/**
 * The commission on the money a hotel keeps from a cancellation (money-rules §5.4, decision 2026-12-02): the rate fixed
 * on the booking, on what the hotel kept. The platform pays for its own discount in the same share as the fee is of
 * the room part, so the hotel nets what it would have kept without the platform's voucher: 2,000,000 of rooms with a
 * 100,000 platform code, a 100 % fee, keeps 1,900,000 and pays 2,000,000 × 8 % − 100,000 = 60,000. 0 when nothing is
 * kept.
 */
export function cancellationCommission(
  { kept, roomPart, platformDiscount }: KeptAmounts,
  ratePercent: Prisma.Decimal,
): Prisma.Decimal {
  if (!kept.gt(0)) return new Prisma.Decimal(0);
  const share = roomPart.gt(0)
    ? Prisma.Decimal.min(kept.dividedBy(roomPart), 1)
    : new Prisma.Decimal(0);
  const discountShare = platformDiscount
    .times(share)
    .toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP);
  return commissionAfterPlatformDiscount(kept, ratePercent, discountShare);
}

/**
 * The commission of a cancelled booking that left the hotel money (money-rules §5.4): the whole payment with nothing
 * refunded, the fee of a partial refund, or what a dispute refund left. Charged in the cancellation's transaction,
 * after its refund rows, with the keys of a stay's commission, so a booking pays commission once whatever ends it.
 * Nothing is written when everything was refunded or the payment never went through the hotel wallet. Call it before
 * `DiscountService.release`, which takes the code off the booking and with it the platform discount. Resolves to the
 * commission, or null when nothing was charged.
 */
export async function chargeCancellationCommission(
  tx: Prisma.TransactionClient,
  ledger: WalletLedger,
  bookingId: string,
): Promise<Prisma.Decimal | null> {
  const booking = await tx.booking.findUniqueOrThrow({
    where: { bookingId },
    select: {
      hotelId: true,
      commissionRate: true,
      invoice: { select: { invoiceNumber: true } },
      addOns: { select: { payment: true, amount: true } },
    },
  });
  const payment = await tx.walletTransaction.findFirst({
    where: { bookingId, type: 'BOOKING_PAYMENT' },
    select: { amount: true },
  });
  if (!payment) return null;
  const { _sum } = await tx.walletTransaction.aggregate({
    where: { bookingId, type: 'REFUND', wallet: { ownerType: 'CUSTOMER' } },
    _sum: { amount: true },
  });
  const kept = payment.amount.minus(_sum.amount ?? 0);
  if (!kept.gt(0)) return null;

  const commission = cancellationCommission(
    {
      kept,
      roomPart: payment.amount.minus(addOnsOf(booking, 'PREPAID')),
      platformDiscount: await bookingPlatformDiscount(tx, bookingId),
    },
    booking.commissionRate,
  );
  await postCommission(tx, ledger, {
    bookingId,
    hotelId: booking.hotelId,
    commission,
    description: `Commission on the cancellation fee of ${booking.invoice!.invoiceNumber}`,
  });
  return commission;
}

/** The commission pair: hotel wallet −commission (pending by default), platform wallet available +commission, once per booking. */
async function postCommission(
  tx: Prisma.TransactionClient,
  ledger: WalletLedger,
  {
    bookingId,
    hotelId,
    commission,
    description,
    from = 'pending',
  }: {
    bookingId: string;
    hotelId: string;
    commission: Prisma.Decimal;
    description: string;
    from?: 'pending' | 'available';
  },
) {
  const hotelWallet = await ledger.hotelWallet(tx, hotelId);
  await ledger.post(tx, {
    walletId: hotelWallet.walletId,
    type: 'COMMISSION',
    amount: commission.negated(),
    balance: from,
    idempotencyKey: `commission:${bookingId}:hotel`,
    bookingId,
    description,
  });
  await ledger.post(tx, {
    walletId: PLATFORM_WALLET_ID,
    type: 'COMMISSION',
    amount: commission,
    balance: 'available',
    idempotencyKey: `commission:${bookingId}:platform`,
    bookingId,
    description,
  });
}
