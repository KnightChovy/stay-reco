import { ConflictException } from '@nestjs/common';
import { ErrorCode } from '../../common/errors/error-code';
import {
  fromCalendarDate,
  toCalendarDate,
} from '../../common/http/calendar-date';
import type { Prisma } from '../../generated/prisma/client';
import { byRoomNumber } from './rooms.service';

/** A night moved to another room of the type when its room was locked. */
export type MovedNight = { date: string; code: string; toRoom: string };

/** A night no other room of the type could take: the guest has no room until one is free. */
export type ShortNight = { date: string; code: string };

export const lockShortage = (short: ShortNight[]) =>
  new ConflictException({
    code: ErrorCode.ROOM_LOCK_SHORTAGE,
    message:
      'Locking the room leaves booked guests without a room; send force to lock anyway',
    details: short.map((s) => ({
      field: 'force',
      message: `${s.date}: ${s.code} has no other room`,
    })),
  });

/**
 * Moves the nights booked or held on `roomId` from `today` on to other rooms of its type that are not locked and carry
 * no stay or hold that night, so a room locked for maintenance does not leave its guests without a room (decision
 * 06/12). A booking keeps one room for all its nights when one is free on all of them; otherwise each night goes to any
 * free room. A room the hotel closed that night (`BLOCKED`) is taken first and its closure moves to the locked room,
 * so the number of rooms on sale stays what the hotel set, now and after the unlock; an open room is taken next. Nights no room can take stay where they are and
 * are returned as `short`. Run under the room type lock, after the room was locked.
 */
export async function moveNightsOff(
  tx: Prisma.TransactionClient,
  roomId: string,
  roomTypeId: string,
  today: string,
): Promise<{ moved: MovedNight[]; short: ShortNight[] }> {
  const nights = await tx.roomCalendars.findMany({
    where: {
      roomId,
      date: { gte: fromCalendarDate(today) },
      bookingId: { not: null },
      status: { in: ['BOOKED', 'HELD'] },
    },
    orderBy: { date: 'asc' },
    select: {
      roomCalendarId: true,
      date: true,
      bookingId: true,
      booking: { select: { invoice: { select: { invoiceNumber: true } } } },
    },
  });
  if (!nights.length) return { moved: [], short: [] };

  const others = (
    await tx.room.findMany({
      where: {
        roomTypeId,
        roomId: { not: roomId },
        status: { not: 'MAINTENANCE' },
      },
      select: { roomId: true, roomNumber: true },
    })
  ).sort((a, b) => byRoomNumber(a.roomNumber, b.roomNumber));
  const dates = [...new Set(nights.map((n) => toCalendarDate(n.date)))];
  const rows = await tx.roomCalendars.findMany({
    where: {
      roomId: { in: others.map((r) => r.roomId) },
      date: { in: dates.map(fromCalendarDate) },
    },
    select: { roomCalendarId: true, roomId: true, date: true, status: true },
  });
  // What each other room carries on each date: a stay or hold makes it taken, a closure or an empty row does not.
  const rowAt = new Map(
    rows.map((r) => [`${r.roomId}|${toCalendarDate(r.date)}`, r]),
  );
  const taken = (room: string, date: string) => {
    const row = rowAt.get(`${room}|${date}`);
    return row?.status === 'BOOKED' || row?.status === 'HELD';
  };
  const closed = (room: string, date: string) =>
    rowAt.get(`${room}|${date}`)?.status === 'BLOCKED';

  const byBooking = new Map<string, typeof nights>();
  for (const night of nights) {
    byBooking.set(night.bookingId!, [
      ...(byBooking.get(night.bookingId!) ?? []),
      night,
    ]);
  }

  const moved: MovedNight[] = [];
  const short: ShortNight[] = [];
  for (const stay of byBooking.values()) {
    const code = stay[0].booking!.invoice?.invoiceNumber ?? stay[0].bookingId!;
    const stayDates = stay.map((n) => toCalendarDate(n.date));
    const closedNights = (room: string) =>
      stayDates.filter((d) => closed(room, d)).length;
    // One room for the whole stay when possible, the one with the most closed nights first.
    const whole = others
      .filter((r) => stayDates.every((d) => !taken(r.roomId, d)))
      .sort((a, b) => closedNights(b.roomId) - closedNights(a.roomId))[0];
    for (const night of stay) {
      const date = toCalendarDate(night.date);
      const target =
        whole ??
        others.find((r) => closed(r.roomId, date)) ??
        others.find((r) => !taken(r.roomId, date));
      if (!target || taken(target.roomId, date)) {
        short.push({ date, code });
        continue;
      }
      // The target's own row that night (a closure or an empty row) swaps rooms with the moved night: each row keeps
      // its state (room-night state machine), and a closure on the locked room is back in force once it is unlocked.
      // (room, date) is unique and checked row by row, so the target's row is taken out and put back with its id.
      const existing = rowAt.get(`${target.roomId}|${date}`);
      const parked = existing
        ? await tx.roomCalendars.delete({
            where: { roomCalendarId: existing.roomCalendarId },
          })
        : null;
      await tx.roomCalendars.update({
        where: { roomCalendarId: night.roomCalendarId },
        data: { roomId: target.roomId },
      });
      if (parked) {
        await tx.roomCalendars.create({
          data: {
            roomCalendarId: parked.roomCalendarId,
            roomId,
            bookingId: parked.bookingId,
            date: parked.date,
            status: parked.status,
            holdExpiresAt: parked.holdExpiresAt,
            priceOverride: parked.priceOverride,
          },
        });
      }
      rowAt.set(`${target.roomId}|${date}`, {
        roomCalendarId: night.roomCalendarId,
        roomId: target.roomId,
        date: night.date,
        status: 'BOOKED',
      });
      moved.push({ date, code, toRoom: target.roomNumber });
    }
  }
  short.sort(
    (a, b) => a.date.localeCompare(b.date) || a.code.localeCompare(b.code),
  );
  return { moved, short };
}
