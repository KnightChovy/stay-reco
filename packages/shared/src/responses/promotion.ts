import { z } from 'zod';
import { DiscountType } from '../enums';
import { pointsQuoteResponseSchema } from './loyalty';
import { isoDateTime, responseSchemas } from './registry';

/** Promotions and vouchers (BR-06): what takes money off a stay before it is paid. */

export const promotionResponseSchema = z
  .object({
    id: z.uuid(),
    hotelId: z.uuid().nullable().describe('null for a campaign the platform runs across every hotel.'),
    name: z.string(),
    description: z.string().nullable(),
    discountType: z.enum(DiscountType),
    discountValue: z.number(),
    minBookingAmount: z.number().nullable(),
    maxUses: z.number().int().nullable(),
    currentUses: z.number().int(),
    validFrom: z.string().nullable().describe('"YYYY-MM-DD"; null means no start date.'),
    validTo: z.string().nullable(),
    isActive: z.boolean().describe('Switched on by the hotel; it still has to be inside its dates and have uses left.'),
    requiresCode: z
      .boolean()
      .describe('Applies only through a personal code, never to a stay by itself. Issuing a voucher sets it.'),
    usable: z.boolean().describe('Computed: active, inside its dates and not out of uses, so a booking today could use it.'),
    createdAt: isoDateTime(),
  })
  .register(responseSchemas, { id: 'Promotion' });
export type Promotion = z.infer<typeof promotionResponseSchema>;

/** A campaign anyone can see (`GET /promotions`): what a stay gets by itself, without the hotel's own counters. */
export const publicPromotionResponseSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    description: z.string().nullable(),
    discountType: z.enum(DiscountType),
    discountValue: z.number(),
    maxDiscountPercent: z
      .number()
      .nullable()
      .describe('Set on a platform campaign: it never takes more than this percent of the rooms (the lowest commission rate).'),
    minBookingAmount: z.number().nullable(),
    validFrom: z.string().nullable().describe('"YYYY-MM-DD"; null means no start date.'),
    validTo: z.string().nullable().describe('"YYYY-MM-DD"; null means no end date.'),
    usesLeft: z.number().int().nullable().describe('null when unlimited.'),
    hotel: z
      .object({
        id: z.uuid(),
        name: z.string(),
        city: z.string(),
        starRating: z.number().int().nullable(),
        coverImageUrl: z.string().nullable(),
        rating: z.number().nullable(),
      })
      .nullable()
      .describe('null for a campaign the platform runs across every hotel.'),
  })
  .register(responseSchemas, { id: 'PublicPromotion' });
export type PublicPromotion = z.infer<typeof publicPromotionResponseSchema>;

export const voucherResponseSchema = z
  .object({
    id: z.uuid(),
    code: z.string(),
    promotionId: z.uuid(),
    promotionName: z.string(),
    hotelId: z.uuid().nullable(),
    discountType: z.enum(DiscountType),
    discountValue: z.number(),
    maxDiscount: z.number().nullable().describe('Caps a percentage discount, in dong; null when uncapped.'),
    minBookingAmount: z.number().nullable(),
    usedAt: isoDateTime().nullable(),
    expiresAt: isoDateTime().nullable(),
    usable: z.boolean().describe('Computed: not used, not expired, and its campaign is still usable.'),
    createdAt: isoDateTime(),
  })
  .register(responseSchemas, { id: 'Voucher' });
export type Voucher = z.infer<typeof voucherResponseSchema>;

/** A discount that was applied (the promotion or the voucher), and where it came from. */
export const appliedDiscountResponseSchema = z
  .object({
    kind: z.enum(['PROMOTION', 'VOUCHER']),
    promotionId: z.uuid(),
    voucherId: z.uuid().nullable().describe('Set when the discount came from a code the customer typed.'),
    name: z.string(),
    code: z.string().nullable(),
    amount: z.number().describe('What it takes off the stay total, in whole dong.'),
  })
  .register(responseSchemas, { id: 'AppliedDiscount' });
export type AppliedDiscount = z.infer<typeof appliedDiscountResponseSchema>;

/**
 * `POST /bookings/quote-discount`: the stay total, the discounts that would apply and what the customer would pay.
 * `expectedTotal` is what `POST /bookings` must be sent.
 */
export const discountQuoteResponseSchema = z
  .object({
    subtotal: z.number().describe('Sum of the nightly prices for every room, before any discount.'),
    promotion: appliedDiscountResponseSchema
      .nullable()
      .describe("The hotel's promotion that applies by itself, taken off the rooms; null when none does."),
    voucher: appliedDiscountResponseSchema
      .nullable()
      .describe('The code that was sent, taken off what the promotion left; null without a code.'),
    discount: appliedDiscountResponseSchema
      .nullable()
      .describe(
        'Deprecated, for app builds made before promotions and vouchers stacked: the promotion or the voucher, or both as one line (both names, the voucher code, the sum). Use `promotion` and `voucher`.',
      ),
    points: pointsQuoteResponseSchema
      .nullable()
      .describe('The loyalty points part, on what the discounts left; null when no programme is running.'),
    addOnsTotal: z.number().describe('The add-ons sent, at their current prices; never discounted.'),
    expectedTotal: z
      .number()
      .describe(
        'subtotal - promotion - voucher - points (never below 0) + addOnsTotal; send this to POST /bookings.',
      ),
  })
  .register(responseSchemas, { id: 'DiscountQuote' });
export type DiscountQuote = z.infer<typeof discountQuoteResponseSchema>;
