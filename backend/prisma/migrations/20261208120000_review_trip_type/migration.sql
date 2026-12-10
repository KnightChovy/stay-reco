-- What kind of trip a reviewed stay was, said by the guest when reviewing (Booking.com's traveller types).
CREATE TYPE "trip_type" AS ENUM ('BUSINESS', 'COUPLE', 'FAMILY', 'FRIENDS', 'SOLO');

ALTER TABLE "review" ADD COLUMN "trip_type" "trip_type";
