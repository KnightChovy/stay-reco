import { readFileSync } from 'fs';
import { join } from 'path';
import { Prisma, PrismaClient } from '../src/generated/prisma/client';

/**
 * Real photos for the seeded hotels and room types, in place of the random picsum ones: `data/reco-photos.json`,
 * picked by hand from Openverse (Wikimedia Commons and Flickr, licences that allow commercial use), each with its
 * author and licence in `caption`. A hotel gets photos of its own kind and, where the place shows, its own city: a
 * Sa Pa lodge among rice terraces, a Hội An heritage house with lanterns, a business tower in the city; a room type
 * gets photos of that kind of room. Covers rotate through a bucket so neighbouring hotels do not share one.
 */

type Photo = { url: string; credit: string };
const CATALOG = JSON.parse(
  readFileSync(join(__dirname, 'data', 'reco-photos.json'), 'utf-8'),
) as Record<string, Photo[]>;

const CITY_KEY: Record<string, string> = {
  'Đà Lạt': 'dalat',
  'Sa Pa': 'sapa',
  Huế: 'hue',
  'Phú Quốc': 'phuquoc',
  'Hội An': 'hoian',
  'Hà Nội': 'hanoi',
  'TP. Hồ Chí Minh': 'hcm',
};

/** The bucket of a hotel's cover and the one its other photos also draw from. */
function bucketsOf(
  style: string,
  city: string,
): [cover: string, extra: string] {
  const c = CITY_KEY[city];
  switch (style) {
    case 'resort':
      return ['resort', 'resort_extra'];
    case 'business':
      return ['business', 'business_extra'];
    case 'family':
      return ['family', 'resort_extra'];
    case 'nature':
      return [
        CATALOG[`nature_${c}`] ? `nature_${c}` : 'nature_dalat',
        'nature_extra',
      ];
    case 'foodie':
      return [
        CATALOG[`foodie_${c}`] ? `foodie_${c}` : 'foodie_hanoi',
        'foodie_extra',
      ];
    default:
      return [
        c === 'dalat' || c === 'sapa' ? `chill_${c}` : 'chill_city',
        'chill_extra',
      ];
  }
}

const used: Record<string, number> = {};
const take = (bucket: string) => {
  const pool = CATALOG[bucket]?.length ? CATALOG[bucket] : CATALOG.resort;
  const n = used[bucket] ?? 0;
  used[bucket] = n + 1;
  return pool[n % pool.length];
};

/** Four photos for a new hotel: a cover from its bucket, two more of the same place, one of its kind. */
export function hotelPhotos(style: string, city: string, slug: string) {
  const [cover, extra] = bucketsOf(style, city);
  const photos = [take(cover), take(cover), take(extra), take(extra)];
  const seen = new Set<string>();
  return photos
    .filter((p) => !seen.has(p.url) && seen.add(p.url))
    .map((p, k) => ({
      imageUrl: p.url,
      storageKey: `seed/reco-${slug}-${k + 1}`,
      caption: p.credit.slice(0, 255),
      isCover: k === 0,
      sortOrder: k,
    }));
}

/** The bucket of a room type, by its name. */
function roomBucket(name: string) {
  const n = name.toLowerCase();
  if (n.includes('ocean')) return 'room_ocean';
  if (n.includes('villa')) return 'room_poolvilla';
  if (n.includes('bungalow')) return 'room_bungalow';
  if (n.includes('wooden')) return 'room_wooden';
  if (n.includes('heritage')) return 'room_heritage';
  if (n.includes('executive king')) return 'room_executive';
  if (n.includes('suite')) return 'room_suite';
  if (n.includes('apartment')) return 'room_apartment';
  if (n.includes('family') || n.includes('twin')) return 'room_family';
  if (n.includes('attic') || n.includes('loft')) return 'room_attic';
  if (n.includes('cozy')) return 'room_cozy';
  return 'room_double';
}

