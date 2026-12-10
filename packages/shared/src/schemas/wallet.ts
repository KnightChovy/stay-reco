import { z } from 'zod';
import { WalletTxnType } from '../enums';
import { dateSchema, isCalendarDate, listQuerySchema, repeatedQuery } from './common';

/**
 * `GET /hotels/:hotelId/wallet/transactions`: `type` may be repeated; `from` / `to` are Vietnam dates, each optional,
 * both inclusive.
 */
export const walletTransactionListQuerySchema = listQuerySchema
  .omit({ sort: true, search: true })
  .extend({
    type: repeatedQuery(z.enum(WalletTxnType)).optional(),
    from: dateSchema.optional(),
    to: dateSchema.optional(),
  })
  .superRefine((v, ctx) => {
    if (isCalendarDate(v.from) && isCalendarDate(v.to) && v.to < v.from) {
      ctx.addIssue({ code: 'custom', path: ['to'], message: 'to must not be before from' });
    }
  });
export type WalletTransactionListQuery = z.infer<typeof walletTransactionListQuerySchema>;

/**
 * A free top-up of the customer wallet (decision 2026-12-09): the amount the QR asks for. The wallet is credited what
 * actually arrives; the money can be spent on bookings but is never paid back out to a bank account.
 */
export const WALLET_TOP_UP_LIMITS = { min: 10_000, max: 50_000_000 } as const;

/** `POST /me/wallet/top-up`. */
export const walletTopUpSchema = z.strictObject({
  amount: z.number().int().min(WALLET_TOP_UP_LIMITS.min).max(WALLET_TOP_UP_LIMITS.max),
});
export type WalletTopUpInput = z.infer<typeof walletTopUpSchema>;
