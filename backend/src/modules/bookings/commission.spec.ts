import { Prisma } from '../../generated/prisma/client';
import {
  cancellationCommission,
  commissionAfterPlatformDiscount,
  commissionOf,
  platformDiscountOf,
} from './commission';

const d = (v: number | string) => new Prisma.Decimal(v);

describe('commissionOf', () => {
  it('takes the rate fixed on the booking', () => {
    expect(commissionOf(d(2_000_000), d(8)).toNumber()).toBe(160_000);
    expect(commissionOf(d(2_000_000), d('12.50')).toNumber()).toBe(250_000);
  });

  it('rounds half up to whole dong', () => {
    // 1,234,567 × 8% = 98,765.36; × 10.5% = 129,629.535.
    expect(commissionOf(d(1_234_567), d(8)).toNumber()).toBe(98_765);
    expect(commissionOf(d(1_234_567), d('10.50')).toNumber()).toBe(129_630);
    // 6,256.25 × 8% = 500.5.
    expect(commissionOf(d('6256.25'), d(8)).toNumber()).toBe(501);
  });
});

describe('commissionAfterPlatformDiscount', () => {
  it('leaves the hotel what it would have netted without the platform discount', () => {
    // 2,000,000 of rooms, 5 % welcome code: the guest pays 1,900,000.
    const commission = commissionAfterPlatformDiscount(
      d(1_900_000),
      d(10),
      d(100_000),
    );
    expect(commission.toNumber()).toBe(100_000);
    // The hotel keeps 1,900,000 − 100,000 = 1,800,000, the same as 2,000,000 − 10 %.
    expect(1_900_000 - commission.toNumber()).toBe(
      2_000_000 - commissionOf(d(2_000_000), d(10)).toNumber(),
    );
  });

  it('is plain commissionOf without a platform discount', () => {
    expect(
      commissionAfterPlatformDiscount(d(1_234_567), d(8), d(0)).toNumber(),
    ).toBe(98_765);
  });

  it('never goes below 0, even with a discount written by hand above the cap', () => {
    expect(
      commissionAfterPlatformDiscount(
        d(1_000_000),
        d(8),
        d(500_000),
      ).toNumber(),
    ).toBe(0);
  });
});

describe('platformDiscountOf', () => {
  it('works the discount out again from the fixed room subtotal and the code', () => {
    const terms = {
      discountType: 'PERCENTAGE' as const,
      discountValue: d(5),
      maxDiscount: d(200_000),
    };
    expect(
      platformDiscountOf({ roomSubtotal: d(2_000_000), terms }).toNumber(),
    ).toBe(100_000);
    // 5 % of 6,000,000 is 300,000; the code caps it at 200,000.
    expect(
      platformDiscountOf({ roomSubtotal: d(6_000_000), terms }).toNumber(),
    ).toBe(200_000);
  });

  it('is 0 for a booking without a platform discount', () => {
    expect(
      platformDiscountOf({
        roomSubtotal: d(2_000_000),
        terms: null,
      }).toNumber(),
    ).toBe(0);
  });
});

describe('cancellationCommission', () => {
  const kept = (k: number, roomPart: number, platformDiscount = 0) => ({
    kept: d(k),
    roomPart: d(roomPart),
    platformDiscount: d(platformDiscount),
  });

  it('takes the rate on what the hotel kept', () => {
    // 5,000,000 paid, 30 % fee: the hotel keeps 1,500,000.
    expect(
      cancellationCommission(kept(1_500_000, 5_000_000), d(8)).toNumber(),
    ).toBe(120_000);
    // Nothing refunded: the whole payment.
    expect(
      cancellationCommission(kept(5_000_000, 5_000_000), d(10)).toNumber(),
    ).toBe(500_000);
  });

  it('is 0 when everything was refunded', () => {
    expect(cancellationCommission(kept(0, 5_000_000), d(8)).toNumber()).toBe(0);
  });

  it('rounds half up, the fee keeping its decimals', () => {
    // 1,234,567.50 × 8 % = 98,765.40; 6,256.25 × 8 % = 500.5.
    expect(
      cancellationCommission(kept(1_234_567.5, 4_000_000), d(8)).toNumber(),
    ).toBe(98_765);
    expect(
      cancellationCommission(kept(6_256.25, 20_000), d(8)).toNumber(),
    ).toBe(501);
  });

  it('pays the platform discount in the share of the fee, so the hotel nets what it would have without the code', () => {
    // Rooms 2,000,000, 5 % platform code: the guest paid 1,900,000. A 100 % fee keeps all of it.
    const all = cancellationCommission(
      kept(1_900_000, 1_900_000, 100_000),
      d(8),
    );
    expect(all.toNumber()).toBe(60_000);
    expect(1_900_000 - all.toNumber()).toBe(2_000_000 * 0.92);
    // A 30 % fee keeps 570,000 and pays 30 % of the discount: 600,000 × 8 % − 30,000.
    const part = cancellationCommission(
      kept(570_000, 1_900_000, 100_000),
      d(8),
    );
    expect(part.toNumber()).toBe(18_000);
    expect(570_000 - part.toNumber()).toBe(600_000 * 0.92);
  });

  it('never shares more than the whole discount, and never goes below 0', () => {
    // A prepaid add-on is refunded in full, so kept never passes the room part; written by hand, the share stops at 1.
    expect(
      cancellationCommission(
        kept(2_000_000, 1_900_000, 100_000),
        d(8),
      ).toNumber(),
    ).toBe(68_000);
    expect(
      cancellationCommission(
        kept(100_000, 1_000_000, 900_000),
        d(8),
      ).toNumber(),
    ).toBe(0);
  });

  it('shares no discount when there is no room part', () => {
    expect(
      cancellationCommission(kept(50_000, 0, 100_000), d(8)).toNumber(),
    ).toBe(4_000);
  });
});
