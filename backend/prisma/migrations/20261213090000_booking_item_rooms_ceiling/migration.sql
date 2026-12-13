-- The rooms of one booking are limited by the admin (GET /booking-limits, default 8) up to a ceiling of 50, so the
-- database only stops at the ceiling.
ALTER TABLE "booking_item" DROP CONSTRAINT "booking_item_num_rooms_range";
ALTER TABLE "booking_item" ADD CONSTRAINT "booking_item_num_rooms_range" CHECK ("num_rooms" BETWEEN 1 AND 50);
