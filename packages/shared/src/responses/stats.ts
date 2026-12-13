import { z } from 'zod';
import { BookingStatus, HotelStatus, PaymentMethod, PaymentStatus } from '../enums';
import { STATS_GRANULARITIES } from '../schemas/stats';
import { isoDateTime, responseSchemas } from './registry';

/**
 * Content of `data` returned by the partner dashboard (docs/api/partner-dashboard.md). Every figure is computed by
 * the backend with the definitions of §3: the client formats it and never recomputes it. `null` means "cannot be
 * computed" (shown as "—"); no data is `0`.
 */

const calendarDate = () => z.iso.date();
const generatedAt = () => isoDateTime().describe('When the figures were computed.');

// ── Shared shapes ───────────────────────────────────────────

export const metricResponseSchema = z
  .object({
    value: z.number().nullable(),
    previous: z.number().nullable(),
    deltaPercent: z
      .number()
      .nullable()
      .describe('(value − previous) / previous × 100, 1 decimal; null when previous is 0 or either side is null.'),
  })
  .register(responseSchemas, { id: 'Metric', description: 'An amount, count or average with its previous period.' });
export type Metric = z.infer<typeof metricResponseSchema>;

export const rateMetricResponseSchema = z
  .object({
    value: z.number().nullable(),
    previous: z.number().nullable(),
    deltaPoints: z.number().nullable().describe('value − previous in percentage points, 1 decimal.'),
  })
  .register(responseSchemas, { id: 'RateMetric', description: 'A percentage (0–100) with its previous period.' });
export type RateMetric = z.infer<typeof rateMetricResponseSchema>;

export const statsPeriodResponseSchema = z
  .object({ from: calendarDate(), to: calendarDate(), days: z.number().int() })
  .register(responseSchemas, { id: 'StatsPeriod' });
export type StatsPeriod = z.infer<typeof statsPeriodResponseSchema>;

// ── Action items ────────────────────────────────────────────

export const ACTION_ITEM_SEVERITIES = ['CRITICAL', 'WARNING', 'INFO'] as const;
export type ActionItemSeverity = (typeof ACTION_ITEM_SEVERITIES)[number];

/** In display order within a severity; more types come with later phases (the FE ignores unknown ones). */
export const ACTION_ITEM_TYPES = [
  'VERIFICATION_NEEDS_REVISION',
  'OVERDUE_CHECKOUTS',
  'DEPARTURES_NEEDED_FOR_ARRIVALS',
  'BOOKINGS_SHORT_OF_ROOMS',
  'REFUND_REQUESTS_PENDING',
  'CHANGE_REQUESTS_PENDING',
  'SETUP_INCOMPLETE',
  'ROOMS_LOCKED_LONG',
  'NO_AVAILABILITY_DATES',
  'STAFF_INVITES_PENDING',
  'VERIFICATION_PENDING',
  'HIGH_DEMAND_DATES',
] as const;
export type ActionItemType = (typeof ACTION_ITEM_TYPES)[number];

/** Steps of the onboarding checklist a DRAFT hotel still misses. */
export const SETUP_STEPS = ['AMENITIES', 'POLICIES', 'IMAGES', 'ROOM_CONFIG', 'ROOMS'] as const;

const item = <T extends ActionItemType, P extends z.ZodRawShape>(type: T, params: P) =>
  z.object({
    type: z.literal(type),
    severity: z.enum(ACTION_ITEM_SEVERITIES),
    count: z.number().int(),
    params: z.object(params),
  });

