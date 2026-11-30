import { Injectable } from '@nestjs/common';
import {
  BOOKING_SOURCES,
  DISPUTE_LIMITS,
  placeKey,
  type PlatformHotelListQuery,
  type PlatformHotelRow,
  type PlatformOverview,
  type PlatformRangeQuery,
  regionOf,
  type StatsPeriod,
} from '@stayreco/shared';
import {
  addDays,
  todayInVietnam,
  vietnamDateTime,
} from '../../common/http/calendar-date';
import { Paginated } from '../../common/http/api-response';
import { toNumber } from '../../common/http/decimal';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { latestEventSql, payoutDueBy } from '../payouts/payout-events';
import {
  metric,
  previousPeriod,
  rateMetric,
  ratio,
  round,
} from '../stats/stats-math';
import { latestSuspensionSql } from './compliance-events';
import {
  type BookingFigures,
  type HotelFigures,
  PlatformStatsService,
  platformPeriod,
} from './platform-stats.service';

const startOf = (date: string) => vietnamDateTime(date, '00:00');
const bounds = (p: StatsPeriod) =>
  [startOf(p.from), startOf(addDays(p.to, 1))] as const;
const iso = (d: Date | null) => d?.toISOString() ?? null;
const ZERO = new Prisma.Decimal(0);
const sumOf = <T>(rows: T[], f: (r: T) => Prisma.Decimal) =>
  rows.reduce((s, r) => s.plus(f(r)), ZERO);

/** Hotels the dashboard points at (docs/api/manager.md, decision MO7): each list keeps its top 5. */
const RISK_TOP = 5;
const RISK = {
  /** Cancellation rate (%) of the bookings paid in the period, at least this many points above the previous one. */
  spikeRate: 20,
  spikePoints: 10,
  spikeMinBookings: 5,
  /** Disputes opened in the period. */
  disputes: 2,
  /** Average of the visible reviews below this, with at least this many reviews. */
  rating: 3.5,
  ratingMinReviews: 3,
} as const;

/** The bookings paid in one period, summed. */
interface Cohort {
  rows: BookingFigures[];
  bookings: number;
  cancelled: number;
  gmv: Prisma.Decimal;
  commission: Prisma.Decimal;
  platformDiscounts: Prisma.Decimal;
  assistant: number;
}

const cohortOf = (rows: BookingFigures[]): Cohort => ({
  rows,
  bookings: rows.length,
  cancelled: rows.filter((r) => r.status === 'CANCELLED').length,
  gmv: sumOf(rows, (r) => r.total),
  commission: sumOf(rows, (r) => r.commission),
  platformDiscounts: sumOf(rows, (r) => r.platformDiscount),
  assistant: rows.filter((r) => r.viaAssistant).length,
});

interface HotelExtras {
  hotelId: string;
  status: PlatformHotelRow['status'];
  partnerStatus: PlatformHotelRow['partner']['status'];
  rooms: number;
  verifiedAt: Date | null;
  rating: Prisma.Decimal | null;
  reviews: number;
  openCases: number;
}

/**
 * The platform manager's operations figures (UC69, UC71; SRS 3.14.1, 3.14.4): the dashboard with its action queue,
 * and the hotels list with each hotel's activity, cancellations and satisfaction.
 */
