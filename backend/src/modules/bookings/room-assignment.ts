import type { Prisma } from '../../generated/prisma/client';

/** What decides whether a room type is an upgrade of another: its base price and its maximum occupancy. */
export interface TypeClass {
  roomTypeId: string;
  maxOccupancy: number;
  /** The BASE rule's price per night; null when the type has none (not sellable, never an upgrade). */
  basePrice: Prisma.Decimal | null;
}

/**
 * The room types each booked type may be upgraded to for free at check-in (decision 06/12): another type of the hotel
 * whose base price and maximum occupancy are both not below the booked type's, so the guest is never moved down and
 * the room still fits them. The relation is transitive, which `assignRooms` relies on.
 */
export function upgradesOf(
  booked: string[],
  types: TypeClass[],
): Map<string, Set<string>> {
  const byId = new Map(types.map((t) => [t.roomTypeId, t]));
  return new Map(
    booked.map((id) => {
      const own = byId.get(id);
      const ups = types.filter(
        (t) =>
          own?.basePrice &&
          t.roomTypeId !== id &&
          t.basePrice?.gte(own.basePrice) &&
          t.maxOccupancy >= own.maxOccupancy,
      );
      return [id, new Set(ups.map((t) => t.roomTypeId))];
    }),
  );
}

/**
 * Keeps the upgrades of the booked types that are short of rooms only (decision 13/12): a free upgrade is for a guest
 * the hotel cannot give a room of the booked type (a room locked for a breakdown, a room sold twice), not a favour.
 * `usable` are the rooms of the booked types the stay could get: AVAILABLE, or CLEANING (cleaned, it is given).
 */
export function upgradesWhenShort(
  upgrades: Map<string, Set<string>>,
  items: { roomTypeId: string; numRooms: number }[],
  usable: { roomTypeId: string }[],
): Map<string, Set<string>> {
  return new Map(
    [...upgrades].map(([typeId, ups]) => {
      const need = items
        .filter((i) => i.roomTypeId === typeId)
        .reduce((n, i) => n + i.numRooms, 0);
      const have = usable.filter((r) => r.roomTypeId === typeId).length;
      return [typeId, have < need ? ups : new Set<string>()];
    }),
  );
}

/**
 * Which booking item each chosen room goes to: every item gets as many rooms as it booked (BR-10), of its own type
 * first, then of a type it may be upgraded to. Giving rooms to their own type first never blocks a solution, since a
 * room good enough for an item's upgrade is good enough for any item that type upgrades (the relation is transitive);
 * the rest is a bipartite matching. Resolves to room id → item index, or null when the rooms do not cover the items.
 */
export function assignRooms(
  items: { roomTypeId: string; numRooms: number }[],
  rooms: { id: string; roomTypeId: string }[],
  upgrades: Map<string, Set<string>>,
): Map<string, number> | null {
  if (rooms.length !== items.reduce((n, i) => n + i.numRooms, 0)) return null;
  const assigned = new Map<string, number>();
  const need = items.map((i) => i.numRooms);
  for (const room of rooms) {
    const item = items.findIndex(
      (i, idx) => i.roomTypeId === room.roomTypeId && need[idx] > 0,
    );
    if (item >= 0) {
      assigned.set(room.id, item);
      need[item]--;
    }
  }

  // One slot per room still owed; each left-over room is matched to a slot it may fill (Kuhn's algorithm).
  const slots = need.flatMap((n, item) => Array<number>(n).fill(item));
  const left = rooms.filter((r) => !assigned.has(r.id));
  const slotRoom = new Array<number>(slots.length).fill(-1);
  const fits = (room: number, slot: number) =>
    upgrades.get(items[slots[slot]].roomTypeId)?.has(left[room].roomTypeId) ??
    false;
  const augment = (room: number, seen: boolean[]): boolean => {
    for (let s = 0; s < slots.length; s++) {
      if (seen[s] || !fits(room, s)) continue;
      seen[s] = true;
      if (slotRoom[s] < 0 || augment(slotRoom[s], seen)) {
        slotRoom[s] = room;
        return true;
      }
    }
    return false;
  };
  for (let r = 0; r < left.length; r++) {
    if (!augment(r, new Array<boolean>(slots.length).fill(false))) return null;
  }
  slotRoom.forEach((r, s) => assigned.set(left[r].id, slots[s]));
  return assigned;
}