export const actionItemResponseSchema = z
  .discriminatedUnion('type', [
    item('VERIFICATION_NEEDS_REVISION', { requestId: z.uuid() }),
    item('OVERDUE_CHECKOUTS', { bookingIds: z.array(z.uuid()) }),
    // Guests due out today (or staying past it) whose room type lacks free rooms for today's arrivals (2026-12-11).
    item('DEPARTURES_NEEDED_FOR_ARRIVALS', { bookingIds: z.array(z.uuid()), roomTypeIds: z.array(z.uuid()) }),
    item('BOOKINGS_SHORT_OF_ROOMS', { bookingIds: z.array(z.uuid()), dates: z.array(calendarDate()) }),
    item('REFUND_REQUESTS_PENDING', { oldestAt: isoDateTime() }),
    item('CHANGE_REQUESTS_PENDING', { oldestAt: isoDateTime() }),
    item('SETUP_INCOMPLETE', { missing: z.array(z.enum(SETUP_STEPS)) }),
    item('ROOMS_LOCKED_LONG', { roomIds: z.array(z.uuid()), days: z.number().int() }),
    item('NO_AVAILABILITY_DATES', { dates: z.array(calendarDate()) }),
    item('STAFF_INVITES_PENDING', { staffIds: z.array(z.uuid()) }),
    item('VERIFICATION_PENDING', { submittedAt: isoDateTime() }),
    item('HIGH_DEMAND_DATES', { firstDate: calendarDate(), threshold: z.number() }),
  ])
  .register(responseSchemas, { id: 'ActionItem' });
export type ActionItem = z.infer<typeof actionItemResponseSchema>;

export const actionItemListResponseSchema = z
  .object({ generatedAt: generatedAt(), items: z.array(actionItemResponseSchema) })
  .register(responseSchemas, { id: 'ActionItemList' });
export type ActionItemList = z.infer<typeof actionItemListResponseSchema>;

// ── Today ───────────────────────────────────────────────────

export const todayArrivalResponseSchema = z
  .object({
    bookingId: z.uuid(),
    code: z.string(),
    guestName: z.string(),
    roomTypeName: z.string().describe("The booking's room types, comma separated."),
    nights: z.number().int(),
    rooms: z.number().int().describe("Rooms over every room type of the booking."),
    numGuests: z.number().int().nullable(),
    arrivalTime: z.string().nullable().describe('Start of the arrival window, "HH:mm".'),
    roomNumbers: z
      .array(z.string())
      .describe('Rooms held for tonight; staff may assign others of the type at check-in (BR-10).'),
    status: z.enum(BookingStatus),
    paymentStatus: z.enum(PaymentStatus),
    specialRequests: z.string().nullable(),
  })
  .register(responseSchemas, { id: 'TodayArrival' });
export type TodayArrival = z.infer<typeof todayArrivalResponseSchema>;

export const hotelTodayStatsResponseSchema = z
  .object({
    generatedAt: generatedAt(),
    date: calendarDate(),
    arrivals: z.object({ expected: z.number().int(), checkedIn: z.number().int() }),
    departures: z.object({ expected: z.number().int(), checkedOut: z.number().int() }),
    inHouse: z.object({ bookings: z.number().int(), guests: z.number().int() }),
    tonight: z.object({
      roomsSold: z.number().int(),
      roomsAvailable: z.number().int(),
      occupancyRate: z.number().nullable(),
    }),
    rooms: z
      .object({
        total: z.number().int(),
        AVAILABLE: z.number().int(),
        OCCUPIED: z.number().int(),
        CLEANING: z.number().int(),
        MAINTENANCE: z.number().int(),
      })
      .describe('Rooms of the hotel by their current status.'),
    holds: z.object({ active: z.number().int(), nextExpiresAt: isoDateTime().nullable() }),
    upcomingArrivals: z.array(todayArrivalResponseSchema),
  })
  .register(responseSchemas, { id: 'HotelTodayStats' });
export type HotelTodayStats = z.infer<typeof hotelTodayStatsResponseSchema>;

// ── Overview ────────────────────────────────────────────────

