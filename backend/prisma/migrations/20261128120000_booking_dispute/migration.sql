-- CreateEnum
CREATE TYPE "dispute_reason" AS ENUM ('NO_ROOM', 'WRONG_NO_SHOW', 'REFUND_REFUSED', 'OTHER');

-- CreateEnum
CREATE TYPE "dispute_status" AS ENUM ('OPEN', 'RESOLVED_FOR_CUSTOMER', 'RESOLVED_FOR_HOTEL');

-- CreateTable
CREATE TABLE "booking_dispute" (
    "dispute_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "booking_id" UUID NOT NULL,
    "reason" "dispute_reason" NOT NULL,
    "description" VARCHAR(1000) NOT NULL,
    "hotel_response" VARCHAR(1000),
    "hotel_responded_at" TIMESTAMPTZ(6),
    "status" "dispute_status" NOT NULL DEFAULT 'OPEN',
    "refund_amount" DECIMAL(14,2),
    "resolution_note" VARCHAR(1000),
    "resolved_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(6),

    CONSTRAINT "booking_dispute_pkey" PRIMARY KEY ("dispute_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "booking_dispute_booking_id_key" ON "booking_dispute"("booking_id");

-- CreateIndex
CREATE INDEX "booking_dispute_status_created_at_idx" ON "booking_dispute"("status", "created_at");

-- AddForeignKey
ALTER TABLE "booking_dispute" ADD CONSTRAINT "booking_dispute_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "booking"("booking_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_dispute" ADD CONSTRAINT "booking_dispute_resolved_by_id_fkey" FOREIGN KEY ("resolved_by_id") REFERENCES "platform_manager"("platform_manager_id") ON DELETE SET NULL ON UPDATE CASCADE;

