import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  BookingStatus,
  DiscountType,
  HotelRevenue,
  HotelRevenueLineQuery,
  HotelRevenueQuery,
  RecognitionType,
  RevenueLine,
  RevenueTotals,
  StatsPeriod,
} from '@stayreco/shared';
import {
  RECOGNITION_TYPES,
  defaultGranularity,
  placeKey,
} from '@stayreco/shared';
import {
  addDays,
  todayInVietnam,
  vietnamDateTime,
} from '../../common/http/calendar-date';
import { Paginated } from '../../common/http/api-response';
import { toNumber } from '../../common/http/decimal';
import type { Env } from '../../config/env';
import { Prisma } from '../../generated/prisma/client';
import { bookingIdsByPhone, phoneQuery } from '../../common/db/phone';
import { PrismaService } from '../../prisma/prisma.service';
import {
  commissionAfterPlatformDiscount,
  platformDiscountOf,
} from '../bookings/commission';
import {
  bucketsOf,
  metric,
  previousPeriod,
  rateMetric,
  ratio,
  resolvePeriod,
} from './stats-math';
import {
  BOOKING_CAMPAIGN,
  BOOKING_PLATFORM_DISCOUNT,
  EARNINGS,
} from './stats.service';

const DAY = 86_400_000;
const ZERO = new Prisma.Decimal(0);
type Dec = Prisma.Decimal;

/** What every statement line reads off its booking and invoice. */
interface BookingColumns {
  bookingId: string;
  status: BookingStatus;
  code: string;
  guestName: string;
  checkInDate: string;
  checkOutDate: string;
  roomTypes: string[];
  commissionRate: Dec;
  /** `invoice.subtotal`: rooms + prepaid add-ons. */
  subtotal: Dec;
  /** `invoice.discount_amount`: the promotion, the voucher and the points together. */
  discountAmount: Dec;
  totalAmount: Dec;
  roomSubtotal: Dec;
  hasPromotion: boolean;
  platformWide: boolean;
  /** The `BOOKING_DISCOUNT_APPLIED` amount (promotion + voucher); null when there is none. */
  discountApplied: Dec | null;
  /** Its platform part, kept since discounts stack (2026-12-03); null on earlier bookings. */
  platformApplied: Dec | null;
  frontDeskAddOns: Dec;
}

/** A booking recognised in the range, with its hotel wallet ledger. */
interface RecognizedRow extends BookingColumns {
  type: RecognitionType;
  recognizedAt: Date;
  commission: Dec;
  payment: Dec | null;
  /** Refunds that are not a dispute's. */
  refundedPlain: Dec | null;
  /** A dispute's refunds, before or after the recognition. */
  refundedDispute: Dec | null;
  /** Every row the dashboard counts in the net received (`EARNINGS`). */
  earnings: Dec | null;
  settledAt: Date | null;
  disputeId: string | null;
  disputeStatus: string | null;
  disputeResolvedAt: Date | null;
  lateCheckoutFee: Dec | null;
}

/** A dispute refund decided after its booking was recognised: an adjustment of the range it was decided in. */
interface AdjustmentRow extends BookingColumns {
  type: RecognitionType;
  recognizedAt: Date;
  disputeId: string;
  resolvedAt: Date;
  amount: Dec | null;
}

/** A paid booking still to be recognised. */
interface UpcomingRow extends BookingColumns {
  paymentStatus: string;
  refunded: Dec | null;
  pendingRefund: Dec | null;
  discountType: DiscountType | null;
  discountValue: Dec | null;
  maxDiscount: Dec | null;
}

/** A statement line with its money still in decimals, plus what the summaries need. */
interface Line {
  out: RevenueLine;
  /** Recognition or adjustment date; null on an upcoming line. */
  on: string | null;
  /** The adjustment of an ADJUSTMENT line (negative); 0 otherwise. */
  adjustment: Dec;
  /** What the hotel wallet ledger holds for the line (reconciliation). */
  ledgerNet: Dec;
  room: Dec;
  addOns: Dec;
  gross: Dec;
  hotelDiscount: Dec;
  platformDiscount: Dec;
  points: Dec;
  paid: Dec;
  refunded: Dec;
  commission: Dec;
  net: Dec;
  lateFee: Dec;
  deskAddOns: Dec;
  /** UPCOMING with a cancellation waiting for the hotel: the refund it asks for; null otherwise. */
  refundPending: Dec | null;
}

