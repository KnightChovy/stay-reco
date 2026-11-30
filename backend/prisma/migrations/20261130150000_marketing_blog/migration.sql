-- A BLOG piece the owner approved can be put on the StayReco blog: its address there and when it went up.
ALTER TABLE "marketing_content" ADD COLUMN "blog_published_at" TIMESTAMPTZ(6),
ADD COLUMN "slug" VARCHAR(160);

CREATE UNIQUE INDEX "marketing_content_slug_key" ON "marketing_content"("slug");

CREATE INDEX "marketing_content_blog_published_at_idx" ON "marketing_content"("blog_published_at");