export const hotelStatsOverviewResponseSchema = z
  .object({
    generatedAt: generatedAt(),
    period: statsPeriodResponseSchema,
    previous: statsPeriodResponseSchema,
    performance: z.object({
      roomRevenue: metricResponseSchema,
      roomNightsSold: metricResponseSchema,
      roomNightsAvailable: metricResponseSchema,
      occupancyRate: rateMetricResponseSchema,
      adr: metricResponseSchema,
      revpar: metricResponseSchema,
      bookingsCreated: metricResponseSchema,
      cancellations: metricResponseSchema,
      cancellationRate: rateMetricResponseSchema,
      avgLengthOfStay: metricResponseSchema,
      avgLeadTimeDays: metricResponseSchema,
    }),
    cash: z.object({
      netEarnings: metricResponseSchema,
      commission: metricResponseSchema,
      refunds: metricResponseSchema,
    }),
    reviews: z.object({ avgRating: metricResponseSchema, reviewCount: metricResponseSchema }),
    wallet: z
      .object({ available: z.number(), pending: z.number(), reserved: z.number() })
      .nullable()
      .describe('Hotel wallet balances now; null while the hotel has no wallet yet.'),
  })
  .register(responseSchemas, { id: 'HotelStatsOverview' });
export type HotelStatsOverview = z.infer<typeof hotelStatsOverviewResponseSchema>;

// ── Every hotel of a partner ────────────────────────────────

export const portfolioHotelResponseSchema = z
  .object({
    hotel: z.object({ id: z.uuid(), name: z.string(), city: z.string(), status: z.enum(HotelStatus) }),
    roomRevenue: metricResponseSchema,
    netEarnings: metricResponseSchema,
    occupancyRate: rateMetricResponseSchema,
    avgRating: z
      .number()
      .nullable()
      .describe('Average of the visible reviews written in the period, 1 decimal; null without reviews.'),
    actionItems: z
      .object({ critical: z.number().int(), warning: z.number().int() })
      .describe('How many action items of each severity the hotel has now (one per type, as `action-items`).'),
  })
  .register(responseSchemas, {
    id: 'PortfolioHotel',
    description: "One hotel's figures, the same as its own `stats/overview` for the period.",
  });
export type PortfolioHotel = z.infer<typeof portfolioHotelResponseSchema>;

export const partnerPortfolioResponseSchema = z
  .object({
    generatedAt: generatedAt(),
    period: statsPeriodResponseSchema,
    previous: statsPeriodResponseSchema,
    hotels: z.array(portfolioHotelResponseSchema).describe('Every hotel of the partner, drafts included, by name.'),
    totals: z
      .object({
        roomRevenue: metricResponseSchema,
        netEarnings: metricResponseSchema,
        occupancyRate: rateMetricResponseSchema.describe(
          'From the room nights summed over the hotels, not an average of their rates.',
        ),
      })
      .describe('All the hotels together.'),
  })
  .register(responseSchemas, { id: 'PartnerPortfolio' });
export type PartnerPortfolio = z.infer<typeof partnerPortfolioResponseSchema>;

// ── Series ──────────────────────────────────────────────────

export const statsSeriesPointResponseSchema = z
  .object({
    periodStart: calendarDate(),
    days: z.number().int().describe('Days of the bucket inside the period (the first and last may be partial).'),
    roomRevenue: z.number(),
    roomNightsSold: z.number().int(),
    roomNightsAvailable: z.number().int(),
    occupancyRate: z.number().nullable(),
    adr: z.number().nullable(),
    bookingsCreated: z.number().int(),
    cancellations: z.number().int(),
    netEarnings: z.number(),
  })
  .register(responseSchemas, { id: 'StatsSeriesPoint' });
export type StatsSeriesPoint = z.infer<typeof statsSeriesPointResponseSchema>;

export const hotelStatsSeriesResponseSchema = z
  .object({
    generatedAt: generatedAt(),
    granularity: z.enum(STATS_GRANULARITIES),
    period: statsPeriodResponseSchema,
    points: z.array(statsSeriesPointResponseSchema),
  })
  .register(responseSchemas, { id: 'HotelStatsSeries' });
export type HotelStatsSeries = z.infer<typeof hotelStatsSeriesResponseSchema>;

// ── Breakdown ───────────────────────────────────────────────