const dec = (v: Dec | null | undefined) => v ?? ZERO;
const sum = (lines: Line[], f: (l: Line) => Dec) =>
  lines.reduce((s, l) => s.plus(f(l)), ZERO);
const n = (v: Dec) => toNumber(v);

/**
 * The hotel's recognised bookings (money-rules §5.6): each booking once, on its first outcome, when its commission was
 * charged: a stay (checked out), a cancellation the hotel kept money from (cancelled), a cancellation by the hotel
 * that had no room for the guest (all refunded, commission charged; decision 06/12), or a no-show (marked no-show,
 * or any booking a no-show dispute rewrote). A cancellation from before cancellation fees paid commission (2026-12-02)
 * has no COMMISSION row and is recognised at `cancelled_at` with none. A later status change (a no-show dispute
 * turning it into COMPLETED or CANCELLED) never moves it.
 */
const recognitions = (hotelId: string) => Prisma.sql`
  hw AS (SELECT wallet_id FROM wallet WHERE hotel_id = ${hotelId}::uuid),
  comm AS (
    SELECT wt.booking_id, min(wt.created_at) AS at, -sum(wt.amount) AS commission
    FROM wallet_transaction wt JOIN hw ON hw.wallet_id = wt.wallet_id
    WHERE wt.type = 'COMMISSION' AND wt.booking_id IS NOT NULL
    GROUP BY wt.booking_id
  ),
  rec AS (
    SELECT b.booking_id, c.at AS recognized_at, c.commission,
      CASE WHEN d.outcome IS NOT NULL THEN 'NO_SHOW'
        WHEN b.status = 'COMPLETED' THEN 'STAY'
        WHEN b.status = 'CANCELLED' AND EXISTS (
          SELECT 1 FROM audit_log a
          WHERE a.entity_type = 'booking' AND a.entity_id = b.booking_id
            AND a.action = 'BOOKING_CANCELLED_FOR_NO_ROOM'
        ) THEN 'HOTEL_CANCELLED'
        WHEN b.status = 'CANCELLED' THEN 'CANCELLATION_FEE'
        ELSE 'NO_SHOW' END AS type
    FROM comm c
    JOIN booking b ON b.booking_id = c.booking_id
    LEFT JOIN booking_dispute d ON d.booking_id = b.booking_id
    UNION ALL
    SELECT b.booking_id, b.cancelled_at, 0, 'CANCELLATION_FEE'
    FROM booking b JOIN invoice i ON i.booking_id = b.booking_id
    WHERE b.hotel_id = ${hotelId}::uuid AND b.status = 'CANCELLED' AND b.cancelled_at IS NOT NULL
      AND i.payment_status IN ('PAID', 'PARTIALLY_REFUNDED')
      AND NOT EXISTS (SELECT 1 FROM comm WHERE comm.booking_id = b.booking_id)
  )`;

/**
 * The discount amounts written when bookings were made. The JSON is only read inside CASE on the action: Postgres may
 * test the WHERE terms in any order, and a row of another action is not bound to hold JSON.
 */
const applied = Prisma.sql`
  applied AS (
    SELECT CASE WHEN a.action = 'BOOKING_DISCOUNT_APPLIED' THEN a.new_value::jsonb ->> 'bookingId' END AS booking_id,
      CASE WHEN a.action = 'BOOKING_DISCOUNT_APPLIED' THEN (a.new_value::jsonb ->> 'amount')::numeric END AS amount
    FROM audit_log a
    WHERE a.action = 'BOOKING_DISCOUNT_APPLIED'
  )`;

