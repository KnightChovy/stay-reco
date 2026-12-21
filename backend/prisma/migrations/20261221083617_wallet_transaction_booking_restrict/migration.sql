-- A booking whose money moved can no longer be deleted (2026-12-21): its wallet rows used to lose the link
-- (SET NULL) while its paid invoice went with it, so the reconciliation of money-rules §5.3 broke without an error.
-- DropForeignKey
ALTER TABLE "wallet_transaction" DROP CONSTRAINT "wallet_transaction_booking_id_fkey";

-- AddForeignKey
ALTER TABLE "wallet_transaction" ADD CONSTRAINT "wallet_transaction_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "booking"("booking_id") ON DELETE RESTRICT ON UPDATE CASCADE;
