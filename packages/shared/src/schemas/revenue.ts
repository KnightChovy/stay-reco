import { z } from 'zod';
import { dateSchema, listQuerySchema, repeatedQuery } from './common';
import { statsRangeQuerySchema, statsSeriesQuerySchema } from './stats';

/**
 * The partner's revenue statement (docs/api/partner-dashboard.md §4.9): each booking is recognised once, in full, on
 * the day its outcome is known, and a later correction is a line of the period it was decided in.
 */

/**
 * How a booking was recognised: a stay (checked out), a no-show, the fee kept on a cancellation, or a cancellation by
 * the hotel that had no room for the guest (all refunded, commission still charged).
 */
export const RECOGNITION_TYPES = ['STAY', 'NO_SHOW', 'CANCELLATION_FEE', 'HOTEL_CANCELLED'] as const;
export type RecognitionType = (typeof RECOGNITION_TYPES)[number];

/** Statement lines: a recognised booking, or a correction of one decided later (a dispute refund). */
export const REVENUE_LINE_TYPES = [...RECOGNITION_TYPES, 'ADJUSTMENT'] as const;
export type RevenueLineType = (typeof REVENUE_LINE_TYPES)[number];

/** Where a recognised booking's money is: held in pending, moved to available, or held by an open dispute. */
export const SETTLEMENT_STATUSES = ['HOLDING', 'SETTLED', 'DISPUTE_HOLD'] as const;
export type SettlementStatus = (typeof SETTLEMENT_STATUSES)[number];

/** `RECOGNIZED`: lines of the period. `UPCOMING`: paid bookings not recognised yet, whatever the period. */
export const REVENUE_SCOPES = ['RECOGNIZED', 'UPCOMING'] as const;
export type RevenueScope = (typeof REVENUE_SCOPES)[number];

export const REVENUE_LINE_SORTS = ['recognizedOn-desc', 'netRevenue-desc', 'amountPaid-desc'] as const;
export type RevenueLineSort = (typeof REVENUE_LINE_SORTS)[number];

/** `GET /hotels/:hotelId/revenue`: the same period and granularity rules as `stats/series`. */
export const hotelRevenueQuerySchema = statsSeriesQuerySchema;
export type HotelRevenueQuery = z.infer<typeof hotelRevenueQuerySchema>;

/**
 * `GET /hotels/:hotelId/revenue/bookings`: the statement lines, filtered, sorted and paged. `search` matches the
 * guest name, the booking code or a phone number (contact or account phone, digits only, from 4 digits).
 */
export const hotelRevenueLineQuerySchema = listQuerySchema
  .omit({ sort: true })
  .extend({
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    scope: z.enum(REVENUE_SCOPES).default('RECOGNIZED'),
    recognitionType: repeatedQuery(z.enum(REVENUE_LINE_TYPES)).optional(),
    settlement: repeatedQuery(z.enum(SETTLEMENT_STATUSES)).optional(),
    sort: z.enum(REVENUE_LINE_SORTS).default('recognizedOn-desc'),
  })
  .superRefine((v, ctx) => {
    // The period follows the dashboard rules: both dates or neither, at most a year.
    const range = statsRangeQuerySchema.safeParse({ from: v.from, to: v.to });
    if (range.success) return;
    for (const issue of range.error.issues) {
      ctx.addIssue({ code: 'custom', path: issue.path, message: issue.message });
    }
  });
export type HotelRevenueLineQuery = z.infer<typeof hotelRevenueLineQuerySchema>;