/** The columns of `BookingColumns`, for the booking aliased `b`. */
const bookingColumns = Prisma.sql`
  b.booking_id AS "bookingId", b.status::text AS status, i.invoice_number AS code, b.guest_name AS "guestName",
  b.check_in_date::text AS "checkInDate", b.check_out_date::text AS "checkOutDate", items.room_types AS "roomTypes",
  b.commission_rate AS "commissionRate", i.subtotal, i.discount_amount AS "discountAmount",
  i.total_amount AS "totalAmount", items.room_subtotal AS "roomSubtotal",
  (pp.promotion_id IS NOT NULL) AS "hasPromotion",
  (pp.promotion_id IS NOT NULL AND pp.hotel_id IS NULL) AS "platformWide",
  (SELECT sum(ap.amount) FROM applied ap WHERE ap.booking_id = b.booking_id::text) AS "discountApplied",
  ${BOOKING_PLATFORM_DISCOUNT} AS "platformApplied",
  (SELECT coalesce(sum(ao.amount), 0) FROM booking_add_on ao
    WHERE ao.booking_id = b.booking_id AND ao.payment = 'FRONT_DESK') AS "frontDeskAddOns"`;

/** The joins `bookingColumns` needs; `b` must be joined before. */
const bookingJoins = Prisma.sql`
  JOIN invoice i ON i.booking_id = b.booking_id
  -- The booking's campaign, also after a cancellation gave the code back.
  LEFT JOIN promotion pp ON pp.promotion_id = ${BOOKING_CAMPAIGN}
  JOIN LATERAL (
    SELECT array_agg(DISTINCT rt.name ORDER BY rt.name) AS room_types,
      coalesce(sum(bi.subtotal), 0) AS room_subtotal
    FROM booking_item bi JOIN room_type rt ON rt.room_type_id = bi.room_type_id
    WHERE bi.booking_id = b.booking_id
  ) items ON true`;

/**
 * The partner's revenue statement (docs/api/partner-dashboard.md §4.9, money-rules §5.6): every figure comes from what
 * was fixed on the booking and invoice and from the hotel wallet ledger, never recomputed from today's prices or rate.
 * Hotel access was checked by `HotelAccessRequired`.
 */
