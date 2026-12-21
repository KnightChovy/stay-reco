import { DuplicateMatch, type PossibleDuplicate } from '@stayreco/shared';
import type { Prisma } from '../../generated/prisma/client';
import { addressKey } from '../hotels/hotel-duplicate';

export const TAX_CODE_KEY = 'legal.taxCode';
export const REPRESENTATIVE_ID_KEY = 'legal.representativeIdNumber';

/** At most this many hotels are listed; the closest matches come first. */
export const MAX_POSSIBLE_DUPLICATES = 20;

const MATCH_ORDER: DuplicateMatch[] = [
  DuplicateMatch.ADDRESS,
  DuplicateMatch.TAX_CODE,
  DuplicateMatch.REPRESENTATIVE_ID,
];

/** The hotel under review: its partner, its place, and the legal answers of the request (absent before answering). */
export type DuplicateSubject = {
  partnerId: string;
  address: string;
  city: string;
  taxCode?: string;
  representativeIdNumber?: string;
};

/**
 * Hotels of other partners that share the address and city, or a tax code or representative ID number given in one
 * of their submitted requests (drafts are not counted). Hotels of the same partner are left out: a company with
 * several properties shares its tax code, and its own duplicates are refused when created (`HOTEL_DUPLICATE`).
 * Tax codes and ID numbers are compared as stored: the wizard only accepts one way of writing each.
 */
export async function findPossibleDuplicates(
  db: Prisma.TransactionClient,
  subject: DuplicateSubject,
): Promise<PossibleDuplicate[]> {
  const others = { hotelPartnerId: { not: subject.partnerId } };
  const legal = [
    { key: TAX_CODE_KEY, value: subject.taxCode },
    { key: REPRESENTATIVE_ID_KEY, value: subject.representativeIdNumber },
  ].filter((l): l is { key: string; value: string } => !!l.value);

  const [places, legalRows] = await Promise.all([
    db.hotel.findMany({
      where: others,
      select: { hotelId: true, address: true, city: true },
    }),
    legal.length
      ? db.hotelProperties.findMany({
          where: {
            verificationRequestId: { not: null },
            hotel: others,
            OR: legal.map((l) => ({
              propertyKey: l.key,
              propertyValue: l.value,
            })),
          },
          select: { hotelId: true, propertyKey: true },
        })
      : [],
  ]);

  const matches = new Map<string, Set<DuplicateMatch>>();
  const add = (hotelId: string, match: DuplicateMatch) =>
    matches.set(hotelId, (matches.get(hotelId) ?? new Set()).add(match));
  const key = addressKey(subject);
  for (const p of places) {
    if (addressKey(p) === key) add(p.hotelId, DuplicateMatch.ADDRESS);
  }
  for (const r of legalRows) {
    add(
      r.hotelId,
      r.propertyKey === TAX_CODE_KEY
        ? DuplicateMatch.TAX_CODE
        : DuplicateMatch.REPRESENTATIVE_ID,
    );
  }
  if (!matches.size) return [];

  const hotels = await db.hotel.findMany({
    where: { hotelId: { in: [...matches.keys()] } },
    select: {
      hotelId: true,
      name: true,
      address: true,
      city: true,
      status: true,
      hotelPartner: { select: { partnerName: true } },
    },
  });
  return hotels
    .map((h) => ({
      hotelId: h.hotelId,
      hotelName: h.name,
      address: h.address,
      city: h.city,
      status: h.status,
      partnerName: h.hotelPartner.partnerName,
      matchedOn: MATCH_ORDER.filter((m) => matches.get(h.hotelId)!.has(m)),
    }))
    .sort(
      (a, b) =>
        b.matchedOn.length - a.matchedOn.length ||
        a.hotelName.localeCompare(b.hotelName, 'vi'),
    )
    .slice(0, MAX_POSSIBLE_DUPLICATES);
}
