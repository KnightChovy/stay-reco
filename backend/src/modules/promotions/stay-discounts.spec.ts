import { Prisma } from '../../generated/prisma/client';
import {
  combinedDiscount,
  discountRecord,
  NO_DISCOUNTS,
  recordedParts,
  type StayDiscountPart,
  stayDiscounts,
} from './stay-discounts';

const d = (n: number) => new Prisma.Decimal(n);

const promotion: StayDiscountPart = {
  kind: 'PROMOTION',
  promotionId: '00000000-0000-4000-8000-000000000001',
  voucherId: null,
  name: 'Giảm 10%',
  code: null,
  amount: d(200_000),
  platform: false,
};
const voucher: StayDiscountPart = {
  kind: 'VOUCHER',
  promotionId: '00000000-0000-4000-8000-000000000002',
  voucherId: '00000000-0000-4000-8000-000000000003',
  name: 'Chào mừng',
  code: 'WELCOME-ABC',
  amount: d(90_000),
  platform: true,
};

describe('stayDiscounts', () => {
  it('adds both parts and keeps the platform part apart', () => {
    const both = stayDiscounts(promotion, voucher);
    expect(both.amount.toNumber()).toBe(290_000);
    expect(both.platformAmount.toNumber()).toBe(90_000);
  });

  it('is nothing at all without a promotion or a code', () => {
    expect(NO_DISCOUNTS.amount.toNumber()).toBe(0);
    expect(NO_DISCOUNTS.platformAmount.toNumber()).toBe(0);
  });
});

describe('combinedDiscount', () => {
  it('shows one part as it is', () => {
    expect(combinedDiscount(stayDiscounts(promotion, null))).toMatchObject({
      kind: 'PROMOTION',
      name: 'Giảm 10%',
      amount: 200_000,
    });
  });

  it('shows both as one line for older app builds: both names, the code, the sum', () => {
    expect(combinedDiscount(stayDiscounts(promotion, voucher))).toEqual({
      kind: 'VOUCHER',
      promotionId: voucher.promotionId,
      voucherId: voucher.voucherId,
      name: 'Giảm 10% + Chào mừng',
      code: 'WELCOME-ABC',
      amount: 290_000,
    });
  });

  it('is null without a discount', () => {
    expect(combinedDiscount(NO_DISCOUNTS)).toBeNull();
  });
});

describe('discountRecord and recordedParts', () => {
  it('keeps the shape older readers use at the top level: the total, the voucher campaign and code', () => {
    const record = discountRecord('b1', stayDiscounts(promotion, voucher));
    expect(record).toMatchObject({
      bookingId: 'b1',
      kind: 'VOUCHER',
      promotionId: voucher.promotionId,
      code: 'WELCOME-ABC',
      amount: 290_000,
      platformAmount: 90_000,
    });
  });

  it('reads back what it wrote', () => {
    const value = JSON.stringify(
      discountRecord('b1', stayDiscounts(promotion, voucher)),
    );
    expect(recordedParts(value)).toEqual({
      promotion: {
        promotionId: promotion.promotionId,
        voucherId: null,
        code: null,
        amount: 200_000,
        platform: false,
      },
      voucher: {
        promotionId: voucher.promotionId,
        voucherId: voucher.voucherId,
        code: 'WELCOME-ABC',
        amount: 90_000,
        platform: true,
      },
      platformAmount: 90_000,
    });
  });

  it('answers null for a row written before discounts stacked', () => {
    const old = JSON.stringify({
      bookingId: 'b1',
      kind: 'VOUCHER',
      promotionId: voucher.promotionId,
      code: 'WELCOME-ABC',
      amount: 100_000,
    });
    expect(recordedParts(old)).toBeNull();
  });
});
