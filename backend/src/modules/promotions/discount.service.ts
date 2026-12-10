import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ErrorCode } from '../../common/errors/error-code';
import { todayInVietnam } from '../../common/http/calendar-date';
import { toNumber } from '../../common/http/decimal';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  bestDiscount,
  campaignDiscount,
  campaignUsable,
  meetsMinimum,
} from './discount';
import {
  type StayDiscountPart,
  type StayDiscounts,
  stayDiscounts,
} from './stay-discounts';

/** A discount that could apply, with the amount it would take off, before the best one is picked. */
type Candidate = StayDiscountPart;

/** The campaign a stay gets by itself and what it takes off, for the search results. */
export interface AutomaticDiscount {
  promotionId: string;
  name: string;
  discountType: 'PERCENTAGE' | 'FIXED_AMOUNT';
  discountValue: number;
  amount: number;
}

/**
 * The campaigns of `campaigns` that apply to a stay of `subtotal` by themselves today, with what each takes off.
 * `campaigns` are already switched on, not code-only, and the hotel's own or the platform's.
 */
function automaticOf(
  campaigns: Prisma.PromotionGetPayload<object>[],
  subtotal: Prisma.Decimal,
  today: string,
): Candidate[] {
  return campaigns
    .filter(
      (p) =>
        campaignUsable(p, today) && meetsMinimum(subtotal, p.minBookingAmount),
    )
    .map((p) => ({
      kind: 'PROMOTION' as const,
      promotionId: p.promotionId,
      voucherId: null,
      name: p.name,
      code: null,
      platform: p.hotelId === null,
      // A platform campaign is capped at the lowest commission rate (money-rules §2.1).
      amount: campaignDiscount(subtotal, p, p.hotelId === null),
    }))
    .filter((c) => c.amount.greaterThan(0));
}

const voucherNotFound = () =>
  new NotFoundException({
    code: ErrorCode.VOUCHER_NOT_FOUND,
    message: 'Discount code not found',
  });

/**
 * Decides the discounts a stay gets (BR-06, money-rules §2.1, decided 2026-12-03).
 *
 * Two sources. A **promotion** is a campaign the hotel runs; it applies on its own, with nothing typed. A **voucher**
 * is one customer's personal code. They stack, in that order: the best promotion comes off the rooms, then the
 * voucher off what the promotion left - so the price a guest saw on the hotel page is the one a code then lowers.
 * One promotion and one voucher at most; the loyalty points come after both.
 *
 * Nothing here holds or spends anything: quoting a stay is read-only, and the voucher is only marked as used when
 * the booking is actually created.
 */
