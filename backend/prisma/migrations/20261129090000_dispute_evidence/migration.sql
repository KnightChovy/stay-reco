-- CreateEnum
CREATE TYPE "dispute_side" AS ENUM ('CUSTOMER', 'HOTEL');

-- AlterTable
ALTER TABLE "booking_dispute" ADD COLUMN     "customer_addendum" VARCHAR(4000),
ADD COLUMN     "evidence_request_note" VARCHAR(1000),
ADD COLUMN     "evidence_requested_at" TIMESTAMPTZ(6),
ADD COLUMN     "evidence_requested_from" "dispute_side",
ADD COLUMN     "hotel_addendum" VARCHAR(4000);

-- CreateTable
CREATE TABLE "dispute_evidence" (
    "evidence_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "dispute_id" UUID,
    "side" "dispute_side",
    "uploaded_by" UUID NOT NULL,
    "file_id" VARCHAR(300) NOT NULL,
    "content_type" VARCHAR(50) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attached_at" TIMESTAMPTZ(6),

    CONSTRAINT "dispute_evidence_pkey" PRIMARY KEY ("evidence_id")
);

-- CreateIndex
CREATE INDEX "dispute_evidence_dispute_id_idx" ON "dispute_evidence"("dispute_id");

-- CreateIndex
CREATE INDEX "dispute_evidence_uploaded_by_created_at_idx" ON "dispute_evidence"("uploaded_by", "created_at");

-- AddForeignKey
ALTER TABLE "dispute_evidence" ADD CONSTRAINT "dispute_evidence_dispute_id_fkey" FOREIGN KEY ("dispute_id") REFERENCES "booking_dispute"("dispute_id") ON DELETE CASCADE ON UPDATE CASCADE;

