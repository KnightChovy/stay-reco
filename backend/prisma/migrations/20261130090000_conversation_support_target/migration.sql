-- Who an assistant chat is handed to: StayReco's support, or the hotel of one of the customer's bookings.
CREATE TYPE "support_target" AS ENUM ('PLATFORM', 'HOTEL');

ALTER TABLE "conversation" ADD COLUMN "support_target" "support_target";

CREATE INDEX "conversation_support_target_updated_at_idx" ON "conversation"("support_target", "updated_at");

-- Chats handed over before the target existed went to a hotel.
UPDATE "conversation" SET "support_target" = 'HOTEL' WHERE "handoff_requested_at" IS NOT NULL OR "handled_by_id" IS NOT NULL;
