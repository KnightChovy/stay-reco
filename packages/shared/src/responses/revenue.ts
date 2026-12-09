import { z } from 'zod';
import { BookingStatus } from '../enums';
import { REVENUE_LINE_TYPES, RECOGNITION_TYPES, SETTLEMENT_STATUSES } from '../schemas/revenue';
import { STATS_GRANULARITIES } from '../schemas/stats';
import { isoDateTime, responseSchemas } from './registry';
import { metricResponseSchema, rateMetricResponseSchema, statsPeriodResponseSchema } from './stats';

/**
 * Content of `data` returned by the revenue statement (docs/api/partner-dashboard.md §4.9). Amounts are whole dong,
 * VAT included. Every figure is computed by the backend; the client never recomputes one.
 */

const calendarDate = () => z.iso.date();
const money = () => z.number();

const frontDeskTotalsSchema = z
  .object({
    lateCheckoutFees: z
      .object({ count: z.number().int(), amount: money() })
      .describe('Bookings charged a late check-out fee and what was collected (after a reduction by staff).'),
    addOns: z
      .object({ count: z.number().int(), amount: money() })
      .describe('Bookings with add-ons paid at the desk, and their amount.'),
  })
  .describe('Collected at the front desk, outside StayReco: for reference only, never in `netRevenue`.');

export const revenueStatementResponseSchema = z
  .object({
    roomRevenue: metricResponseSchema.describe('Nightly prices × rooms of the recognised bookings.'),
    addOnRevenue: metricResponseSchema.describe('Add-ons paid with the booking (PREPAID).'),
    grossRevenue: metricResponseSchema.describe('roomRevenue + addOnRevenue.'),
    hotelDiscount: metricResponseSchema.describe("The hotel's own promotions and vouchers."),
    platformDiscount: metricResponseSchema.describe(
      'StayReco campaigns: StayReco pays for them out of its commission, so they do not lower netRevenue.',
    ),
    pointsRedeemed: metricResponseSchema.describe('Value of the loyalty points used (paid by the hotel for now, M4).'),
    amountPaid: metricResponseSchema.describe('grossRevenue − hotelDiscount − platformDiscount − pointsRedeemed.'),
    refunded: metricResponseSchema.describe('Given back before or at recognition (cancellation, dispute decided before).'),
    commission: metricResponseSchema.describe('Charged at check-out or no-show; 0 on a cancellation fee.'),
    adjustments: metricResponseSchema.describe(
      'Corrections decided in the period on bookings recognised earlier (a dispute refund): negative.',
    ),
    netRevenue: metricResponseSchema.describe('amountPaid − refunded − commission + adjustments.'),
    effectiveCommissionRate: rateMetricResponseSchema.describe(
      'commission / (amountPaid − refunded) × 100: the rate on what the hotel kept, the recognised lines only.',
    ),
  })
  .register(responseSchemas, { id: 'RevenueStatement' });
export type RevenueStatement = z.infer<typeof revenueStatementResponseSchema>;

export const revenueByTypeResponseSchema = z
  .object({
    type: z.enum(RECOGNITION_TYPES),
    bookings: z.number().int(),
    amountPaid: money(),
    refunded: money(),
    commission: money(),
    netRevenue: money(),
  })
  .register(responseSchemas, { id: 'RevenueByType' });
export type RevenueByType = z.infer<typeof revenueByTypeResponseSchema>;

export const revenueSeriesPointResponseSchema = z
  .object({
    periodStart: calendarDate(),
    days: z.number().int(),
    bookings: z.number().int().describe('Bookings recognised in the bucket.'),
    grossRevenue: money(),
    refunded: money(),
    commission: money(),
    adjustments: money(),
    netRevenue: money(),
  })
  .register(responseSchemas, { id: 'RevenueSeriesPoint' });
export type RevenueSeriesPoint = z.infer<typeof revenueSeriesPointResponseSchema>;

const countAmount = () => z.object({ bookings: z.number().int(), amount: money() });

