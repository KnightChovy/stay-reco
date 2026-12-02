-- A wrongly marked no-show decided for the customer: the guest stayed, or was turned away (money-rules §7.4).
CREATE TYPE "dispute_outcome" AS ENUM ('STAYED', 'TURNED_AWAY');

ALTER TABLE "booking_dispute" ADD COLUMN "outcome" "dispute_outcome";