@Injectable()
export class RevenueService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async revenue(
    hotelId: string,
    query: HotelRevenueQuery,
    now = new Date(),
  ): Promise<HotelRevenue> {
    const period = resolvePeriod(query, todayInVietnam(now));
    const previous = previousPeriod(period);
    const granularity =
      query.granularity ?? defaultGranularity(period.from, period.to);
    const [lines, upcoming] = await Promise.all([
      this.recognizedLines(hotelId, previous.from, period.to),
      this.upcomingLines(hotelId),
    ]);
    const inPeriod = (p: StatsPeriod) => (l: Line) =>
      l.on !== null && l.on >= p.from && l.on <= p.to;
    const cur = lines.filter(inPeriod(period));
    const prev = lines.filter(inPeriod(previous));
    const recognized = (ls: Line[]) =>
      ls.filter((l) => l.out.recognitionType !== 'ADJUSTMENT');

    const pair = (f: (ls: Line[]) => Dec) => metric(n(f(cur)), n(f(prev)));
    // On what the hotel kept: a cancellation pays commission on its fee, not on what went back to the guest. A
    // cancellation for no room kept nothing and pays the commission of a stay, so it is left out of the rate.
    const commissionRate = (ls: Line[]) => {
      const kept = ls.filter(
        (l) => l.out.recognitionType !== 'HOTEL_CANCELLED',
      );
      return ratio(
        sum(kept, (l) => l.commission),
        sum(recognized(kept), (l) => l.paid.minus(l.refunded)),
        1,
        100,
      );
    };

    const settlementOf = (
      status: 'SETTLED' | 'HOLDING' | 'DISPUTE_HOLD' | null,
    ) => {
      const ls = recognized(cur).filter(
        (l) => (l.out.settlement?.status ?? null) === status,
      );
      return { bookings: ls.length, amount: n(sum(ls, (l) => l.net)) };
    };
    const holding = recognized(cur)
      .map((l) => l.out.settlement)
      .filter((s) => s?.status === 'HOLDING')
      .map((s) => s!.expectedSettledAt!)
      .sort();

    const statementNet = sum(cur, (l) => l.net);
    const ledgerNet = sum(cur, (l) => l.ledgerNet);
    const desk = recognized(cur);
    const pending = upcoming.filter((l) => l.refundPending !== null);

    return {
      generatedAt: now.toISOString(),
      period,
      previous,
      pricesIncludeVat: true,
      statement: {
        roomRevenue: pair((ls) => sum(ls, (l) => l.room)),
        addOnRevenue: pair((ls) => sum(ls, (l) => l.addOns)),
        grossRevenue: pair((ls) => sum(ls, (l) => l.gross)),
        hotelDiscount: pair((ls) => sum(ls, (l) => l.hotelDiscount)),
        platformDiscount: pair((ls) => sum(ls, (l) => l.platformDiscount)),
        pointsRedeemed: pair((ls) => sum(ls, (l) => l.points)),
        amountPaid: pair((ls) => sum(ls, (l) => l.paid)),
        refunded: pair((ls) => sum(recognized(ls), (l) => l.refunded)),
        commission: pair((ls) => sum(ls, (l) => l.commission)),
        adjustments: pair((ls) => sum(ls, (l) => l.adjustment)),
        netRevenue: pair((ls) => sum(ls, (l) => l.net)),
        effectiveCommissionRate: rateMetric(
          commissionRate(cur),
          commissionRate(prev),
        ),
      },
      byRecognitionType: RECOGNITION_TYPES.map((type) => {
        const ls = cur.filter((l) => l.out.recognitionType === type);
        return {
          type,
          bookings: ls.length,
          amountPaid: n(sum(ls, (l) => l.paid)),
          refunded: n(sum(ls, (l) => l.refunded)),
          commission: n(sum(ls, (l) => l.commission)),
          netRevenue: n(sum(ls, (l) => l.net)),
        };
      }),
      upcoming: {
        bookings: upcoming.length,
        amountPaid: n(sum(upcoming, (l) => l.paid)),
        refunded: n(sum(upcoming, (l) => l.refunded)),
        expectedCommission: n(sum(upcoming, (l) => l.commission)),
        expectedNetRevenue: n(sum(upcoming, (l) => l.net)),
        refundPending: {
          bookings: pending.length,
          amount: n(pending.reduce((s, l) => s.plus(l.refundPending!), ZERO)),
        },
      },
      settlement: {
        settled: settlementOf('SETTLED'),
        holding: {
          ...settlementOf('HOLDING'),
          nextSettlementAt: holding[0] ?? null,
        },
        disputeHold: settlementOf('DISPUTE_HOLD'),
        nothingToSettle: settlementOf(null),
      },
      reconciliation: {
        statementNet: n(statementNet),
        ledgerNet: n(ledgerNet),
        difference: n(statementNet.minus(ledgerNet)),
      },
      frontDesk: {
        lateCheckoutFees: {
          count: desk.filter((l) => l.lateFee.gt(0)).length,
          amount: n(sum(desk, (l) => l.lateFee)),
        },
        addOns: {
          count: desk.filter((l) => l.deskAddOns.gt(0)).length,
          amount: n(sum(desk, (l) => l.deskAddOns)),
        },
      },
      granularity,
      series: bucketsOf(period, granularity).map((b) => {
        const ls = cur.filter((l) => l.on! >= b.start && l.on! <= b.end);
        return {
          periodStart: b.start,
          days: b.days,
          bookings: recognized(ls).length,
          grossRevenue: n(sum(ls, (l) => l.gross)),
          refunded: n(sum(recognized(ls), (l) => l.refunded)),
          commission: n(sum(ls, (l) => l.commission)),
          adjustments: n(sum(ls, (l) => l.adjustment)),
          netRevenue: n(sum(ls, (l) => l.net)),
        };
      }),
    };
  }

  async lines(
    hotelId: string,
    query: HotelRevenueLineQuery,
    now = new Date(),
  ): Promise<Paginated<RevenueLine, { totals: RevenueTotals }>> {
    const upcoming = query.scope === 'UPCOMING';
    const period = resolvePeriod(query, todayInVietnam(now));
    const all = upcoming
      ? await this.upcomingLines(hotelId)
      : await this.recognizedLines(hotelId, period.from, period.to);

    const search = query.search ? placeKey(query.search) : null;
    const code = query.search?.trim().toUpperCase() ?? null;
    // A phone number reads the booking's contact phone and the customer's account phone, this hotel only.
    const phone = phoneQuery(query.search);
    const byPhone = phone
      ? new Set(await bookingIdsByPhone(this.prisma, phone, hotelId))
      : null;
    const matching = all.filter(
      ({ out }) =>
        (!query.recognitionType ||
          (out.recognitionType !== null &&
            query.recognitionType.includes(out.recognitionType))) &&
        (!query.settlement ||
          (out.settlement !== null &&
            query.settlement.includes(out.settlement.status))) &&
        (!search ||
          placeKey(out.guestName).includes(search) ||
          out.booking.code.toUpperCase().includes(code!) ||
          byPhone?.has(out.booking.id)),
    );

    const by = {
      // Upcoming lines are not recognised yet: the soonest check-out first.
      'recognizedOn-desc': upcoming
        ? (a: Line, b: Line) =>
            a.out.checkOutDate.localeCompare(b.out.checkOutDate)
        : (a: Line, b: Line) => b.on!.localeCompare(a.on!),
      'netRevenue-desc': (a: Line, b: Line) => b.net.comparedTo(a.net),
      'amountPaid-desc': (a: Line, b: Line) => b.paid.comparedTo(a.paid),
    }[query.sort];
    matching.sort(
      (a, b) =>
        by(a, b) ||
        a.out.booking.code.localeCompare(b.out.booking.code) ||
        // A booking recognised and adjusted on the same day: the recognition first.
        Number(a.out.recognitionType === 'ADJUSTMENT') -
          Number(b.out.recognitionType === 'ADJUSTMENT'),
    );

    const start = (query.page - 1) * query.pageSize;
    const money = (f: (l: Line) => Dec) => n(sum(matching, f));
    return Paginated.of(
      matching.slice(start, start + query.pageSize).map((l) => l.out),
      { page: query.page, pageSize: query.pageSize, total: matching.length },
      {
        totals: {
          lines: matching.length,
          roomRevenue: money((l) => l.room),
          addOnRevenue: money((l) => l.addOns),
          grossRevenue: money((l) => l.gross),
          hotelDiscount: money((l) => l.hotelDiscount),
          platformDiscount: money((l) => l.platformDiscount),
          pointsRedeemed: money((l) => l.points),
          amountPaid: money((l) => l.paid),
          refunded: money((l) => l.refunded),
          commission: money((l) => l.commission),
          netRevenue: money((l) => l.net),
          frontDesk: {
            lateCheckoutFee: money((l) => l.lateFee),
            addOns: money((l) => l.deskAddOns),
          },
        },
      },
    );
  }

  /** Every line of the period, oldest first (an adjustment after the recognition of the same day): the export. */
  async periodLines(
    hotelId: string,
    from: string,
    to: string,
  ): Promise<RevenueLine[]> {
    const lines = await this.recognizedLines(hotelId, from, to);
    return lines
      .sort(
        (a, b) =>
          a.on!.localeCompare(b.on!) ||
          a.out.booking.code.localeCompare(b.out.booking.code) ||
          Number(a.out.recognitionType === 'ADJUSTMENT') -
            Number(b.out.recognitionType === 'ADJUSTMENT'),
      )
      .map((l) => l.out);
  }

  /** Lines recognised or adjusted from `from` to `to` (Vietnam dates, both included). */
  async recognizedLines(
    hotelId: string,
    from: string,
    to: string,
  ): Promise<Line[]> {
    const start = vietnamDateTime(from, '00:00');
    const end = vietnamDateTime(addDays(to, 1), '00:00');
    const [recognized, adjustments] = await Promise.all([
      this.prisma.$queryRaw<RecognizedRow[]>`
        WITH ${recognitions(hotelId)},
        due AS (
          SELECT * FROM rec WHERE recognized_at >= ${start} AND recognized_at < ${end}
        ),
        led AS (
          SELECT wt.booking_id,
            sum(wt.amount) FILTER (WHERE wt.type = 'BOOKING_PAYMENT') AS payment,
            -sum(wt.amount) FILTER (WHERE wt.type = 'REFUND' AND wt.idempotency_key NOT LIKE 'dispute:%') AS refunded_plain,
            -sum(wt.amount) FILTER (WHERE wt.type = 'REFUND' AND wt.idempotency_key LIKE 'dispute:%') AS refunded_dispute,
            sum(wt.amount) FILTER (WHERE ${EARNINGS}) AS earnings,
            min(wt.created_at) FILTER (WHERE wt.type = 'SETTLEMENT') AS settled_at
          FROM wallet_transaction wt JOIN hw ON hw.wallet_id = wt.wallet_id
          WHERE wt.booking_id IN (SELECT booking_id FROM due)
          GROUP BY wt.booking_id
        ),
        ${applied}
        SELECT ${bookingColumns},
          r.type, r.recognized_at AS "recognizedAt", r.commission,
          l.payment, l.refunded_plain AS "refundedPlain", l.refunded_dispute AS "refundedDispute",
          l.earnings, l.settled_at AS "settledAt",
          d.dispute_id AS "disputeId", d.status::text AS "disputeStatus", d.resolved_at AS "disputeResolvedAt",
          late.fee AS "lateCheckoutFee"
        FROM due r
        JOIN booking b ON b.booking_id = r.booking_id
        ${bookingJoins}
        LEFT JOIN led l ON l.booking_id = b.booking_id
        LEFT JOIN booking_dispute d ON d.booking_id = b.booking_id
        -- What the desk collected for a late check-out, after a reduction by staff (money-rules §5.5).
        LEFT JOIN LATERAL (
          SELECT CASE WHEN a.action = 'BOOKING_CHECKED_OUT'
            THEN (a.new_value::jsonb -> 'lateFee' ->> 'fee')::numeric END AS fee
          FROM audit_log a
          WHERE a.entity_type = 'booking' AND a.entity_id = b.booking_id AND a.action = 'BOOKING_CHECKED_OUT'
          ORDER BY a.created_at DESC
          LIMIT 1
        ) late ON true`,
      this.prisma.$queryRaw<AdjustmentRow[]>`
        WITH ${recognitions(hotelId)}, ${applied}
        SELECT ${bookingColumns},
          r.type, r.recognized_at AS "recognizedAt", d.dispute_id AS "disputeId", d.resolved_at AS "resolvedAt",
          (SELECT -sum(wt.amount) FROM wallet_transaction wt JOIN hw ON hw.wallet_id = wt.wallet_id
            WHERE wt.booking_id = r.booking_id AND wt.type = 'REFUND' AND wt.idempotency_key LIKE 'dispute:%'
          ) AS amount
        FROM rec r
        JOIN booking_dispute d ON d.booking_id = r.booking_id
        JOIN booking b ON b.booking_id = r.booking_id
        ${bookingJoins}
        WHERE d.resolved_at > r.recognized_at AND d.resolved_at >= ${start} AND d.resolved_at < ${end}`,
    ]);

    const holdDays = this.config.get('WALLET_HOLD_DAYS', { infer: true });
    return [
      ...recognized.map((r) => this.recognizedLine(r, holdDays)),
      ...adjustments
        .filter((r) => dec(r.amount).gt(0))
        .map((r) => this.adjustmentLine(r)),
    ];
  }

  /** Paid bookings not recognised yet: CONFIRMED or CHECKED_IN, whatever their dates. */
  async upcomingLines(hotelId: string): Promise<Line[]> {
    const rows = await this.prisma.$queryRaw<UpcomingRow[]>`
      WITH hw AS (SELECT wallet_id FROM wallet WHERE hotel_id = ${hotelId}::uuid),
      ${applied}
      SELECT ${bookingColumns},
        i.payment_status::text AS "paymentStatus",
        coalesce(v.discount_type, pp.discount_type)::text AS "discountType",
        coalesce(v.discount_value, pp.discount_value) AS "discountValue",
        v.max_discount AS "maxDiscount",
        (SELECT -sum(wt.amount) FROM wallet_transaction wt JOIN hw ON hw.wallet_id = wt.wallet_id
          WHERE wt.booking_id = b.booking_id AND wt.type = 'REFUND') AS refunded,
        cr.refund AS "pendingRefund"
      FROM booking b
      ${bookingJoins}
      LEFT JOIN voucher v ON v.voucher_id = b.voucher_id
      -- The refund fixed when the customer cancelled (money-rules §7.1): the latest request.
      LEFT JOIN LATERAL (
        SELECT CASE WHEN a.action = 'BOOKING_CANCEL_REQUESTED'
          THEN (a.new_value::jsonb ->> 'refund')::numeric END AS refund
        FROM audit_log a
        WHERE a.entity_type = 'booking' AND a.entity_id = b.booking_id AND a.action = 'BOOKING_CANCEL_REQUESTED'
        ORDER BY a.created_at DESC
        LIMIT 1
      ) cr ON true
      WHERE b.hotel_id = ${hotelId}::uuid AND b.status IN ('CONFIRMED', 'CHECKED_IN')`;
    return rows.map((r) => this.upcomingLine(r));
  }

  private recognizedLine(r: RecognizedRow, holdDays: number): Line {
    // A dispute decided by the recognition (during the stay, or the cancellation it caused) is part of it; one
    // decided later is an adjustment of its own period.
    const disputeBefore =
      r.disputeResolvedAt !== null && r.disputeResolvedAt <= r.recognizedAt;
    const refunded = dec(r.refundedPlain).plus(
      disputeBefore ? dec(r.refundedDispute) : ZERO,
    );
    const base = moneyOf(r);
    const net = base.paid.minus(refunded).minus(r.commission);
    // The settlement job moves what the booking still holds in the ledger, later disputes included: with nothing
    // left (a dispute gave it all back) it never runs.
    const toSettle = dec(r.earnings).gt(0);

    let settlement: RevenueLine['settlement'] = null;
    if (r.settledAt) {
      settlement = {
        status: 'SETTLED',
        settledAt: r.settledAt.toISOString(),
        expectedSettledAt: null,
        disputeId: null,
      };
    } else if (toSettle && r.disputeStatus === 'OPEN') {
      settlement = {
        status: 'DISPUTE_HOLD',
        settledAt: null,
        expectedSettledAt: null,
        disputeId: r.disputeId,
      };
    } else if (toSettle) {
      settlement = {
        status: 'HOLDING',
        settledAt: null,
        expectedSettledAt: new Date(
          r.recognizedAt.getTime() + holdDays * DAY,
        ).toISOString(),
        disputeId: null,
      };
    }

    const on = todayInVietnam(r.recognizedAt);
    const lateFee = dec(r.lateCheckoutFee);
    return {
      ...base,
      on,
      adjustment: ZERO,
      // The ledger without the dispute refunds that belong to a later period.
      ledgerNet: dec(r.earnings).plus(
        disputeBefore ? ZERO : dec(r.refundedDispute),
      ),
      refunded,
      commission: r.commission,
      net,
      lateFee,
      refundPending: null,
      out: {
        ...this.lineHead(r),
        recognitionType: r.type,
        recognizedOn: on,
        ...moneyOut(base, refunded, r.commission, net),
        settlement,
        adjusts: null,
        frontDesk: {
          lateCheckoutFee: n(lateFee),
          addOns: n(base.deskAddOns),
        },
      },
    };
  }

  private adjustmentLine(r: AdjustmentRow): Line {
    const amount = dec(r.amount);
    const on = todayInVietnam(r.resolvedAt);
    const zero = {
      room: ZERO,
      addOns: ZERO,
      gross: ZERO,
      hotelDiscount: ZERO,
      platformDiscount: ZERO,
      points: ZERO,
      paid: ZERO,
      deskAddOns: ZERO,
    };
    const net = amount.negated();
    return {
      ...zero,
      on,
      adjustment: net,
      ledgerNet: net,
      refunded: amount,
      commission: ZERO,
      net,
      lateFee: ZERO,
      refundPending: null,
      out: {
        ...this.lineHead(r),
        recognitionType: 'ADJUSTMENT',
        recognizedOn: on,
        ...moneyOut(zero, amount, ZERO, net),
        settlement: null,
        adjusts: {
          recognitionType: r.type,
          recognizedOn: todayInVietnam(r.recognizedAt),
          disputeId: r.disputeId,
        },
        frontDesk: { lateCheckoutFee: 0, addOns: 0 },
      },
    };
  }

  private upcomingLine(r: UpcomingRow): Line {
    const base = moneyOf(r);
    const refunded = dec(r.refunded);
    // What check-out will charge, by the same function (money-rules §5.4).
    const commission = commissionAfterPlatformDiscount(
      r.totalAmount,
      r.commissionRate,
      r.platformApplied ??
        platformDiscountOf({
          roomSubtotal: r.roomSubtotal,
          terms:
            r.platformWide && r.discountType && r.discountValue
              ? {
                  discountType: r.discountType,
                  discountValue: r.discountValue,
                  maxDiscount: r.maxDiscount,
                }
              : null,
        }),
    );
    const net = base.paid.minus(refunded).minus(commission);
    return {
      ...base,
      on: null,
      adjustment: ZERO,
      ledgerNet: ZERO,
      refunded,
      commission,
      net,
      lateFee: ZERO,
      refundPending:
        r.paymentStatus === 'REFUND_PENDING' ? dec(r.pendingRefund) : null,
      out: {
        ...this.lineHead(r),
        recognitionType: null,
        recognizedOn: null,
        ...moneyOut(base, refunded, commission, net),
        settlement: null,
        adjusts: null,
        frontDesk: { lateCheckoutFee: 0, addOns: n(base.deskAddOns) },
      },
    };
  }

  private lineHead(r: BookingColumns) {
    return {
      booking: { id: r.bookingId, code: r.code, status: r.status },
      guestName: r.guestName,
      roomTypes: r.roomTypes,
      checkInDate: r.checkInDate,
      checkOutDate: r.checkOutDate,
      commissionRate: n(r.commissionRate),
    };
  }
}

