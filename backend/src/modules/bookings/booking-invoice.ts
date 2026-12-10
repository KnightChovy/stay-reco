import type { BookingInvoice } from '@stayreco/shared';
import { toNumber } from '../../common/http/decimal';
import { type AddOnPayment, Prisma } from '../../generated/prisma/client';
import { AuditAction } from '../audit/audit.service';
import { LOYALTY_ACTIONS } from '../loyalty/loyalty.service';
import { pointsValue } from '../loyalty/points';
import { type RecordedPart, recordedParts } from '../promotions/stay-discounts';
import type { BookingWithDetails } from './booking.mapper';

/**
 * What the invoice row does not keep apart: `invoice.discount_amount` is the promotion, the voucher **and** the points
 * (money-rules §2.1). The parts are in the audit log - the discounts on `BOOKING_DISCOUNT_APPLIED`, the points on the
 * loyalty `SPENT` entry - the same split the platform figures read.
 */
export interface InvoiceParts {
  /** From `BOOKING_DISCOUNT_APPLIED`; null when the booking has no discount or the row was never written. */
  discountAmount: number | null;
  pointsUsed: number;
  /**
   * The campaign of a booking whose code was given back (a cancellation or an expired hold, `DiscountService.release`
   * clears `promotion_id` and `voucher_id`), read from the same audit row; null otherwise. Bookings made before
   * discounts stacked only.
   */
  released?: ReleasedDiscount | null;
  /**
   * The promotion and the voucher as the booking took them, for a booking made since discounts stack (2026-12-03);
   * null before, where the one discount is worked out from the booking's campaign.
   */
  stacked?: {
    promotion: InvoiceDiscount | null;
    voucher: InvoiceDiscount | null;
  } | null;
}

type InvoiceDiscount = NonNullable<BookingInvoice['discount']>;

export interface ReleasedDiscount {
  kind: 'PROMOTION' | 'VOUCHER';
  name: string;
  code: string | null;
}

/** Statuses after which `DiscountService.release` may have taken the campaign off the booking. */
const RELEASED_STATUSES: readonly string[] = ['CANCELLED', 'EXPIRED'];

type Db = Pick<Prisma.TransactionClient, 'auditLog' | 'promotion'>;

const parse = (value: string | null) =>
  JSON.parse(value ?? '{}') as Record<string, unknown>;
const amountOf = (value: string | null, key: 'amount' | 'points') =>
  Math.abs(Number(parse(value)[key] ?? 0));

export async function loadInvoiceParts(
  db: Db,
  booking: {
    bookingId: string;
    status: string;
    promotionId: string | null;
    loyaltyProgramId: string | null;
    invoice: { discountAmount: Prisma.Decimal } | null;
  },
): Promise<InvoiceParts> {
  const mentions = `"bookingId":"${booking.bookingId}"`;
  // A cancelled or expired booking may have had its code given back: something was still taken off its invoice.
  const maybeReleased =
    !booking.promotionId &&
    RELEASED_STATUSES.includes(booking.status) &&
    !!booking.invoice?.discountAmount.gt(0);
  const [discount, spent] = await Promise.all([
    booking.promotionId || maybeReleased
      ? db.auditLog.findFirst({
          where: {
            action: AuditAction.BOOKING_DISCOUNT_APPLIED,
            newValue: { contains: mentions },
          },
          select: { newValue: true },
        })
      : null,
    booking.loyaltyProgramId
      ? db.auditLog.findFirst({
          where: {
            action: LOYALTY_ACTIONS.SPENT,
            entityType: 'loyalty_account',
            newValue: { contains: mentions },
          },
          orderBy: { createdAt: 'asc' },
          select: { newValue: true },
        })
      : null,
  ]);
  const recorded = discount && recordedParts(discount.newValue);
  return {
    discountAmount: discount ? amountOf(discount.newValue, 'amount') : null,
    pointsUsed: spent ? amountOf(spent.newValue, 'points') : 0,
    released:
      maybeReleased && discount && !recorded
        ? await releasedDiscount(db, discount.newValue)
        : null,
    stacked: recorded ? await stackedDiscounts(db, recorded) : null,
  };
}

/** The promotion and the voucher a booking kept, named after their campaigns. */
async function stackedDiscounts(
  db: Db,
  recorded: { promotion: RecordedPart | null; voucher: RecordedPart | null },
): Promise<NonNullable<InvoiceParts['stacked']>> {
  const ids = [recorded.promotion, recorded.voucher].flatMap((p) =>
    p ? [p.promotionId] : [],
  );
  const names = new Map(
    (
      await db.promotion.findMany({
        where: { promotionId: { in: ids } },
        select: { promotionId: true, name: true },
      })
    ).map((p) => [p.promotionId, p.name]),
  );
  const line = (
    kind: InvoiceDiscount['kind'],
    p: RecordedPart | null,
  ): InvoiceDiscount | null =>
    p && {
      kind,
      name: names.get(p.promotionId) ?? '',
      code: p.code,
      amount: p.amount,
    };
  return {
    promotion: line('PROMOTION', recorded.promotion),
    voucher: line('VOUCHER', recorded.voucher),
  };
}

