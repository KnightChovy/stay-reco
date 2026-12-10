/**
 * Gives the demo reviews written before `review.trip_type` existed a trip type, read from their booking, so the hotel
 * page has "Khách công tác chấm …" to show. Demo data only: a real guest says it when reviewing, and a review that
 * already has one is left alone. Run again at will.
 *
 *   1 guest, check-in Monday to Thursday, at most 2 nights → BUSINESS
 *   1 guest otherwise → SOLO;  2 → COUPLE;  3–4 → FAMILY;  5 or more → FRIENDS
 *
 * node prisma/backfill-trip-type.js   (DATABASE_URL from .env)
 */
require('dotenv').config({ quiet: true });
const { Client } = require('pg');

const client = new Client({
  connectionString: process.env.DATABASE_URL.replace('?schema=public', ''),
});

client
  .connect()
  .then(async () => {
    const { rowCount } = await client.query(`
      UPDATE review r SET trip_type = (CASE
        WHEN b.num_guests = 1 AND extract(isodow FROM b.check_in_date) BETWEEN 1 AND 4
             AND b.check_out_date - b.check_in_date <= 2 THEN 'BUSINESS'
        WHEN b.num_guests = 1 THEN 'SOLO'
        WHEN b.num_guests = 2 THEN 'COUPLE'
        WHEN b.num_guests <= 4 THEN 'FAMILY'
        ELSE 'FRIENDS' END)::trip_type
      FROM booking b
      WHERE b.booking_id = r.booking_id AND r.trip_type IS NULL`);
    const { rows } = await client.query(
      'SELECT trip_type, count(*)::int AS n FROM review GROUP BY 1 ORDER BY 2 DESC',
    );
    console.log(`${rowCount} reviews given a trip type`, rows);
  })
  .finally(() => client.end());
