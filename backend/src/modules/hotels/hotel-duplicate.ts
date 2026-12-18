import { ConflictException } from '@nestjs/common';
import { ErrorCode } from '../../common/errors/error-code';
import type { Prisma } from '../../generated/prisma/client';

/** The fields that make two hotels of one partner the same place. */
export type HotelPlace = { name: string; address: string; city: string };

/** "Khách sạn  Sông Hàn, Đà Nẵng." → "khach san song han da nang": case, accents, punctuation and spacing ignored. */
const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export const placeKey = (place: HotelPlace) =>
  [place.name, place.address, place.city].map(normalize).join('|');

/** Address and city only: hotels of different partners may carry different names for the same place. */
export const addressKey = (place: Pick<HotelPlace, 'address' | 'city'>) =>
  [place.address, place.city].map(normalize).join('|');

/**
 * Refuses a second hotel of the same partner with the same name, address and city, whatever its status: an inactive
 * hotel is reopened, not created again. `details` carries the existing hotel's id, so an import can be offered over
 * that draft instead. Hotels of other partners are not compared: whoever registered first could otherwise block the
 * real owner. Call after `lockAccount(tx, partnerId)` so two requests at once cannot both pass.
 */
export async function assertNotDuplicate(
  db: Prisma.TransactionClient,
  partnerId: string,
  place: HotelPlace,
  exceptHotelId?: string,
) {
  const hotels = await db.hotel.findMany({
    where: {
      hotelPartnerId: partnerId,
      ...(exceptHotelId && { hotelId: { not: exceptHotelId } }),
    },
    select: { hotelId: true, name: true, address: true, city: true },
  });
  const key = placeKey(place);
  const same = hotels.find((h) => placeKey(h) === key);
  if (!same) return;
  throw new ConflictException({
    code: ErrorCode.HOTEL_DUPLICATE,
    message: 'You already have a hotel with this name and address',
    details: [{ field: 'hotelId', message: same.hotelId }],
  });
}
