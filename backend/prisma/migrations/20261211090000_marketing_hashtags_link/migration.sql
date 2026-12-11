-- Hashtags and the StayReco link of a marketing post, kept apart from its text. Old rows get none.
ALTER TABLE "marketing_content" ADD COLUMN "hashtags" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "marketing_content" ADD COLUMN "link_url" VARCHAR(500);
