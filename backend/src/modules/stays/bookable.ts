import type { Prisma } from '../../generated/prisma/client';
import { basePriceWhere } from '../rooms/room.mapper';

/**
 * Only these hotels are shown to customers and can be booked (BR-01): verified, put on sale by the owner, and the
 * partner not suspended.
 */
export const bookableHotel = {
  status: 'ACTIVE',
  // Put on sale by the owner (2026-12-13): approval alone no longer opens sales.
  isPublished: true,
  hotelPartner: { status: { not: 'SUSPENDED' } },
} satisfies Prisma.HotelWhereInput;

/** A room type without a base price cannot be priced, so it is not sold. */
export const sellableRoomType = {
  prices: { some: basePriceWhere },
} satisfies Prisma.RoomTypeWhereInput;