/**
 * The fixed money of a booking (money-rules §2.1). `discount_amount` holds the promotion, the voucher and the points
 * together: the discounts are the `BOOKING_DISCOUNT_APPLIED` amount, the points the rest - the split the booking
 * screen and the platform figures use. The platform's part is the one kept with the booking (a StayReco voucher);
 * on a booking made before that was kept, a platform campaign's discount is the platform's, any other the hotel's.
 */
function moneyOf(r: BookingColumns) {
  const deducted = r.discountAmount;
  const discount = !r.hasPromotion
    ? ZERO
    : r.discountApplied === null
      ? deducted
      : Prisma.Decimal.min(r.discountApplied, deducted);
  const platformDiscount =
    r.platformApplied !== null
      ? Prisma.Decimal.min(r.platformApplied, discount)
      : r.platformWide
        ? discount
        : ZERO;
  return {
    room: r.roomSubtotal,
    addOns: r.subtotal.minus(r.roomSubtotal),
    gross: r.subtotal,
    hotelDiscount: discount.minus(platformDiscount),
    platformDiscount,
    points: deducted.minus(discount),
    paid: r.totalAmount,
    deskAddOns: r.frontDeskAddOns,
  };
}

function moneyOut(
  m: ReturnType<typeof moneyOf>,
  refunded: Dec,
  commission: Dec,
  net: Dec,
) {
  return {
    roomRevenue: n(m.room),
    addOnRevenue: n(m.addOns),
    grossRevenue: n(m.gross),
    hotelDiscount: n(m.hotelDiscount),
    platformDiscount: n(m.platformDiscount),
    pointsRedeemed: n(m.points),
    amountPaid: n(m.paid),
    refunded: n(refunded),
    commission: n(commission),
    netRevenue: n(net),
  };
}