/** Where a booking came from, in priority order: a booking is counted once, under the first that applies. */
export const BOOKING_SOURCES = ['AI_RECOMMENDATION', 'PROMOTION', 'DIRECT'] as const;
export type BookingSource = (typeof BOOKING_SOURCES)[number];

/** Current statuses a booking counted in `bookingsCreated` can have (paid, so never PENDING or EXPIRED). */
export const CREATED_BOOKING_STATUSES = ['CONFIRMED', 'CHECKED_IN', 'COMPLETED', 'NO_SHOW', 'CANCELLED'] as const;

const sharePercent = () =>
  z.number().nullable().describe('bookings / bookingsCreated × 100, 1 decimal; null when bookingsCreated is 0.');

export const roomTypeBreakdownResponseSchema = z
  .object({
    roomTypeId: z.uuid(),
    name: z.string(),
    rooms: z.number().int().describe('Rooms of the type now, whatever their status.'),
    roomNightsSold: z.number().int(),
    roomNightsAvailable: z.number().int(),
    occupancyRate: z.number().nullable(),
    roomRevenue: z.number(),
    adr: z.number().nullable(),
  })
  .register(responseSchemas, { id: 'RoomTypeBreakdown', description: 'Performance of one room type in the period.' });
export type RoomTypeBreakdown = z.infer<typeof roomTypeBreakdownResponseSchema>;

export const hotelStatsBreakdownResponseSchema = z
  .object({
    generatedAt: generatedAt(),
    period: statsPeriodResponseSchema,
    byRoomType: z
      .array(roomTypeBreakdownResponseSchema)
      .describe('Every room type of the hotel, also without sales, by roomRevenue (highest first) then name.'),
    totals: z
      .object({
        rooms: z.number().int(),
        roomNightsSold: z.number().int(),
        roomNightsAvailable: z.number().int(),
        occupancyRate: z.number().nullable(),
        roomRevenue: z.number(),
        adr: z.number().nullable(),
        bookingsCreated: z.number().int(),
      })
      .describe('The whole hotel: equal to the same fields of `stats/overview` for the period.'),
    bySource: z
      .array(z.object({ source: z.enum(BOOKING_SOURCES), bookings: z.number().int(), sharePercent: sharePercent() }))
      .describe('Bookings created in the period by source, every source listed; the bookings add up to bookingsCreated.'),
    byStatus: z
      .array(
        z.object({
          status: z.enum(CREATED_BOOKING_STATUSES),
          bookings: z.number().int(),
          sharePercent: sharePercent(),
        }),
      )
      .describe('Bookings created in the period by current status, every status listed.'),
    byPaymentMethod: z
      .array(z.object({ method: z.enum(PaymentMethod), bookings: z.number().int(), sharePercent: sharePercent() }))
      .describe('Bookings created in the period by payment method, only the methods used, most used first.'),
  })
  .register(responseSchemas, { id: 'HotelStatsBreakdown' });
export type HotelStatsBreakdown = z.infer<typeof hotelStatsBreakdownResponseSchema>;

// ── Occupancy forecast ──────────────────────────────────────

export const occupancyForecastDayResponseSchema = z
  .object({
    date: calendarDate(),
    roomsTotal: z.number().int().describe('Rooms not in MAINTENANCE.'),
    booked: z.number().int(),
    held: z.number().int(),
    blocked: z.number().int(),
    free: z.number().int(),
    occupancyRate: z.number().nullable().describe('booked / (roomsTotal − blocked) × 100.'),
  })
  .register(responseSchemas, { id: 'OccupancyForecastDay' });
export type OccupancyForecastDay = z.infer<typeof occupancyForecastDayResponseSchema>;

export const occupancyForecastResponseSchema = z
  .object({
    generatedAt: generatedAt(),
    from: calendarDate(),
    days: z.array(occupancyForecastDayResponseSchema),
  })
  .register(responseSchemas, { id: 'OccupancyForecast' });
export type OccupancyForecast = z.infer<typeof occupancyForecastResponseSchema>;
