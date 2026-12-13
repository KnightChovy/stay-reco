-- Approval no longer puts a hotel on sale (2026-12-13): the owner does, at once or at a scheduled time, and may take it
-- off sale again. Hotels already on sale stay so (default true); the first approval sets it false.
ALTER TABLE "hotel" ADD COLUMN "is_published" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "hotel" ADD COLUMN "publish_at" TIMESTAMPTZ(6);
ALTER TABLE "hotel" ADD COLUMN "published_at" TIMESTAMPTZ(6);
