import { z } from 'zod';
import { BookingStatus, PartnerStatus, HotelStatus } from '../enums';
import { REGIONS } from '../regions';
import { COMMISSION_STATUSES } from '../schemas/platform';
import { STATS_GRANULARITIES } from '../schemas/stats';
import { isoDateTime, responseSchemas } from './registry';
import { BOOKING_SOURCES, metricResponseSchema, rateMetricResponseSchema, statsPeriodResponseSchema } from './stats';

/**
 * Content of `data` returned by the platform manager's figures (docs/api/manager.md, "Platform figures", decisions
 * M4–M7). Money is VND; `Metric`s compare with the same number of days just before the period.
 */

const generatedAt = () => isoDateTime().describe('When the figures were computed.');
const hotelRef = z.object({ id: z.uuid(), name: z.string(), city: z.string(), region: z.enum(REGIONS) });

/** The revenue chart, shared by `PlatformRevenue` and `PlatformOverview`. */
const platformSeries = () =>
  z
    .array(
      z.object({
        periodStart: z.iso.date(),
        days: z.number().int(),
        gmv: z.number(),
        commission: z.number(),
        bookings: z.number().int(),
      }),
    )
    .describe('Continuous buckets; the first and last may be partial.');

/** A top-5 list of hotels with how many match in all. */
const riskList = <T extends z.ZodType>(item: T) =>
  z.object({ count: z.number().int().describe('Every hotel matching, not only the items.'), items: z.array(item) });

const platformByRegion = () =>
  z
    .array(
      z.object({
        region: z.enum(REGIONS),
        hotels: z.number().int().describe('Active hotels of the region now.'),
        gmv: metricResponseSchema,
        commission: metricResponseSchema,
        bookings: metricResponseSchema,
      }),
    )
    .describe('Every region, in the order of `REGIONS`.');

export const platformRevenueResponseSchema = z
  .object({
    generatedAt: generatedAt(),
    period: statsPeriodResponseSchema,
    previous: statsPeriodResponseSchema,
    totals: z.object({
      gmv: metricResponseSchema.describe('What customers paid for the bookings paid in the period (M5).'),
      discounts: metricResponseSchema.describe('Promotion or voucher discounts of those bookings.'),
      pointsUsed: metricResponseSchema.describe('Value of the loyalty points spent on those bookings.'),
      refunds: metricResponseSchema.describe('Refunds approved in the period (credited to customer wallets).'),
      commission: metricResponseSchema.describe('Commission charged in the period (check-out or no-show).'),
      platformDebits: metricResponseSchema.describe('Costs paid from the platform wallet in the period.'),
      platformRevenue: metricResponseSchema.describe('Commission minus the platform debits.'),
      bookings: metricResponseSchema.describe('Bookings paid in the period.'),
    }),
    granularity: z.enum(STATS_GRANULARITIES),
    series: platformSeries(),
    byRegion: platformByRegion(),
  })
  .register(responseSchemas, { id: 'PlatformRevenue' });
export type PlatformRevenue = z.infer<typeof platformRevenueResponseSchema>;

export const hotelRevenueRowResponseSchema = z
  .object({
    hotel: hotelRef,
    partner: z.object({ id: z.uuid(), name: z.string() }),
    bookings: z.number().int(),
    gmv: z.number(),
    commission: z.number(),
    refunds: z.number(),
    cancellationRate: z
      .number()
      .nullable()
      .describe('Share of the bookings paid in the period cancelled since, 1 decimal; null without bookings.'),
  })
  .register(responseSchemas, { id: 'HotelRevenueRow', description: 'One hotel over the period.' });
export type HotelRevenueRow = z.infer<typeof hotelRevenueRowResponseSchema>;

export const hotelRevenueDetailResponseSchema = z
  .object({
    generatedAt: generatedAt(),
    period: statsPeriodResponseSchema,
    previous: statsPeriodResponseSchema,
    hotel: hotelRef.extend({ status: z.enum(HotelStatus) }),
    partner: z.object({
      id: z.uuid(),
      name: z.string(),
      status: z.enum(PartnerStatus),
      commissionRate: z.number().describe('Percent applied to bookings made from now on (BR-13).'),
    }),
    bookings: metricResponseSchema,
    gmv: metricResponseSchema,
    commission: metricResponseSchema,
    refunds: metricResponseSchema,
    cancellationRate: rateMetricResponseSchema,
    wallet: z
      .object({ available: z.number(), pending: z.number(), reserved: z.number() })
      .nullable()
      .describe('Balances now; null while the hotel has no wallet.'),
    payouts: z.object({
      paidCount: z.number().int(),
      paidAmount: z.number().describe('Withdrawals paid in the period.'),
      pendingCount: z.number().int(),
      pendingAmount: z.number().describe('Withdrawals waiting now.'),
    }),
  })
  .register(responseSchemas, { id: 'HotelRevenueDetail' });
export type HotelRevenueDetail = z.infer<typeof hotelRevenueDetailResponseSchema>;

