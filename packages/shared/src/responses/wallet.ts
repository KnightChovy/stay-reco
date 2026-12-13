import { z } from 'zod';
import { WalletTxnType } from '../enums';
import { isoDateTime, responseSchemas } from './registry';

/** Content of `data` returned by the hotel wallet endpoints (docs/api/partner.md, "Wallet"). */

export const walletTransactionResponseSchema = z
  .object({
    id: z.uuid(),
    type: z.enum(WalletTxnType),
    amount: z.number().describe('Signed VND: positive credits the wallet, negative debits it.'),
    balanceAfter: z.number().describe('Available plus pending balance of the wallet right after this movement.'),
    description: z.string().nullable(),
    booking: z
      .object({ id: z.uuid(), code: z.string() })
      .nullable()
      .describe('The booking the movement belongs to; null for movements of no booking.'),
    createdAt: isoDateTime(),
  })
  .register(responseSchemas, {
    id: 'WalletTransaction',
    description: 'One movement of the hotel wallet, newest first.',
  });
export type WalletTransaction = z.infer<typeof walletTransactionResponseSchema>;

export const hotelBeneficiaryResponseSchema = z
  .object({
    account: z
      .object({
        bankName: z.string(),
        accountNumber: z.string().describe('Masked: `****1234`.'),
        accountHolder: z.string(),
      })
      .nullable()
      .describe('From the latest approved verification request; null until one is approved.'),
    verifiedAt: isoDateTime().nullable().describe('When that request was approved.'),
    updatePending: z
      .boolean()
      .describe('A newer verification request waits for review; until it is approved, payouts go to `account`.'),
  })
  .register(responseSchemas, {
    id: 'HotelBeneficiary',
    description: 'The bank account the hotel is paid out to.',
  });
export type HotelBeneficiary = z.infer<typeof hotelBeneficiaryResponseSchema>;

/**
 * `GET /me/wallet`: what the customer holds. Refunds and top-ups fill it, only a whole booking may be paid from it,
 * and it is never paid back out to a bank account.
 */
export const customerWalletResponseSchema = z
  .object({
    balanceAvailable: z.number().describe('What can be spent on a booking right now.'),
    balancePending: z.number().describe('Money recorded but not yet usable; always 0 for a customer today.'),
    currency: z.string(),
    updatedAt: isoDateTime().nullable().describe('Last movement; null for a wallet that has never moved.'),
  })
  .register(responseSchemas, {
    id: 'CustomerWallet',
    description: "The signed-in customer's wallet balance.",
  });
export type CustomerWallet = z.infer<typeof customerWalletResponseSchema>;

/** `POST /me/wallet/top-up`: where to transfer to fill the wallet (decision 2026-12-09). Nothing is stored. */
export const walletTopUpResponseSchema = z
  .object({
    method: z.literal('SEPAY'),
    bankName: z.string(),
    accountNumber: z.string(),
    accountName: z.string(),
    amount: z.number().describe('The amount asked for, filled in the QR. The wallet is credited what actually arrives.'),
    transferContent: z
      .string()
      .describe(
        'Must be copied exactly: `NAP` and 12 characters of the account. The same for every top-up of this customer.',
      ),
    qrImageUrl: z.url().describe('VietQR image with the amount and the content filled in.'),
  })
  .register(responseSchemas, {
    id: 'WalletTopUp',
    description:
      'Transfer details for a wallet top-up. The money can pay bookings but cannot be withdrawn: say so before the customer transfers.',
  });
export type WalletTopUp = z.infer<typeof walletTopUpResponseSchema>;