/** The style of a seeded hotel, from its room types, or from its name for the demo hotels. */
function styleOf(name: string, rooms: string[]) {
  const r = rooms.join(' ');
  if (/Pool Villa|Deluxe Ocean View/.test(r) || /Resort|Beach/.test(name))
    return 'resort';
  if (/Garden Bungalow|Wooden House/.test(r) || /Garden|Retreat/.test(name))
    return 'nature';
  if (/Heritage Suite|Superior Double/.test(r) || /Heritage/.test(name))
    return 'foodie';
  if (
    /Executive King|Business Suite/.test(r) ||
    /Riverside|Grand|Loft/.test(name)
  )
    return 'business';
  if (/Family Room|Two-Bedroom/.test(r)) return 'family';
  if (/Cozy Double|Attic Studio/.test(r)) return 'chill';
  return 'foodie';
}

/**
 * Replaces the picsum photos of every seeded hotel and room type (and gives photos to seeded room types without
 * any), leaving photos a partner uploaded alone. Safe to run again: a hotel with real photos is not touched.
 */
export async function applyPhotos(prisma: PrismaClient) {
  const hotels = await prisma.hotel.findMany({
    where: {
      OR: [
        { hotelImages: { some: { imageUrl: { contains: 'picsum.photos' } } } },
        {
          hotelPartner: { contactEmail: { startsWith: 'reco.partner' } },
          roomTypes: { some: { roomTypeImages: { none: {} } } },
        },
        {
          roomTypes: {
            some: {
              roomTypeImages: {
                some: { imageUrl: { contains: 'picsum.photos' } },
              },
            },
          },
        },
      ],
    },
    select: {
      hotelId: true,
      name: true,
      city: true,
      hotelImages: { select: { imageUrl: true } },
      roomTypes: {
        select: {
          roomTypeId: true,
          name: true,
          roomTypeImages: { select: { imageUrl: true } },
        },
      },
    },
    orderBy: { name: 'asc' },
  });
  let hotelCount = 0;
  let roomCount = 0;
  for (const h of hotels) {
    const slug = h.hotelId.slice(0, 8);
    const ops: Prisma.PrismaPromise<unknown>[] = [];
    if (
      !h.hotelImages.length ||
      h.hotelImages.some((i) => i.imageUrl.includes('picsum.photos'))
    ) {
      const style = styleOf(
        h.name,
        h.roomTypes.map((r) => r.name),
      );
      ops.push(
        prisma.hotelImage.deleteMany({
          where: {
            hotelId: h.hotelId,
            imageUrl: { contains: 'picsum.photos' },
          },
        }),
        prisma.hotelImage.createMany({
          data: hotelPhotos(style, h.city, slug).map((p) => ({
            ...p,
            hotelId: h.hotelId,
          })),
        }),
      );
      hotelCount++;
    }
    for (const rt of h.roomTypes) {
      if (
        rt.roomTypeImages.length &&
        !rt.roomTypeImages.some((i) => i.imageUrl.includes('picsum.photos'))
      ) {
        continue;
      }
      const bucket = roomBucket(rt.name);
      const a = take(bucket);
      const b = take(bucket);
      ops.push(
        prisma.roomTypeImage.deleteMany({
          where: {
            roomTypeId: rt.roomTypeId,
            imageUrl: { contains: 'picsum.photos' },
          },
        }),
        prisma.roomTypeImage.createMany({
          data: [a, b]
            .filter((p, k) => k === 0 || p.url !== a.url)
            .map((p, k) => ({
              roomTypeId: rt.roomTypeId,
              imageUrl: p.url,
              storageKey: `seed/room-${rt.roomTypeId.slice(0, 8)}-${k + 1}`,
              caption: p.credit.slice(0, 255),
              sortOrder: k,
            })),
        }),
      );
      roomCount++;
    }
    await prisma.$transaction(ops);
  }
  console.log(`Real photos: ${hotelCount} hotels, ${roomCount} room types`);
}