export const commissionRowResponseSchema = z
  .object({
    booking: z.object({
      id: z.uuid(),
      code: z.string(),
      status: z.enum(BookingStatus).describe('`CANCELLED`: the commission is on the cancellation fee the hotel kept.'),
    }),
    hotel: z.object({ id: z.uuid(), name: z.string() }),
    checkOutDate: z.iso.date().describe('The planned check-out date of the booking.'),
    recognizedOn: z.iso
      .date()
      .describe(
        'The day the commission counts, in Vietnam: the day it was charged (an early check-out, a no-show, a cancellation keeping a fee), else the planned check-out date. The period of the list is on this day.',
      ),
    total: z.number().describe('What the customer paid (`invoice.totalAmount`).'),
    refunded: z.number().describe('What went back to the customer wallet so far.'),
    rate: z.number().describe('Percent fixed when the booking was made.'),
    amount: z
      .number()
      .describe(
        'Charged, or expected: total × rate rounded half up to whole dong; for a cancellation, (total − refunded) × rate.',
      ),
    status: z.enum(COMMISSION_STATUSES),
    chargedAt: isoDateTime().nullable(),
  })
  .register(responseSchemas, {
    id: 'CommissionRow',
    description:
      'Commission of one booking: a stay, a no-show, or a cancellation that left the hotel a fee. A later refund does not adjust it (M6).',
  });
export type CommissionRow = z.infer<typeof commissionRowResponseSchema>;

export const platformCashflowResponseSchema = z
  .object({
    generatedAt: generatedAt(),
    period: statsPeriodResponseSchema,
    received: z.object({
      sepay: z.number().describe('Bookings paid by SePay transfer in the period.'),
      transfers: z.number().int(),
      wallet: z.number().describe('Bookings paid from customer wallets: money already in the bank.'),
      topUps: z.number().describe('Transfers credited to customer wallets in the period: below a booking total (W4) or free top-ups with `NAP…`.'),
      topUpCount: z.number().int(),
    }),
    split: z
      .object({
        refunded: z.number().describe('Refunded to customer wallets.'),
        commission: z.number().describe('Commission charged so far.'),
        hotelSettled: z.number().describe('Settled to the hotels (part of it may be withdrawn since).'),
        hotelPending: z.number().describe('Still held for the hotels.'),
        difference: z.number().describe('`received.sepay` minus the four parts; not 0 → to investigate.'),
      })
      .describe('Where the SePay money of the bookings paid in the period is now, from the wallet ledger.'),
    unmatched: z
      .object({ count: z.number().int(), amount: z.number() })
      .describe('SePay transfers in the period that confirmed nothing or came late, to refund by hand.'),
    payoutsPaid: z.object({ count: z.number().int(), amount: z.number() }),
    reconciliation: z
      .object({
        bankExpected: z
          .number()
          .describe('SePay received for bookings and wallet top-ups, all time, minus the withdrawals paid.'),
        walletTotal: z.number().describe('Every wallet: available + pending + reserved, now.'),
        difference: z.number(),
      })
      .describe('Money-rules §5.3, all time, now.'),
  })
  .register(responseSchemas, { id: 'PlatformCashflow' });
export type PlatformCashflow = z.infer<typeof platformCashflowResponseSchema>;

// ── Manager dashboard and hotels ────────────────────────────

const countMetric = metricResponseSchema;