@Injectable()
export class PlatformOpsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly money: PlatformStatsService,
  ) {}

  async overview(
    query: PlatformRangeQuery,
    now = new Date(),
  ): Promise<PlatformOverview> {
    const period = platformPeriod(query, todayInVietnam(now));
    const previous = previousPeriod(period);
    const [cs, ce] = bounds(period);
    const [ps, pe] = bounds(previous);
    const [revenue, [counts], payouts, [queue], disputes, health] =
      await Promise.all([
        // The chart's granularity follows the period, as the revenue screen's default.
        this.money.revenue({ from: period.from, to: period.to }, now),
        this.prisma.$queryRaw<
          {
            partnersActive: number;
            partnersNew: number;
            partnersNewPrev: number;
            partnersApproved: number;
            partnersApprovedPrev: number;
            hotelsActive: number;
            hotelsNew: number;
            hotelsNewPrev: number;
            customers: number;
            customersNew: number;
            customersNewPrev: number;
          }[]
        >`
        WITH first_approval AS (
          SELECT hotel_id, min(reviewed_at) AS at FROM hotel_verification_request
          WHERE status = 'APPROVED' GROUP BY 1
        ),
        -- A partner becomes APPROVED when the first verification of one of its hotels is approved.
        partner_approval AS (
          SELECT h.hotel_partner_id, min(fa.at) AS at
          FROM first_approval fa JOIN hotel h ON h.hotel_id = fa.hotel_id
          GROUP BY 1
        ),
        customers AS (
          SELECT created_at FROM user_account WHERE role = 'CUSTOMER' AND status <> 'DELETED'
        )
        SELECT
          (SELECT count(*) FROM hotel_partner WHERE status = 'APPROVED')::int AS "partnersActive",
          (SELECT count(*) FROM hotel_partner WHERE created_at >= ${cs} AND created_at < ${ce})::int AS "partnersNew",
          (SELECT count(*) FROM hotel_partner WHERE created_at >= ${ps} AND created_at < ${pe})::int AS "partnersNewPrev",
          (SELECT count(*) FROM partner_approval WHERE at >= ${cs} AND at < ${ce})::int AS "partnersApproved",
          (SELECT count(*) FROM partner_approval WHERE at >= ${ps} AND at < ${pe})::int AS "partnersApprovedPrev",
          (SELECT count(*) FROM hotel WHERE status = 'ACTIVE')::int AS "hotelsActive",
          (SELECT count(*) FROM first_approval WHERE at >= ${cs} AND at < ${ce})::int AS "hotelsNew",
          (SELECT count(*) FROM first_approval WHERE at >= ${ps} AND at < ${pe})::int AS "hotelsNewPrev",
          (SELECT count(*) FROM customers)::int AS customers,
          (SELECT count(*) FROM customers WHERE created_at >= ${cs} AND created_at < ${ce})::int AS "customersNew",
          (SELECT count(*) FROM customers WHERE created_at >= ${ps} AND created_at < ${pe})::int AS "customersNewPrev"`,
        this.prisma.$queryRaw<{ amount: Prisma.Decimal; createdAt: Date }[]>`
        SELECT -wt.amount AS amount, wt.created_at AS "createdAt"
        FROM wallet_transaction wt
        WHERE wt.type = 'PAYOUT' AND ${latestEventSql} = 'PAYOUT_REQUESTED'
        ORDER BY wt.created_at`,
        this.prisma.$queryRaw<
          {
            verifications: number;
            oldestVerification: Date | null;
            reports: number;
            oldestReport: Date | null;
            cases: number;
            critical: number;
            suspensions: number;
            refundsPending: number;
            oldestRefundRequest: Date | null;
            handoffs: number;
            handoffsPrev: number;
          }[]
        >`
        SELECT
          (SELECT count(*) FROM invoice WHERE payment_status = 'REFUND_PENDING')::int AS "refundsPending",
          -- Each waiting booking's latest cancellation request (a refused one may be asked again).
          (SELECT min(req.at) FROM invoice i
            JOIN LATERAL (
              SELECT max(a.created_at) AS at FROM audit_log a
              WHERE a.entity_type = 'booking' AND a.entity_id = i.booking_id AND a.action = 'BOOKING_CANCEL_REQUESTED'
            ) req ON true
            WHERE i.payment_status = 'REFUND_PENDING') AS "oldestRefundRequest",
          (SELECT count(*) FROM message WHERE role = 'SYSTEM' AND metadata -> 'handoff' IS NOT NULL
            AND created_at >= ${cs} AND created_at < ${ce})::int AS handoffs,
          (SELECT count(*) FROM message WHERE role = 'SYSTEM' AND metadata -> 'handoff' IS NOT NULL
            AND created_at >= ${ps} AND created_at < ${pe})::int AS "handoffsPrev",
          (SELECT count(*) FROM hotel_verification_request WHERE status = 'PENDING')::int AS verifications,
          (SELECT min(created_at) FROM hotel_verification_request WHERE status = 'PENDING') AS "oldestVerification",
          (SELECT count(*) FROM content_report WHERE status IN ('OPEN', 'INVESTIGATING'))::int AS reports,
          (SELECT min(created_at) FROM content_report WHERE status IN ('OPEN', 'INVESTIGATING')) AS "oldestReport",
          (SELECT count(*) FROM policy_violation WHERE status IN ('OPEN', 'INVESTIGATING'))::int AS cases,
          (SELECT count(*) FROM policy_violation
            WHERE status IN ('OPEN', 'INVESTIGATING') AND severity = 'CRITICAL')::int AS critical,
          (SELECT count(*) FROM policy_violation p WHERE ${latestSuspensionSql} = 'SUSPENSION_REQUESTED')::int AS suspensions`,
        this.prisma.bookingDispute.findMany({
          where: { status: 'OPEN' },
          select: { createdAt: true, evidenceRequestedFrom: true },
          orderBy: { createdAt: 'asc' },
        }),
        this.health(period, previous),
      ]);

    const t = revenue.totals;
    const { cur, prev } = health;
    const rate = (f: (c: Cohort) => number | null) =>
      rateMetric(f(cur), f(prev));
    const amount = (f: (c: Cohort) => Prisma.Decimal | number | null) => {
      const v = (c: Cohort) => {
        const x = f(c);
        return x === null || typeof x === 'number' ? x : toNumber(x);
      };
      return metric(v(cur), v(prev));
    };
    return {
      generatedAt: now.toISOString(),
      period,
      previous,
      partners: {
        active: counts.partnersActive,
        new: metric(counts.partnersNew, counts.partnersNewPrev),
        approved: metric(counts.partnersApproved, counts.partnersApprovedPrev),
      },
      hotels: {
        active: counts.hotelsActive,
        new: metric(counts.hotelsNew, counts.hotelsNewPrev),
      },
      customers: {
        total: counts.customers,
        new: metric(counts.customersNew, counts.customersNewPrev),
      },
      bookings: t.bookings,
      gmv: t.gmv,
      commission: t.commission,
      revenue: {
        platformRevenue: t.platformRevenue,
        refunds: t.refunds,
        platformDiscounts: amount((c) => c.platformDiscounts),
        expectedCommission: amount((c) => c.commission),
        takeRate: rate((c) => ratio(c.commission, c.gmv, 1, 100)),
        cancellationRate: rate((c) => ratio(c.cancelled, c.bookings, 1, 100)),
        avgBookingValue: amount((c) => ratio(c.gmv, c.bookings, 0)),
      },
      granularity: revenue.granularity,
      series: revenue.series,
      byRegion: revenue.byRegion,
      bySource: BOOKING_SOURCES.map((source) => {
        const rows = cur.rows.filter((r) => r.source === source);
        return {
          source,
          bookings: rows.length,
          gmv: toNumber(sumOf(rows, (r) => r.total)),
          sharePercent: ratio(rows.length, cur.bookings, 1, 100),
        };
      }),
      assistant: {
        bookings: metric(cur.assistant, prev.assistant),
        handoffs: metric(queue.handoffs, queue.handoffsPrev),
      },
      onTheBooks: {
        bookings: health.books.length,
        gmv: toNumber(sumOf(health.books, (r) => r.total)),
        expectedCommission: toNumber(sumOf(health.books, (r) => r.commission)),
      },
      liabilities: health.liabilities,
      risks: health.risks,
      queue: {
        verifications: {
          pending: queue.verifications,
          oldestSubmittedAt: iso(queue.oldestVerification),
        },
        payouts: {
          pending: payouts.length,
          amount: payouts.reduce((s, p) => s + toNumber(p.amount), 0),
          overdue: payouts.filter((p) => now > payoutDueBy(p.createdAt)).length,
          oldestRequestedAt: iso(payouts[0]?.createdAt ?? null),
        },
        contentReports: {
          open: queue.reports,
          oldestCreatedAt: iso(queue.oldestReport),
        },
        disputes: {
          open: disputes.length,
          overdue: disputes.filter(
            (d) =>
              now >
              payoutDueBy(d.createdAt, DISPUTE_LIMITS.decisionWorkingDays),
          ).length,
          awaitingEvidence: disputes.filter((d) => d.evidenceRequestedFrom)
            .length,
          oldestCreatedAt: iso(disputes[0]?.createdAt ?? null),
        },
        complianceCases: { open: queue.cases, critical: queue.critical },
        suspensionRequests: { pending: queue.suspensions },
        refundsPending: {
          count: queue.refundsPending,
          oldestRequestedAt: iso(queue.oldestRefundRequest),
        },
        unmatched: health.unmatched,
        reconciliation: { difference: health.reconciliation.difference },
      },
    };
  }

  /**
   * What the dashboard adds about the platform's health: the GMV cohorts of the period and the previous one, the money
   * on the books and held in the wallets, the cash-flow alarms, and the hotels to look at.
   */
  private async health(period: StatsPeriod, previous: StatsPeriod) {
    const [cs, ce] = bounds(period);
    const [
      curRows,
      prevRows,
      books,
      [wallets],
      unmatched,
      reconciliation,
      curHotels,
      prevHotels,
      extras,
      disputed,
    ] = await Promise.all([
      this.money.cohort(period),
      this.money.cohort(previous),
      this.money.onTheBooks(),
      this.prisma.$queryRaw<
        {
          hotel: Prisma.Decimal;
          customer: Prisma.Decimal;
          platform: Prisma.Decimal;
        }[]
      >`
        SELECT
          coalesce(sum(balance_available + balance_pending + balance_reserved)
            FILTER (WHERE owner_type = 'HOTEL'), 0) AS hotel,
          coalesce(sum(balance_available + balance_pending + balance_reserved)
            FILTER (WHERE owner_type = 'CUSTOMER'), 0) AS customer,
          coalesce(sum(balance_available + balance_pending + balance_reserved)
            FILTER (WHERE owner_type = 'PLATFORM'), 0) AS platform
        FROM wallet`,
      this.money.unmatched(period),
      this.money.reconciliation(),
      this.money.hotelFigures(period),
      this.money.hotelFigures(previous),
      this.extras(),
      this.prisma.$queryRaw<{ hotelId: string; n: number }[]>`
        SELECT b.hotel_id AS "hotelId", count(*)::int AS n
        FROM booking_dispute d JOIN booking b ON b.booking_id = d.booking_id
        WHERE d.created_at >= ${cs} AND d.created_at < ${ce}
        GROUP BY 1`,
    ]);

    const prevById = new Map(prevHotels.map((h) => [h.hotelId, h]));
    const extrasById = new Map(extras.map((e) => [e.hotelId, e]));
    const disputesById = new Map(disputed.map((d) => [d.hotelId, d.n]));
    const ref = (h: HotelFigures) => ({
      id: h.hotelId,
      name: h.name,
      city: h.city,
      region: regionOf(h.city),
    });
    const byName = (a: { hotel: { name: string } }, b: typeof a) =>
      a.hotel.name.localeCompare(b.hotel.name, 'vi');
    const top = <T>(items: T[]) => ({
      count: items.length,
      items: items.slice(0, RISK_TOP),
    });

    const spike = curHotels.flatMap((h) => {
      const rate = ratio(h.cancelled, h.bookings, 1, 100);
      if (h.bookings < RISK.spikeMinBookings || rate === null) return [];
      const p = prevById.get(h.hotelId);
      const previousRate = p ? ratio(p.cancelled, p.bookings, 1, 100) : null;
      if (
        rate < RISK.spikeRate ||
        rate - (previousRate ?? 0) < RISK.spikePoints
      )
        return [];
      return [{ hotel: ref(h), rate, previousRate, bookings: h.bookings }];
    });
    const disputes = curHotels.flatMap((h) => {
      const n = disputesById.get(h.hotelId) ?? 0;
      return n >= RISK.disputes ? [{ hotel: ref(h), disputes: n }] : [];
    });
    const lowRating = curHotels.flatMap((h) => {
      const e = extrasById.get(h.hotelId);
      if (!e || e.rating === null || e.reviews < RISK.ratingMinReviews)
        return [];
      if (e.rating.gte(RISK.rating)) return [];
      return [
        { hotel: ref(h), average: round(e.rating, 1), reviews: e.reviews },
      ];
    });
    const dormant = curHotels.flatMap((h) =>
      h.status === 'ACTIVE' && h.bookings === 0
        ? [
            {
              hotel: ref(h),
              previousBookings: prevById.get(h.hotelId)?.bookings ?? 0,
            },
          ]
        : [],
    );

    return {
      cur: cohortOf(curRows),
      prev: cohortOf(prevRows),
      books,
      liabilities: {
        hotelWallets: toNumber(wallets.hotel),
        customerWallets: toNumber(wallets.customer),
        platformWallet: toNumber(wallets.platform),
      },
      unmatched,
      reconciliation,
      risks: {
        cancellationSpike: top(
          spike.sort((a, b) => b.rate - a.rate || byName(a, b)),
        ),
        disputes: top(
          disputes.sort((a, b) => b.disputes - a.disputes || byName(a, b)),
        ),
        lowRating: top(
          lowRating.sort((a, b) => a.average - b.average || byName(a, b)),
        ),
        dormant: top(
          dormant.sort(
            (a, b) => b.previousBookings - a.previousBookings || byName(a, b),
          ),
        ),
      },
    };
  }

  /** Every hotel past the draft stage (BR-21: one row per hotel), filtered, sorted and paged. */
  async hotels(
    query: PlatformHotelListQuery,
    now = new Date(),
  ): Promise<Paginated<PlatformHotelRow>> {
    const period = platformPeriod(query, todayInVietnam(now));
    const [figures, extras] = await Promise.all([
      this.money.hotelFigures(period),
      this.extras(),
    ]);
    const byId = new Map(extras.map((e) => [e.hotelId, e]));
    const search = query.search ? placeKey(query.search) : null;

    const rows: PlatformHotelRow[] = figures.flatMap((f) => {
      const e = byId.get(f.hotelId);
      if (!e) return [];
      const row: PlatformHotelRow = {
        id: f.hotelId,
        name: f.name,
        city: f.city,
        region: regionOf(f.city),
        status: e.status,
        partner: {
          id: f.partnerId,
          name: f.partnerName,
          status: e.partnerStatus,
        },
        rooms: e.rooms,
        verifiedAt: iso(e.verifiedAt),
        bookings: f.bookings,
        cancellationRate: ratio(f.cancelled, f.bookings, 1, 100),
        gmv: toNumber(f.gmv),
        rating: {
          average: e.rating === null ? null : round(e.rating, 1),
          count: e.reviews,
        },
        openCases: e.openCases,
      };
      if (
        query.status &&
        !query.status.includes(row.status as (typeof query.status)[number])
      )
        return [];
      if (
        query.partnerStatus &&
        !query.partnerStatus.includes(row.partner.status)
      )
        return [];
      if (query.region && row.region !== query.region) return [];
      if (
        search &&
        !placeKey(row.name).includes(search) &&
        !placeKey(row.partner.name).includes(search)
      )
        return [];
      return [row];
    });

    const rank = (v: number | null, empty: number) => (v === null ? empty : v);
    const by: Record<
      PlatformHotelListQuery['sort'],
      (a: PlatformHotelRow, b: PlatformHotelRow) => number
    > = {
      'bookings-desc': (a, b) => b.bookings - a.bookings,
      'cancellationRate-desc': (a, b) =>
        rank(b.cancellationRate, -1) - rank(a.cancellationRate, -1),
      // Weakest first; hotels without reviews last.
      'rating-asc': (a, b) =>
        rank(a.rating.average, Infinity) - rank(b.rating.average, Infinity),
      'gmv-desc': (a, b) => b.gmv - a.gmv,
      'name-asc': () => 0,
    };
    rows.sort(
      (a, b) =>
        by[query.sort](a, b) ||
        a.name.localeCompare(b.name, 'vi') ||
        a.id.localeCompare(b.id),
    );
    return Paginated.of(
      rows.slice(
        (query.page - 1) * query.pageSize,
        query.page * query.pageSize,
      ),
      {
        page: query.page,
        pageSize: query.pageSize,
        total: rows.length,
      },
    );
  }

  /** What the hotels list adds to the money figures: statuses, rooms, verification, rating, open cases. */
  private extras() {
    return this.prisma.$queryRaw<HotelExtras[]>`
      SELECT h.hotel_id AS "hotelId", h.status::text AS status, hp.status::text AS "partnerStatus",
        (SELECT count(*) FROM room r JOIN room_type rt ON rt.room_type_id = r.room_type_id
          WHERE rt.hotel_id = h.hotel_id)::int AS rooms,
        (SELECT max(reviewed_at) FROM hotel_verification_request v
          WHERE v.hotel_id = h.hotel_id AND v.status = 'APPROVED') AS "verifiedAt",
        (SELECT avg(overall_rating) FROM review rv WHERE rv.hotel_id = h.hotel_id AND rv.is_visible) AS rating,
        (SELECT count(*) FROM review rv WHERE rv.hotel_id = h.hotel_id AND rv.is_visible)::int AS reviews,
        (SELECT count(*) FROM policy_violation p
          JOIN audit_log a ON a.entity_type = 'policy_violation' AND a.entity_id = p.policy_violation_id
            AND a.action = 'VIOLATION_OPENED'
          WHERE p.status IN ('OPEN', 'INVESTIGATING')
            AND (CASE WHEN a.action = 'VIOLATION_OPENED' THEN a.new_value::jsonb ->> 'hotelId' END)
              = h.hotel_id::text)::int AS "openCases"
      FROM hotel h JOIN hotel_partner hp ON hp.hotel_partner_id = h.hotel_partner_id
      WHERE h.status <> 'DRAFT'`;
  }
}
