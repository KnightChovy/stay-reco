import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  CustomerWallet,
  WalletTopUp,
  WalletTopUpInput,
  WalletTransaction,
  WalletTransactionListQuery,
} from '@stayreco/shared';
import { Paginated } from '../../common/http/api-response';
import { toNumber } from '../../common/http/decimal';
import { pageArgs } from '../../common/http/pagination';
import type { Env } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';
import { topUpContentFor } from './top-up-code';
import {
  toWalletTransaction,
  transactionInclude,
  transactionWhere,
} from './wallet.mapper';

/**
 * The customer's own wallet (money-rules §5.1). It is filled by refunds and top-ups and spent on a whole booking; it is
 * created on its first movement, so a customer whose wallet never moved simply reads a balance of 0.
 */
@Injectable()
export class CustomerWalletService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /**
   * Where to transfer to fill the wallet (decision 2026-12-09): the platform account and a VietQR image with the amount
   * and the customer's own content `NAP…`. Nothing is stored; the SePay webhook credits what arrives.
   */
  topUp(customerId: string, { amount }: WalletTopUpInput): WalletTopUp {
    const get = <K extends keyof Env>(key: K) =>
      this.config.get(key, { infer: true });
    const content = topUpContentFor(customerId);
    const qr = new URL('https://qr.sepay.vn/img');
    qr.search = new URLSearchParams({
      acc: get('SEPAY_ACCOUNT_NUMBER'),
      bank: get('SEPAY_BANK_CODE'),
      amount: amount.toString(),
      des: content,
    }).toString();
    return {
      method: 'SEPAY',
      bankName: get('SEPAY_BANK_NAME'),
      accountNumber: get('SEPAY_ACCOUNT_NUMBER'),
      accountName: get('SEPAY_ACCOUNT_NAME'),
      amount,
      transferContent: content,
      qrImageUrl: qr.toString(),
    };
  }

  async balance(customerId: string): Promise<CustomerWallet> {
    const wallet = await this.prisma.wallet.findUnique({
      where: { customerId },
    });
    return {
      balanceAvailable: wallet ? toNumber(wallet.balanceAvailable) : 0,
      balancePending: wallet ? toNumber(wallet.balancePending) : 0,
      currency: wallet?.currency ?? 'VND',
      updatedAt: wallet?.updatedAt.toISOString() ?? null,
    };
  }

  /** Newest first. A customer who has never had a movement reads an empty list. */
  async transactions(
    customerId: string,
    query: WalletTransactionListQuery,
  ): Promise<Paginated<WalletTransaction>> {
    const where = transactionWhere({ customerId }, query);
    const [rows, total] = await Promise.all([
      this.prisma.walletTransaction.findMany({
        where,
        include: transactionInclude,
        orderBy: [{ createdAt: 'desc' }, { walletTransactionId: 'asc' }],
        ...pageArgs(query),
      }),
      this.prisma.walletTransaction.count({ where }),
    ]);
    return Paginated.of(rows.map(toWalletTransaction), { ...query, total });
  }
}