export const platformOverviewResponseSchema = z
  .object({
    generatedAt: generatedAt(),
    period: statsPeriodResponseSchema,
    previous: statsPeriodResponseSchema,
    partners: z.object({
      active: z.number().int().describe('Approved partners now.'),
      new: countMetric.describe('Partners registered in the period, approved or not.'),
      approved: countMetric.describe(
        'Partners approved in the period: their first hotel verification was approved (when the partner becomes APPROVED).',
      ),
    }),
    hotels: z.object({
      active: z.number().int(),
      new: countMetric.describe('Hotels whose first verification was approved in the period.'),
    }),
    customers: z.object({ total: z.number().int(), new: countMetric }),
    bookings: metricResponseSchema,
    gmv: metricResponseSchema,
    commission: metricResponseSchema,
    revenue: z
      .object({
        platformRevenue: metricResponseSchema.describe(
          "Commission minus the platform wallet's debits in the period, as `PlatformRevenue`.",
        ),
        refunds: metricResponseSchema.describe('Refunds approved in the period (by refund date, as `PlatformRevenue`).'),
        platformDiscounts: metricResponseSchema.describe(
          "StayReco campaigns' discounts on the bookings paid in the period. Already paid out of the commission: never subtract it again.",
        ),
        expectedCommission: metricResponseSchema.describe(
          'Commission of the bookings paid in the period: charged, or expected while not checked out yet, 0 when cancelled.',
        ),
        takeRate: rateMetricResponseSchema.describe('expectedCommission / gmv × 100: comparable between periods.'),
        cancellationRate: rateMetricResponseSchema.describe('Of the bookings paid in the period, the share cancelled since.'),
        avgBookingValue: metricResponseSchema.describe('gmv / bookings, whole dong.'),
      })
      .describe('About the bookings paid in the period (the GMV cohort) unless a field says otherwise.'),
    granularity: z.enum(STATS_GRANULARITIES).describe('`day` up to 31 days, `week` up to 92, otherwise `month`.'),
    series: platformSeries(),
    byRegion: platformByRegion(),
    bySource: z
      .array(
        z.object({
          source: z.enum(BOOKING_SOURCES),
          bookings: z.number().int(),
          gmv: z.number(),
          sharePercent: z.number().nullable().describe('Of the bookings, 1 decimal; null without bookings.'),
        }),
      )
      .describe('The bookings paid in the period by source, in the order of `BOOKING_SOURCES`.'),
    assistant: z
      .object({
        bookings: metricResponseSchema.describe('Bookings paid in the period that the AI assistant proposed and the guest confirmed.'),
        handoffs: metricResponseSchema.describe('Conversations the assistant or the guest handed to hotel staff in the period.'),
      })
      .describe('What the AI assistant brought.'),
    onTheBooks: z
      .object({
        bookings: z.number().int(),
        gmv: z.number(),
        expectedCommission: z.number().describe('By the check-out formula (money-rules §5.4).'),
      })
      .describe('Paid bookings not checked out yet (CONFIRMED, CHECKED_IN), now, whatever the period.'),
    liabilities: z
      .object({
        hotelWallets: z.number().describe('Available + pending + reserved of every hotel wallet.'),
        customerWallets: z.number().describe('Available of every customer wallet.'),
        platformWallet: z.number(),
      })
      .describe('Money held in the wallets now.'),
    queue: z
      .object({
        verifications: z.object({ pending: z.number().int(), oldestSubmittedAt: isoDateTime().nullable() }),
        payouts: z.object({
          pending: z.number().int(),
          amount: z.number(),
          overdue: z.number().int().describe('Still pending 2 working days after the request.'),
          oldestRequestedAt: isoDateTime().nullable(),
        }),
        contentReports: z.object({ open: z.number().int(), oldestCreatedAt: isoDateTime().nullable() }),
        disputes: z.object({
          open: z.number().int(),
          overdue: z.number().int().describe('Still open 5 working days after the report.'),
          awaitingEvidence: z.number().int().describe('Open, waiting for one side to send more evidence.'),
          oldestCreatedAt: isoDateTime().nullable(),
        }),
        complianceCases: z.object({ open: z.number().int(), critical: z.number().int() }),
        suspensionRequests: z.object({ pending: z.number().int() }),
        refundsPending: z
          .object({ count: z.number().int(), oldestRequestedAt: isoDateTime().nullable() })
          .describe('Cancellations waiting for a hotel to decide the refund, on the whole platform.'),
        unmatched: z
          .object({ count: z.number().int(), amount: z.number() })
          .describe('SePay transfers of the period that confirmed nothing or came late, as `PlatformCashflow`.'),
        reconciliation: z
          .object({ difference: z.number() })
          .describe('`PlatformCashflow.reconciliation.difference`, all time, now: not 0 → to investigate first.'),
      })
      .describe('What waits for the platform now, each block linking to its list.'),
    risks: z
      .object({
        cancellationSpike: riskList(
          z.object({
            hotel: hotelRef,
            rate: z.number(),
            previousRate: z.number().nullable(),
            bookings: z.number().int(),
          }),
        ).describe('Cancellation rate ≥ 20 % and ≥ 10 points above the previous period, with ≥ 5 bookings; highest first.'),
        disputes: riskList(z.object({ hotel: hotelRef, disputes: z.number().int() })).describe(
          '2 or more disputes opened in the period; most first.',
        ),
        lowRating: riskList(
          z.object({ hotel: hotelRef, average: z.number(), reviews: z.number().int() }),
        ).describe('Average of the visible reviews below 3.5 with 3 or more of them; lowest first.'),
        dormant: riskList(z.object({ hotel: hotelRef, previousBookings: z.number().int() })).describe(
          'ACTIVE hotels with no booking paid in the period; the most bookings in the previous period first.',
        ),
      })
      .describe('Hotels to look at, each list the top 5 with the number of hotels matching.'),
  })
  .register(responseSchemas, { id: 'PlatformOverview' });
export type PlatformOverview = z.infer<typeof platformOverviewResponseSchema>;

export const platformHotelRowResponseSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    city: z.string(),
    region: z.enum(REGIONS),
    status: z.enum(HotelStatus),
    partner: z.object({ id: z.uuid(), name: z.string(), status: z.enum(PartnerStatus) }),
    rooms: z.number().int(),
    verifiedAt: isoDateTime().nullable().describe('When its latest verification request was approved.'),
    bookings: z.number().int().describe('Bookings paid in the period.'),
    cancellationRate: z.number().nullable(),
    gmv: z.number(),
    rating: z.object({ average: z.number().nullable(), count: z.number().int() }),
    openCases: z.number().int().describe('Open or investigating compliance cases about this hotel.'),
  })
  .register(responseSchemas, { id: 'PlatformHotelRow' });
export type PlatformHotelRow = z.infer<typeof platformHotelRowResponseSchema>;
