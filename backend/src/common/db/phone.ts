import { Prisma } from '../../generated/prisma/client';

/** Anything with `$queryRaw`: the PrismaService or a transaction client. */
type Db = Pick<Prisma.TransactionClient, '$queryRaw'>;

/**
 * Search by phone number (approved 01/12/2026). Phone numbers are stored as typed (`0905 123 456`, `+84905123456`,
 * `090-512-3456`), so a search compares digits only. A search text is a phone search when, without spaces, dashes,
 * dots, brackets and a leading `+`, it is at least 4 digits: the last 4 digits a guest reads out are enough.
 *
 * The country prefix is dropped from the search text (`84...` with 11 or more digits, or the trunk `0` with 9 or
 * more), so `0905123456`, `+84905123456` and `905123456` all look for `905123456`, which every stored form contains.
 * Returns the digits to look for, or null when the text is not a phone search.
 */
export function phoneQuery(text: string | null | undefined): string | null {
  if (!text) return null;
  const m = /^\+?(\d{4,})$/.exec(text.trim().replace(/[\s\-.()]/g, ''));
  if (!m) return null;
  const digits = m[1];
  if (digits.startsWith('84') && digits.length >= 11) return digits.slice(2);
  if (digits.startsWith('0') && digits.length >= 9) return digits.slice(1);
  return digits;
}

/** SQL condition: the digits of `column` (a phone column, may be NULL) contain `digits` (from `phoneQuery`). */
export const phoneMatches = (column: string, digits: string) =>
  // `digits` holds digits only, so it needs no LIKE escaping.
  Prisma.sql`regexp_replace(${Prisma.raw(column)}, '[^0-9]', '', 'g') LIKE ${`%${digits}%`}`;

/**
 * Bookings whose contact phone or whose customer's account phone matches (P2), optionally of one hotel only: a hotel
 * never sees another hotel's bookings through a phone search.
 */
export async function bookingIdsByPhone(
  db: Db,
  digits: string,
  hotelId?: string,
): Promise<string[]> {
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT b.booking_id AS id
    FROM booking b
    JOIN user_account ua ON ua.user_account_id = b.customer_id
    WHERE ${hotelId ? Prisma.sql`b.hotel_id = ${hotelId}::uuid AND` : Prisma.empty}
      (${phoneMatches('b.contact_phone', digits)} OR ${phoneMatches('ua.phone', digits)})`;
  return rows.map((r) => r.id);
}
