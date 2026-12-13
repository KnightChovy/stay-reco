import { Injectable } from '@nestjs/common';
import type {
  ActionItem,
  ActionItemList,
  ActionItemSeverity,
  ActionItemType,
} from '@stayreco/shared';
import { ACTION_ITEM_TYPES, SETUP_STEPS } from '@stayreco/shared';
import {
  fromCalendarDate,
  toCalendarDate,
  todayInVietnam,
  vietnamDateTime,
} from '../../common/http/calendar-date';
import type { HotelAccess } from '../../common/hotel-access/hotel-access.service';
import { PrismaService } from '../../prisma/prisma.service';
import { pendingChangeRequests } from '../bookings/booking-history';
import { fromTime, POLICY_PREFIX } from '../hotels/hotel.mapper';
import { DEFAULT_CHECK_OUT_TIME } from '../stays/offer';
import { StatsService } from './stats.service';

const DAY_MS = 86_400_000;
/** Rooms locked longer than this are flagged. */
const LOCKED_DAYS = 7;
/** Invitations not accepted after this many days are flagged. */
const INVITE_DAYS = 3;
/** Days ahead scanned for closed or nearly full dates. */
const AHEAD_DAYS = 30;
/** Forecast occupancy from which a date is "high demand". */
const HIGH_DEMAND = 90;

const SEVERITY: Record<ActionItemType, ActionItemSeverity> = {
  VERIFICATION_NEEDS_REVISION: 'CRITICAL',
  OVERDUE_CHECKOUTS: 'CRITICAL',
  // CRITICAL once one of the guests is past the check-out time (set on the item).
  DEPARTURES_NEEDED_FOR_ARRIVALS: 'WARNING',
  BOOKINGS_SHORT_OF_ROOMS: 'CRITICAL',
  REFUND_REQUESTS_PENDING: 'WARNING',
  CHANGE_REQUESTS_PENDING: 'WARNING',
  SETUP_INCOMPLETE: 'WARNING',
  ROOMS_LOCKED_LONG: 'WARNING',
  NO_AVAILABILITY_DATES: 'WARNING',
  STAFF_INVITES_PENDING: 'INFO',
  VERIFICATION_PENDING: 'INFO',
  HIGH_DEMAND_DATES: 'INFO',
};

/** The severity comes from `SEVERITY` unless the item sets its own. */
type Item = Omit<ActionItem, 'severity'> & { severity?: ActionItemSeverity };

/**
 * "Việc cần làm" (docs/api/partner-dashboard.md §4.1): one item per type with a count, ordered as `ACTION_ITEM_TYPES`
 * (which follows the severities). Staff only get the types of their permission groups: overdue check-outs, departures
 * needed for arrivals and bookings short of rooms for `FRONT_DESK`, refund requests for `REFUND`, change requests for `BOOKING`.
 */
