-- AlterTable
ALTER TABLE "dispute_evidence" ADD COLUMN     "supplement" BOOLEAN NOT NULL DEFAULT false;


-- Files attached after the report (customer) or the answer (hotel) were sent on request.
UPDATE "dispute_evidence" e SET "supplement" = true
FROM "booking_dispute" d
WHERE e."dispute_id" = d."dispute_id"
  AND ((e."side" = 'CUSTOMER' AND e."attached_at" > d."created_at" + interval '1 minute')
    OR (e."side" = 'HOTEL' AND e."attached_at" > d."hotel_responded_at" + interval '1 minute'));
