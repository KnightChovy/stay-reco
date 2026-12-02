-- How long each model call took, for the average shown on the admin AI settings (UC81).
ALTER TABLE "ai_usage" ADD COLUMN "latency_ms" INTEGER;