@Injectable()
export class ActionItemsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stats: StatsService,
  ) {}

  async list(access: HotelAccess, now = new Date()): Promise<ActionItemList> {
    const { hotelId } = access;
    const owner = access.role === 'OWNER';
    const checks: Promise<Item[]>[] = [];
    if (owner || access.permissions.includes('FRONT_DESK')) {
      checks.push(
        this.overdueCheckouts(hotelId, now),
        this.departuresForArrivals(hotelId, now),
        this.shortOfRooms(hotelId, now),
      );
    }
    if (owner || access.permissions.includes('REFUND')) {
      checks.push(this.refundRequests(hotelId));
    }
    if (owner || access.permissions.includes('BOOKING')) {
      checks.push(this.changeRequests(hotelId));
    }
    if (owner) {
      checks.push(
        this.verification(hotelId),
        this.setup(hotelId),
        this.lockedRooms(hotelId, now),
        this.pendingInvites(hotelId, now),
        this.comingDates(hotelId, now),
      );
    }
    const items = (await Promise.all(checks)).flat();
    items.sort(
      (a, b) =>
        ACTION_ITEM_TYPES.indexOf(a.type) - ACTION_ITEM_TYPES.indexOf(b.type),
    );
    return {
      generatedAt: now.toISOString(),
      items: items.map(
        (i) =>
          ({ ...i, severity: i.severity ?? SEVERITY[i.type] }) as ActionItem,
      ),
    };
  }

  /** The latest verification request: sent back or rejected, or still waiting for the manager. */
  private async verification(hotelId: string): Promise<Item[]> {
    const latest = await this.prisma.hotelVerificationRequest.findFirst({
      where: { hotelId },
      orderBy: { createdAt: 'desc' },
      select: { verificationRequestId: true, status: true, createdAt: true },
    });
    if (latest?.status === 'NEEDS_REVISION' || latest?.status === 'REJECTED') {
      return [
        {
          type: 'VERIFICATION_NEEDS_REVISION',
          count: 1,
          params: { requestId: latest.verificationRequestId },
        },
      ];
    }
    if (latest?.status === 'PENDING') {
      return [
        {
          type: 'VERIFICATION_PENDING',
          count: 1,
          params: { submittedAt: latest.createdAt.toISOString() },
        },
      ];
    }
    return [];
  }

  /** Refund requests waiting for the hotel; `oldestAt` is when the oldest one was made. */
  private async refundRequests(hotelId: string): Promise<Item[]> {
    const waiting = await this.prisma.booking.findMany({
      where: {
        hotelId,
        status: 'CONFIRMED',
        invoice: { paymentStatus: 'REFUND_PENDING' },
      },
      select: { bookingId: true },
    });
    if (!waiting.length) return [];
    // A booking may have been cancelled, refused and cancelled again: its pending request is its latest one.
    const requests = await this.prisma.auditLog.groupBy({
      by: ['entityId'],
      where: {
        entityType: 'booking',
        entityId: { in: waiting.map((b) => b.bookingId) },
        action: 'BOOKING_CANCEL_REQUESTED',
      },
      _max: { createdAt: true },
    });
    const times = requests
      .map((r) => r._max.createdAt)
      .filter((at): at is Date => at !== null)
      .map((at) => at.getTime());
    if (!times.length) return [];
    return [
      {
        type: 'REFUND_REQUESTS_PENDING',
        count: waiting.length,
        params: { oldestAt: new Date(Math.min(...times)).toISOString() },
      },
    ];
  }

  /** Guests still in house after the check-out time of their check-out date (12:00 when the hotel has none, O9). */
  private async overdueCheckouts(hotelId: string, now: Date): Promise<Item[]> {
    const staying = await this.prisma.booking.findMany({
      where: {
        hotelId,
        status: 'CHECKED_IN',
        checkOutDate: { lte: fromCalendarDate(todayInVietnam(now)) },
      },
      orderBy: [{ checkOutDate: 'asc' }, { bookingId: 'asc' }],
      select: {
        bookingId: true,
        checkOutDate: true,
        hotel: { select: { checkOutTime: true } },
      },
    });
    const overdue = staying.filter(
      (b) =>
        now >=
        vietnamDateTime(
          toCalendarDate(b.checkOutDate),
          fromTime(b.hotel.checkOutTime) ?? DEFAULT_CHECK_OUT_TIME,
        ),
    );
    return overdue.length
      ? [
          {
            type: 'OVERDUE_CHECKOUTS',
            count: overdue.length,
            params: { bookingIds: overdue.map((b) => b.bookingId) },
          },
        ]
      : [];
  }

  /**
   * Guests to remind to check out on time (decision 2026-12-11): stays still CHECKED_IN whose check-out date is today
   * or past, in a room type where today's arrivals not yet checked in need more rooms than are free or being cleaned.
   * A guest's room type is the one of the room they hold on their last night (an upgrade counts as the new type).
   * WARNING before the hotel's check-out time, CRITICAL once one of these guests is past it. Upgrades for the
   * arrivals are not counted.
   */
  private async departuresForArrivals(
    hotelId: string,
    now: Date,
  ): Promise<Item[]> {
    const today = todayInVietnam(now);
    const rows = await this.prisma.$queryRaw<
      { booking_id: string; room_type_id: string; check_out_date: string }[]
    >`
      WITH departing AS (
        SELECT DISTINCT b.booking_id, r.room_type_id, b.check_out_date
        FROM booking b
        JOIN room_calendars rc ON rc.booking_id = b.booking_id AND rc.date = b.check_out_date - 1
        JOIN room r ON r.room_id = rc.room_id AND r.status = 'OCCUPIED'
        WHERE b.hotel_id = ${hotelId}::uuid AND b.status = 'CHECKED_IN' AND b.check_out_date <= ${today}::date
      ),
      arriving AS (
        SELECT r.room_type_id, count(*) AS rooms
        FROM room_calendars rc
        JOIN room r ON r.room_id = rc.room_id
        JOIN booking b ON b.booking_id = rc.booking_id
        WHERE b.hotel_id = ${hotelId}::uuid AND b.status = 'CONFIRMED'
          AND b.check_in_date = ${today}::date AND rc.date = ${today}::date
        GROUP BY r.room_type_id
      ),
      free AS (
        SELECT r.room_type_id, count(*) AS rooms
        FROM room r JOIN room_type t ON t.room_type_id = r.room_type_id
        WHERE t.hotel_id = ${hotelId}::uuid AND r.status IN ('AVAILABLE', 'CLEANING')
        GROUP BY r.room_type_id
      )
      SELECT d.booking_id, d.room_type_id, d.check_out_date::text AS check_out_date
      FROM departing d
      JOIN arriving a ON a.room_type_id = d.room_type_id
      LEFT JOIN free f ON f.room_type_id = d.room_type_id
      WHERE a.rooms > coalesce(f.rooms, 0)
      ORDER BY d.check_out_date, d.booking_id`;
    if (!rows.length) return [];
    const hotel = await this.prisma.hotel.findUniqueOrThrow({
      where: { hotelId },
      select: { checkOutTime: true },
    });
    const checkOutAt = vietnamDateTime(
      today,
      fromTime(hotel.checkOutTime) ?? DEFAULT_CHECK_OUT_TIME,
    );
    const late = rows.some(
      (r) => r.check_out_date < today || now >= checkOutAt,
    );
    const bookingIds = [...new Set(rows.map((r) => r.booking_id))];
    return [
      {
        type: 'DEPARTURES_NEEDED_FOR_ARRIVALS',
        severity: late ? 'CRITICAL' : 'WARNING',
        count: bookingIds.length,
        params: {
          bookingIds,
          roomTypeIds: [...new Set(rows.map((r) => r.room_type_id))],
        },
      },
    ];
  }

  /**
   * Confirmed bookings left on a locked room on a night from today on when their room type has more stays and holds
   * that night than rooms not locked: a room was locked with `force` (decision 06/12). The item goes once a room of the
   * type is free for them (the room unlocked, another stay cancelled). `dates` are the nights short.
   */
  private async shortOfRooms(hotelId: string, now: Date): Promise<Item[]> {
    const today = todayInVietnam(now);
    const rows = await this.prisma.$queryRaw<
      { booking_id: string; date: string }[]
    >`
      WITH types AS (
        SELECT room_type_id FROM room_type WHERE hotel_id = ${hotelId}::uuid
      ),
      usable AS (
        SELECT r.room_type_id, count(*) AS rooms FROM room r JOIN types USING (room_type_id)
        WHERE r.status <> 'MAINTENANCE' GROUP BY r.room_type_id
      ),
      stays AS (
        SELECT r.room_type_id, rc.date, count(*) AS stays
        FROM room_calendars rc JOIN room r ON r.room_id = rc.room_id JOIN types USING (room_type_id)
        WHERE rc.date >= ${today}::date AND rc.status IN ('BOOKED', 'HELD')
        GROUP BY r.room_type_id, rc.date
      )
      SELECT DISTINCT rc.booking_id, rc.date::text AS date
      FROM stays s
      LEFT JOIN usable u ON u.room_type_id = s.room_type_id
      JOIN room r ON r.room_type_id = s.room_type_id AND r.status = 'MAINTENANCE'
      JOIN room_calendars rc ON rc.room_id = r.room_id AND rc.date = s.date AND rc.status IN ('BOOKED', 'HELD')
      JOIN booking b ON b.booking_id = rc.booking_id AND b.status = 'CONFIRMED'
      WHERE s.stays > coalesce(u.rooms, 0)
      ORDER BY date, rc.booking_id`;
    if (!rows.length) return [];
    const bookingIds = [...new Set(rows.map((r) => r.booking_id))];
    return [
      {
        type: 'BOOKINGS_SHORT_OF_ROOMS',
        count: bookingIds.length,
        params: { bookingIds, dates: [...new Set(rows.map((r) => r.date))] },
      },
    ];
  }

  /** Change requests waiting for the hotel (O11); `oldestAt` is when the oldest one was made. */
  private async changeRequests(hotelId: string): Promise<Item[]> {
    // Oldest first.
    const waiting = await pendingChangeRequests(this.prisma, hotelId);
    return waiting.length
      ? [
          {
            type: 'CHANGE_REQUESTS_PENDING',
            count: waiting.length,
            params: { oldestAt: waiting[0].requestedAt.toISOString() },
          },
        ]
      : [];
  }

  /** A DRAFT hotel's missing onboarding steps, the same as the FE checklist. */
  private async setup(hotelId: string): Promise<Item[]> {
    const hotel = await this.prisma.hotel.findUnique({
      where: { hotelId },
      select: {
        status: true,
        hotelRoomConfig: { select: { hotelId: true } },
        _count: {
          select: {
            hotelAmenities: true,
            hotelImages: true,
            hotelProperties: {
              where: {
                verificationRequestId: null,
                propertyKey: { startsWith: POLICY_PREFIX },
              },
            },
          },
        },
      },
    });
    if (hotel?.status !== 'DRAFT') return [];
    const rooms = await this.prisma.room.count({
      where: { roomType: { hotelId } },
    });
    const done: Record<(typeof SETUP_STEPS)[number], boolean> = {
      AMENITIES: hotel._count.hotelAmenities > 0,
      POLICIES: hotel._count.hotelProperties > 0,
      IMAGES: hotel._count.hotelImages > 0,
      ROOM_CONFIG: hotel.hotelRoomConfig !== null,
      ROOMS: rooms > 0,
    };
    const missing = SETUP_STEPS.filter((step) => !done[step]);
    return missing.length
      ? [
          {
            type: 'SETUP_INCOMPLETE',
            count: missing.length,
            params: { missing },
          },
        ]
      : [];
  }

  /** Rooms in maintenance since the lock recorded in the audit log, or their last change when there is none. */
  private async lockedRooms(hotelId: string, now: Date): Promise<Item[]> {
    const cutoff = new Date(now.getTime() - LOCKED_DAYS * DAY_MS);
    const rows = await this.prisma.$queryRaw<{ room_id: string }[]>`
      SELECT r.room_id FROM room r
      JOIN room_type rt ON rt.room_type_id = r.room_type_id
      WHERE rt.hotel_id = ${hotelId}::uuid AND r.status = 'MAINTENANCE'
        AND coalesce(
          (SELECT max(a.created_at) FROM audit_log a
            WHERE a.action = 'ROOM_LOCKED' AND a.new_value LIKE '%' || r.room_id::text || '%'),
          r.updated_at
        ) < ${cutoff}
      ORDER BY r.room_number`;
    return rows.length
      ? [
          {
            type: 'ROOMS_LOCKED_LONG',
            count: rows.length,
            params: { roomIds: rows.map((r) => r.room_id), days: LOCKED_DAYS },
          },
        ]
      : [];
  }

  private async pendingInvites(hotelId: string, now: Date): Promise<Item[]> {
    const staff = await this.prisma.hotelStaff.findMany({
      where: {
        hotelId,
        userAccount: {
          status: 'INVITED',
          createdAt: { lt: new Date(now.getTime() - INVITE_DAYS * DAY_MS) },
        },
      },
      orderBy: { userAccount: { createdAt: 'asc' } },
      select: { hotelStaffId: true },
    });
    return staff.length
      ? [
          {
            type: 'STAFF_INVITES_PENDING',
            count: staff.length,
            params: { staffIds: staff.map((s) => s.hotelStaffId) },
          },
        ]
      : [];
  }

  /** The next 30 days: dates closed out by blocks, and dates nearly full (forecast §4.5). */
  private async comingDates(hotelId: string, now: Date): Promise<Item[]> {
    const days = await this.stats.forecastDays(
      hotelId,
      todayInVietnam(now),
      AHEAD_DAYS,
      now,
    );
    const items: Item[] = [];
    const closed = days.filter(
      (d) =>
        d.blocked > 0 &&
        d.roomsTotal > 0 &&
        d.booked + d.held + d.blocked >= d.roomsTotal,
    );
    if (closed.length) {
      items.push({
        type: 'NO_AVAILABILITY_DATES',
        count: closed.length,
        params: { dates: closed.map((d) => d.date) },
      });
    }
    const busy = days.filter(
      (d) => d.occupancyRate !== null && d.occupancyRate >= HIGH_DEMAND,
    );
    if (busy.length) {
      items.push({
        type: 'HIGH_DEMAND_DATES',
        count: busy.length,
        params: { firstDate: busy[0].date, threshold: HIGH_DEMAND },
      });
    }
    return items;
  }
}