@Injectable()
export class DiscountService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The discounts of a stay whose rooms come to `subtotal` at `hotelId`, with an optional code the customer typed:
   * the best promotion on the rooms, then the code on what the promotion left, its minimum checked against that.
   *
   * A code that cannot be used is an error rather than a silent fallback: a customer who typed one deserves to know
   * why it did not work, instead of watching the total quietly stay the same.
   */
  async forStay(
    customerId: string,
    hotelId: string,
    subtotal: Prisma.Decimal,
    code?: string,
    today = todayInVietnam(),
  ): Promise<StayDiscounts> {
    const promotion = bestDiscount(
      await this.automaticCandidates(hotelId, subtotal, today),
    );
    const left = promotion ? subtotal.minus(promotion.amount) : subtotal;
    const voucher = code
      ? await this.voucherCandidate(customerId, hotelId, left, code, today)
      : null;
    return stayDiscounts(promotion, voucher);
  }

  /**
   * Campaigns that apply by themselves: the hotel's own, plus the platform-wide ones (`hotel_id` null), that are
   * usable today and that the stay is large enough for.
   *
   * A code-only campaign (`requiresCode`) is **not** one of them: it is addressed to chosen customers, and applying
   * it to everyone as well would make their codes pointless. Issuing a voucher sets the flag, and a hotel may set it
   * from the start, so a campaign meant for codes no longer applies to everyone until its first code goes out.
   */
  private async automaticCandidates(
    hotelId: string,
    subtotal: Prisma.Decimal,
    today: string,
  ): Promise<Candidate[]> {
    const campaigns = await this.prisma.promotion.findMany({
      where: {
        isActive: true,
        requiresCode: false,
        OR: [{ hotelId }, { hotelId: null }],
      },
    });
    return automaticOf(campaigns, subtotal, today);
  }

  /**
   * The campaign each stay gets by itself, for many hotels at once (the search results): one query for all of them,
   * and the same rule as `forStay` without a code, so the price a card shows is the price the booking will take.
   * Hotels where nothing applies are left out of the map.
   */
  async automaticForHotels(
    subtotals: Map<string, Prisma.Decimal>,
    today = todayInVietnam(),
  ): Promise<Map<string, AutomaticDiscount>> {
    const out = new Map<string, AutomaticDiscount>();
    if (!subtotals.size) return out;
    const campaigns = await this.prisma.promotion.findMany({
      where: {
        isActive: true,
        requiresCode: false,
        OR: [{ hotelId: { in: [...subtotals.keys()] } }, { hotelId: null }],
      },
    });
    for (const [hotelId, subtotal] of subtotals) {
      const own = campaigns.filter(
        (p) => p.hotelId === hotelId || p.hotelId === null,
      );
      const best = bestDiscount(automaticOf(own, subtotal, today));
      const campaign =
        best && own.find((p) => p.promotionId === best.promotionId);
      if (best && campaign) {
        out.set(hotelId, {
          promotionId: campaign.promotionId,
          name: campaign.name,
          discountType: campaign.discountType,
          discountValue: toNumber(campaign.discountValue),
          amount: toNumber(best.amount),
        });
      }
    }
    return out;
  }

  /**
   * The code the customer typed, checked against every reason it might not apply, on `subtotal`: the rooms less the
   * promotion already taken off them.
   */
  private async voucherCandidate(
    customerId: string,
    hotelId: string,
    subtotal: Prisma.Decimal,
    code: string,
    today: string,
  ): Promise<Candidate> {
    const voucher = await this.prisma.voucher.findUnique({
      where: { code: code.trim().toUpperCase() },
      include: { promotion: true },
    });
    // Someone else's code is "not found", not "forbidden": a customer must not be able to probe which codes exist.
    if (!voucher || voucher.customerId !== customerId) throw voucherNotFound();

    if (voucher.usedAt) {
      throw new ConflictException({
        code: ErrorCode.VOUCHER_ALREADY_USED,
        message: 'This code has already been used',
      });
    }
    if (voucher.expiresAt && voucher.expiresAt <= new Date()) {
      throw new ConflictException({
        code: ErrorCode.VOUCHER_EXPIRED,
        message: 'This code has expired',
      });
    }
    if (!campaignUsable(voucher.promotion, today)) {
      throw new ConflictException({
        code: ErrorCode.VOUCHER_EXPIRED,
        message: 'The campaign behind this code is no longer running',
      });
    }
    // A campaign of another hotel; a platform-wide one (`hotel_id` null) covers every hotel.
    if (voucher.promotion.hotelId && voucher.promotion.hotelId !== hotelId) {
      throw new ConflictException({
        code: ErrorCode.VOUCHER_NOT_APPLICABLE,
        message: 'This code is for another hotel',
      });
    }
    if (!meetsMinimum(subtotal, voucher.promotion.minBookingAmount)) {
      throw new ConflictException({
        code: ErrorCode.VOUCHER_NOT_APPLICABLE,
        message: 'The stay is below the minimum amount for this code',
        details: [
          {
            field: 'code',
            message: `minimum ${voucher.promotion.minBookingAmount!.toString()}`,
          },
        ],
      });
    }

    const platform = voucher.promotion.hotelId === null;
    const amount = campaignDiscount(subtotal, voucher, platform);
    // A promotion that took the whole stay leaves the code nothing to take: it stays the customer's for another stay.
    if (!amount.greaterThan(0)) {
      throw new ConflictException({
        code: ErrorCode.VOUCHER_NOT_APPLICABLE,
        message: 'Nothing is left of the stay for this code to take off',
      });
    }
    return {
      kind: 'VOUCHER',
      promotionId: voucher.promotionId,
      voucherId: voucher.voucherId,
      name: voucher.promotion.name,
      code: voucher.code,
      amount,
      platform,
    };
  }

  /**
   * Takes the discounts for a booking being created, inside that booking's transaction: the voucher is marked used,
   * and the counter of each campaign (the promotion's, the voucher's) raised.
   *
   * All under conditional updates: two bookings racing for the last use of a campaign, or for one voucher, cannot
   * both win. Returns false when a race was lost; the caller then answers BOOKING_PRICE_CHANGED, so a customer is
   * never quietly charged more than the total it agreed to.
   */
  async consume(
    tx: Prisma.TransactionClient,
    discounts: StayDiscounts,
    today = todayInVietnam(),
  ): Promise<boolean> {
    for (const part of [discounts.promotion, discounts.voucher]) {
      if (part && !(await this.consumeOne(tx, part, today))) return false;
    }
    return true;
  }

  private async consumeOne(
    tx: Prisma.TransactionClient,
    discount: StayDiscountPart,
    today: string,
  ): Promise<boolean> {
    if (discount.voucherId) {
      const { count } = await tx.voucher.updateMany({
        where: { voucherId: discount.voucherId, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (!count) return false;
    }
    const campaign = await tx.promotion.findUniqueOrThrow({
      where: { promotionId: discount.promotionId },
    });
    if (!campaignUsable(campaign, today)) return false;

    const { count } = await tx.promotion.updateMany({
      where:
        campaign.maxUses === null
          ? { promotionId: discount.promotionId }
          : {
              promotionId: discount.promotionId,
              currentUses: { lt: campaign.maxUses },
            },
      data: { currentUses: { increment: 1 } },
    });
    return count > 0;
  }

  /**
   * Gives the discounts back when a booking never became a stay: the hold expired unpaid, or the booking was
   * cancelled. The voucher is the customer's again and each campaign (the promotion's, the voucher's) gets its use
   * back. Without this a customer would lose a personal code to a payment they never made.
   */
  async release(
    tx: Prisma.TransactionClient,
    bookingId: string,
  ): Promise<void> {
    const booking = await tx.booking.findUnique({
      where: { bookingId },
      select: {
        voucherId: true,
        promotionId: true,
        voucher: { select: { promotionId: true } },
      },
    });
    if (!booking?.promotionId && !booking?.voucherId) return;

    if (booking.voucherId) {
      await tx.voucher.updateMany({
        where: { voucherId: booking.voucherId },
        data: { usedAt: null },
      });
    }
    // `promotion_id` is the promotion when one applied by itself, else the voucher's campaign: each counted once.
    const campaigns = [
      ...new Set(
        [booking.promotionId, booking.voucher?.promotionId].filter(
          (id): id is string => !!id,
        ),
      ),
    ];
    // Never below zero, so a double release cannot make a campaign look unused.
    await tx.promotion.updateMany({
      where: { promotionId: { in: campaigns }, currentUses: { gt: 0 } },
      data: { currentUses: { decrement: 1 } },
    });
    // `booking.voucher_id` is unique, so a dead booking holding the code would block the customer from spending it
    // again. Clearing both also makes a second release a no-op. What the booking was charged stays on its invoice
    // (`subtotal`, `discount_amount`) and in the audit log, so nothing about the discount is lost.
    await tx.booking.update({
      where: { bookingId },
      data: { voucherId: null, promotionId: null },
    });
  }
}