/**
 * The single `discount` older app builds read: one part as it is, or both as one line (both names, the voucher code,
 * the sum), so `subtotal − discount − points` still adds up.
 */
function combined(
  promotion: InvoiceDiscount | null,
  voucher: InvoiceDiscount | null,
): InvoiceDiscount | null {
  if (!promotion || !voucher) return voucher ?? promotion;
  return {
    kind: 'VOUCHER',
    name: promotion.name + ' + ' + voucher.name,
    code: voucher.code,
    amount: promotion.amount + voucher.amount,
  };
}

/** The campaign named by a `BOOKING_DISCOUNT_APPLIED` row, or null when it is not there any more. */
async function releasedDiscount(
  db: Db,
  value: string | null,
): Promise<ReleasedDiscount | null> {
  const applied = parse(value);
  const promotionId =
    typeof applied.promotionId === 'string' ? applied.promotionId : null;
  const promotion = promotionId
    ? await db.promotion.findUnique({
        where: { promotionId },
        select: { name: true },
      })
    : null;
  if (!promotion) return null;
  return {
    kind: applied.kind === 'VOUCHER' ? 'VOUCHER' : 'PROMOTION',
    name: promotion.name,
    code: typeof applied.code === 'string' ? applied.code : null,
  };
}

/** The add-on lines of one kind, summed. */
export function addOnsOf(
  b: { addOns: { payment: AddOnPayment; amount: Prisma.Decimal }[] },
  payment: AddOnPayment,
): Prisma.Decimal {
  return b.addOns
    .filter((l) => l.payment === payment)
    .reduce((n, l) => n.plus(l.amount), new Prisma.Decimal(0));
}

export function toBookingInvoice(
  b: BookingWithDetails,
  parts: InvoiceParts,
): BookingInvoice {
  const invoice = b.invoice!;
  const subtracted = invoice.discountAmount;
  const head = {
    number: invoice.invoiceNumber,
    paymentMethod: invoice.paymentMethod,
    subtotal: toNumber(invoice.subtotal),
    addOnsTotal: toNumber(addOnsOf(b, 'PREPAID')),
  };
  const tail = {
    tax: toNumber(invoice.taxAmount),
    total: toNumber(invoice.totalAmount),
    frontDeskDue: toNumber(addOnsOf(b, 'FRONT_DESK')),
    currency: invoice.currency,
  };

  // Since discounts stack, each part is the amount kept with the booking and the points are what is left.
  if (parts.stacked) {
    const { promotion, voucher } = parts.stacked;
    const discounts = (promotion?.amount ?? 0) + (voucher?.amount ?? 0);
    return {
      ...head,
      promotion,
      voucher,
      discount: combined(promotion, voucher),
      points:
        parts.pointsUsed > 0
          ? {
              used: parts.pointsUsed,
              amount: toNumber(subtracted.minus(discounts)),
            }
          : null,
      ...tail,
    };
  }

  const released = b.promotionId === null ? (parts.released ?? null) : null;
  const hasDiscount = b.promotionId !== null || released !== null;
  const hasPoints = parts.pointsUsed > 0;

  // One of the two alone takes the whole subtraction. With both, the discount amount comes from its audit row; if
  // that write failed (it is not in the booking's transaction), the points are valued at the programme's rate and
  // the discount is the rest.
  let pointsAmount = new Prisma.Decimal(0);
  if (hasPoints) {
    if (!hasDiscount) pointsAmount = subtracted;
    else if (parts.discountAmount !== null)
      pointsAmount = subtracted.minus(parts.discountAmount);
    else if (b.loyaltyProgram)
      pointsAmount = pointsValue(
        parts.pointsUsed,
        b.loyaltyProgram.pointValue,
        subtracted,
      );
  }
  const discountAmount = subtracted.minus(pointsAmount);

  // A booking made before discounts stacked had one discount, the promotion or the voucher.
  const discount: InvoiceDiscount | null =
    hasDiscount && b.promotion
      ? {
          kind: b.voucher ? 'VOUCHER' : 'PROMOTION',
          name: b.promotion.name,
          code: b.voucher?.code ?? null,
          amount: toNumber(discountAmount),
        }
      : released
        ? { ...released, amount: toNumber(discountAmount) }
        : null;
  return {
    ...head,
    promotion: discount?.kind === 'PROMOTION' ? discount : null,
    voucher: discount?.kind === 'VOUCHER' ? discount : null,
    discount,
    points: hasPoints
      ? { used: parts.pointsUsed, amount: toNumber(pointsAmount) }
      : null,
    ...tail,
  };
}
