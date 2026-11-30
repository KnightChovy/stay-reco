import 'dotenv/config';
import { readFileSync } from 'fs';
import { join } from 'path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';

/**
 * The StayReco blog's first articles, the same on every machine: eight `BLOG` pieces the hotels' marketing tools wrote
 * (Gemini, through `POST /hotels/:hotelId/marketing-content/generate` and `.../image/generate`), their owners approved
 * and staff put on the blog on 2026-11-30. Kept in `data/blog-posts.json`, so loading them costs no AI call.
 *
 * Needs the demo hotels (`npm run db:seed`). The pictures stay on Cloudinary where the AI drew them; `mediaStorageKey`
 * is left empty, so removing a picture on one machine never deletes the file the others show. Run again at will: an
 * article whose slug is already there is skipped.
 *
 *   npm run db:seed:blog
 */

type Article = {
  hotel: string;
  authorEmail: string | null;
  title: string;
  slug: string;
  imageUrl: string | null;
  body: string;
};

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

const DAY = 86_400_000;

async function main() {
  const articles = JSON.parse(
    readFileSync(join(__dirname, 'data', 'blog-posts.json'), 'utf-8'),
  ) as Article[];
  let added = 0;
  let skipped = 0;
  const missing = new Set<string>();

  for (const [i, a] of articles.entries()) {
    if (await prisma.marketingContent.findUnique({ where: { slug: a.slug } })) {
      skipped++;
      continue;
    }
    const hotel = await prisma.hotel.findFirst({
      where: { name: a.hotel },
      select: { hotelId: true },
    });
    if (!hotel) {
      missing.add(a.hotel);
      continue;
    }
    // The staff member who wrote it, when they are still on this hotel; the owner's articles have none.
    const staff = a.authorEmail
      ? await prisma.hotelStaff.findFirst({
          where: {
            hotelId: hotel.hotelId,
            userAccount: { email: a.authorEmail },
          },
          select: { hotelStaffId: true },
        })
      : null;
    // A day apart, the newest last in the file, so the blog's order is the same everywhere.
    const at = new Date(Date.now() - (articles.length - i) * DAY);
    await prisma.marketingContent.create({
      data: {
        hotelId: hotel.hotelId,
        hotelStaffId: staff?.hotelStaffId ?? null,
        contentType: 'BLOG',
        status: 'PUBLISHED',
        title: a.title,
        body: a.body,
        mediaUrl: a.imageUrl,
        slug: a.slug,
        blogPublishedAt: at,
        createdAt: new Date(at.getTime() - DAY),
      },
    });
    added++;
  }

  console.log(
    `Blog: ${added} articles added, ${skipped} already there` +
      (missing.size
        ? `; hotels not found (run npm run db:seed first): ${[...missing].join(', ')}`
        : ''),
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