export const hotelRevenueResponseSchema = z
  .object({
    generatedAt: isoDateTime().describe('When the figures were computed.'),
    period: statsPeriodResponseSchema,
    previous: statsPeriodResponseSchema,
    pricesIncludeVat: z.literal(true),
    statement: revenueStatementResponseSchema,
    byRecognitionType: z
      .array(revenueByTypeResponseSchema)
      .describe('STAY, NO_SHOW, CANCELLATION_FEE, HOTEL_CANCELLED in that order; they add up to the statement without adjustments.'),
    upcoming: z
      .object({
        bookings: z.number().int(),
        amountPaid: money(),
        refunded: money().describe('Already given back (a dispute decided during the stay).'),
        expectedCommission: money().describe('What check-out will charge, by the same formula.'),
        expectedNetRevenue: money(),
        refundPending: countAmount().describe('Cancellations waiting for the hotel: may still be refunded.'),
      })
      .describe('Paid bookings not recognised yet (CONFIRMED, CHECKED_IN), whatever the period.'),
    settlement: z
      .object({
        settled: countAmount(),
        holding: countAmount().extend({
          nextSettlementAt: isoDateTime().nullable().describe('Earliest; the settlement job runs every hour.'),
        }),
        disputeHold: countAmount(),
        nothingToSettle: countAmount().describe(
          'The booking holds nothing in the hotel wallet any more (a dispute gave it back): never settled.',
        ),
      })
      .describe("Bookings recognised in the period by where their money is now; amounts are each line's netRevenue."),
    reconciliation: z
      .object({
        statementNet: money(),
        ledgerNet: money().describe('The same bookings and adjustments summed from the hotel wallet ledger.'),
        difference: money().describe('Not 0 → a bug to investigate.'),
      })
      .describe('The statement checked against the hotel wallet ledger.'),
    frontDesk: frontDeskTotalsSchema,
    granularity: z.enum(STATS_GRANULARITIES),
    series: z.array(revenueSeriesPointResponseSchema).describe('Every bucket of the period, empty ones as 0.'),
  })
  .register(responseSchemas, { id: 'HotelRevenue' });
export type HotelRevenue = z.infer<typeof hotelRevenueResponseSchema>;

export const revenueLineResponseSchema = z
  .object({
    booking: z.object({ id: z.uuid(), code: z.string(), status: z.enum(BookingStatus) }),
    guestName: z.string(),
    roomTypes: z.array(z.string()),
    checkInDate: calendarDate(),
    checkOutDate: calendarDate(),
    recognitionType: z
      .enum(REVENUE_LINE_TYPES)
      .nullable()
      .describe('Null on an UPCOMING line (not recognised yet).'),
    recognizedOn: calendarDate().nullable().describe('Asia/Ho_Chi_Minh date; null on an UPCOMING line.'),
    commissionRate: z.number().describe('Percent fixed when the booking was made.'),
    roomRevenue: money(),
    addOnRevenue: money(),
    grossRevenue: money(),
    hotelDiscount: money(),
    platformDiscount: money(),
    pointsRedeemed: money(),
    amountPaid: money(),
    refunded: money(),
    commission: money().describe('Expected on an UPCOMING line.'),
    netRevenue: money().describe('Expected on an UPCOMING line; negative on an ADJUSTMENT line.'),
    settlement: z
      .object({
        status: z.enum(SETTLEMENT_STATUSES),
        settledAt: isoDateTime().nullable(),
        expectedSettledAt: isoDateTime().nullable().describe('HOLDING only: the earliest the job moves it.'),
        disputeId: z.uuid().nullable().describe('DISPUTE_HOLD only.'),
      })
      .nullable()
      .describe(
        'Null on UPCOMING and ADJUSTMENT lines, and when the booking holds nothing in the hotel wallet to settle.',
      ),
    adjusts: z
      .object({
        recognitionType: z.enum(RECOGNITION_TYPES),
        recognizedOn: calendarDate(),
        disputeId: z.uuid(),
      })
      .nullable()
      .describe('ADJUSTMENT only: the recognition it corrects and the dispute that decided it.'),
    frontDesk: z
      .object({ lateCheckoutFee: money(), addOns: money() })
      .describe('Collected at the desk, for reference; not in netRevenue.'),
  })
  .register(responseSchemas, { id: 'RevenueLine' });
export type RevenueLine = z.infer<typeof revenueLineResponseSchema>;

export const revenueTotalsResponseSchema = z
  .object({
    lines: z.number().int(),
    roomRevenue: money(),
    addOnRevenue: money(),
    grossRevenue: money(),
    hotelDiscount: money(),
    platformDiscount: money(),
    pointsRedeemed: money(),
    amountPaid: money(),
    refunded: money(),
    commission: money(),
    netRevenue: money(),
    frontDesk: z.object({ lateCheckoutFee: money(), addOns: money() }),
  })
  .register(responseSchemas, {
    id: 'RevenueTotals',
    description: 'The money fields summed over every line matching the filters, not only the page.',
  });
export type RevenueTotals = z.infer<typeof revenueTotalsResponseSchema>;
