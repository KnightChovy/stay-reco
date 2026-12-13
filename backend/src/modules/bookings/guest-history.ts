import type { Booking } from '@stayreco/shared';
import { AuditAction } from '../audit/audit.service';
import type { PrismaService } from '../../prisma/prisma.service';

/**
 * Decision A4 (2026-12-09): what the customer's other bookings at this hotel came to, shown to the hotel on a booking
 * so it has grounds for a refund rejected as `FRAUD_SUSPECTED`. Only this hotel's bookings: a hotel never learns what
 * the customer did elsewhere. A cancellation that was not the customer's doing (the hotel had no room, or a dispute
 * found the guest turned away) is not counted, and a no-show a dispute reversed is no longer a no-show.
 */
export async function guestHistoryAt(
  prisma: PrismaService,
  booking: { bookingId: string; customerId: string; hotelId: string },
): Promise<NonNullable<Booking['guestHistory']>> {
  const [row] = await prisma.$queryRaw<
    { completed: number; noShows: number; cancelled: number; expired: number }[]
  >`
    SELECT
      count(*) FILTER (WHERE b.status = 'COMPLETED')::int AS completed,
      count(*) FILTER (WHERE b.status = 'NO_SHOW')::int AS "noShows",
      count(*) FILTER (
        WHERE b.status = 'CANCELLED' AND NOT EXISTS (
          SELECT 1 FROM audit_log a
          WHERE a.entity_id = b.booking_id
            AND a.action IN (${AuditAction.BOOKING_CANCELLED_FOR_NO_ROOM}, ${AuditAction.BOOKING_TURNED_AWAY})
        )
      )::int AS cancelled,
      count(*) FILTER (WHERE b.status = 'EXPIRED')::int AS expired
    FROM booking b
    WHERE b.customer_id = ${booking.customerId}::uuid
      AND b.hotel_id = ${booking.hotelId}::uuid
      AND b.booking_id <> ${booking.bookingId}::uuid`;
  return row;
}
