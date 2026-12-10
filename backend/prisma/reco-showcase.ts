import { randomUUID } from 'crypto';
import {
  addDays,
  fromCalendarDate,
  todayInVietnam,
  vietnamDateTime,
} from '../src/common/http/calendar-date';
import { Gender, Prisma, PrismaClient } from '../src/generated/prisma/client';
import { newBookingCode } from '../src/modules/bookings/booking-code';
import { weightedAverage } from '../src/modules/reviews/rating';
import { demoBudget } from './demo-price';

/**
 * Demo guests of the recommender (`reco.demo.*@stayreco.local`), written by hand rather than drawn at random, so each
 * one shows one thing the model does and the demo does not depend on which random guest happened to look good:
 *
 * | account      | stays | what it shows                                                                     |
 * |--------------|-------|-----------------------------------------------------------------------------------|
 * | moi          | 0     | a brand-new account: the onboarding screen, then a list from its answers at once  |
 * | dalat        | 0     | onboarding answered (nature, Đà Lạt): content only, lodges and homestays of Đà Lạt |
 * | sinhvien     | 0     | onboarding skipped, 21: its demographic group (young guests) carries the list     |
 * | trungnien    | 0     | onboarding skipped, 52: the same page, another group, another list                |
 * | giadinh      | 3     | α ≈ 0.38: the family hotels it liked lead, the homestay it rated 2.4★ is gone      |
 * | amthuc       | 12    | a foodie: heritage hotels of the old quarters, beyond the three cities it visited |
 * | congtac      | 15    | a business traveller: city hotels; searching "Đà Nẵng" sorts unlike giadinh's      |
 * | resort       | 30    | α ≈ 0.86: resorts, Phú Quốc first; the 4 hotels it rated below 3★ never come back; |
 * |              |       | the resort it is booked into next month is left out of its list                   |
 *
 * The stays are at the generated reco hotels, picked by style and city, deterministic for a given database. Each is a
 * COMPLETED booking with invoice, booked nights, review and per-criterion scores, as the generator writes them; the
 * wallet rows follow from `writeLedger` (every reco booking). Re-running skips an account that already exists.
 */

type Style = 'resort' | 'nature' | 'foodie' | 'business' | 'family' | 'chill';

/** The style of a generated hotel, read from its room types (each style has its own two). */
const STYLE_OF_ROOM: Record<string, Style> = {
  'Deluxe Ocean View': 'resort',
  'Pool Villa': 'resort',
  'Garden Bungalow': 'nature',
  'Family Wooden House': 'nature',
  'Superior Double': 'foodie',
  'Heritage Suite': 'foodie',
  'Executive King': 'business',
  'Business Suite': 'business',
  'Family Room': 'family',
  'Two-Bedroom Apartment': 'family',
  'Cozy Double': 'chill',
  'Attic Studio': 'chill',
};

type Stay = {
  style: Style;
  city?: string;
  /** Overall rating the guest gives; the criteria scatter around it. */
  rating: number;
  /** Another stay at the hotel of an earlier stay, without a review (a review is one per hotel). */
  again?: number;
};

type Persona = {
  key: string;
  fullName: string;
  gender: Gender;
  age: number;
  nationality: string;
  party: number;
  /** Preference rows as onboarding writes them; undefined = never saw onboarding. */
  preferences?: Record<string, string>;
  stays: Stay[];
  /** A stay still to come at a hotel of this style and city, booked and paid. */
  upcoming?: { style: Style; city: string };
};

const rep = (n: number, stay: Stay) => Array.from({ length: n }, () => stay);

export const PERSONAS: Persona[] = [
  {
    key: 'moi',
    fullName: 'Trần Minh Khang',
    gender: Gender.MALE,
    age: 26,
    nationality: 'Việt Nam',
    party: 2,
    stays: [],
  },
  {
    key: 'dalat',
    fullName: 'Lê Ngọc Hân',
    gender: Gender.FEMALE,
    age: 29,
    nationality: 'Việt Nam',
    party: 2,
    preferences: {
      onboardingStatus: 'COMPLETED',
      travelStyles: 'nature,chill',
      favouriteCity: 'Đà Lạt',
      preferredCities: 'Đà Lạt,Sa Pa',
      roomAmenities: 'view,quiet',
      budgetPerNight: String(demoBudget(2_000_000)),
    },
    stays: [],
  },
  {
    key: 'sinhvien',
    fullName: 'Phạm Gia Bảo',
    gender: Gender.MALE,
    age: 21,
    nationality: 'Việt Nam',
    party: 1,
    preferences: { onboardingStatus: 'SKIPPED' },
    stays: [],
  },
  {
    key: 'trungnien',
    fullName: 'Nguyễn Thị Lan',
    gender: Gender.FEMALE,
    age: 52,
    nationality: 'Việt Nam',
    party: 2,
    preferences: { onboardingStatus: 'SKIPPED' },
    stays: [],
  },
  {
    key: 'giadinh',
    fullName: 'Hoàng Đức Minh',
    gender: Gender.MALE,
    age: 38,
    nationality: 'Việt Nam',
    party: 4,
    preferences: {
      onboardingStatus: 'COMPLETED',
      travelStyles: 'family',
      favouriteCity: 'Vũng Tàu',
      preferredCities: 'Vũng Tàu,Nha Trang',
      roomAmenities: 'pool,breakfast,parking',
      budgetPerNight: String(demoBudget(4_000_000)),
    },
    stays: [
      { style: 'family', city: 'Vũng Tàu', rating: 4.8 },
      { style: 'family', city: 'Nha Trang', rating: 4.6 },
      { style: 'chill', city: 'Sa Pa', rating: 2.4 },
    ],
  },
  {
    key: 'amthuc',
    fullName: 'Bùi Khánh Linh',
    gender: Gender.FEMALE,
    age: 27,
    nationality: 'Việt Nam',
    party: 2,
    preferences: {
      onboardingStatus: 'COMPLETED',
      travelStyles: 'foodie,chill',
      favouriteCity: 'Hà Nội',
      preferredCities: 'Hà Nội,Hội An,Huế',
      roomAmenities: 'breakfast',
      budgetPerNight: String(demoBudget(2_000_000)),
    },
    stays: [
      ...rep(4, { style: 'foodie', city: 'Hà Nội', rating: 4.7 }),
      ...rep(3, { style: 'foodie', city: 'Hội An', rating: 4.8 }),
      ...rep(2, { style: 'foodie', city: 'Huế', rating: 4.5 }),
      { style: 'chill', city: 'Hà Nội', rating: 4.2 },
      { style: 'business', city: 'Hà Nội', rating: 2.6 },
      { style: 'resort', city: 'Nha Trang', rating: 2.8 },
    ],
  },
  {
    key: 'congtac',
    fullName: 'Đỗ Quang Huy',
    gender: Gender.MALE,
    age: 41,
    nationality: 'Việt Nam',
    party: 1,
    preferences: {
      onboardingStatus: 'COMPLETED',
      travelStyles: 'business',
      favouriteCity: 'TP. Hồ Chí Minh',
      preferredCities: 'TP. Hồ Chí Minh,Hà Nội,Đà Nẵng',
      roomAmenities: 'quiet,shuttle,breakfast',
      budgetPerNight: String(demoBudget(4_000_000)),
    },
    stays: [
      ...rep(6, { style: 'business', city: 'TP. Hồ Chí Minh', rating: 4.6 }),
      ...rep(5, { style: 'business', city: 'Hà Nội', rating: 4.5 }),
      ...rep(2, { style: 'business', city: 'Đà Nẵng', rating: 4.4 }),
      { style: 'chill', city: 'TP. Hồ Chí Minh', rating: 2.2 },
      { style: 'family', city: 'Đà Nẵng', rating: 2.7 },
    ],
  },
  {
    key: 'resort',
    fullName: 'Vũ Thanh Thảo',
    gender: Gender.FEMALE,
    age: 34,
    nationality: 'Việt Nam',
    party: 2,
    preferences: {
      onboardingStatus: 'COMPLETED',
      travelStyles: 'resort',
      favouriteCity: 'Phú Quốc',
      preferredCities: 'Phú Quốc',
      roomAmenities: 'pool,view,spa',
      budgetPerNight: String(demoBudget(8_000_000)),
    },
    stays: [
      ...rep(4, { style: 'resort', city: 'Phú Quốc', rating: 4.9 }),
      ...rep(4, { style: 'resort', city: 'Nha Trang', rating: 4.6 }),
      ...rep(4, { style: 'resort', city: 'Đà Nẵng', rating: 4.5 }),
      ...rep(3, { style: 'resort', city: 'Hội An', rating: 4.6 }),
      ...rep(3, { style: 'resort', city: 'Vũng Tàu', rating: 4.3 }),
      { style: 'family', city: 'Phú Quốc', rating: 4.0 },
      { style: 'family', city: 'Nha Trang', rating: 3.8 },
      // The four she did not like: none of them may come back on her list.
      { style: 'business', city: 'TP. Hồ Chí Minh', rating: 2.2 },
      { style: 'chill', city: 'Hà Nội', rating: 2.4 },
      { style: 'foodie', city: 'Huế', rating: 2.6 },
      { style: 'nature', city: 'Sa Pa', rating: 2.0 },
      // Back to the Phú Quốc resorts she loved, eight more times.
      ...[0, 1, 2, 3, 0, 1, 0, 2].map((again) => ({
        style: 'resort' as const,
        rating: 0,
        again,
      })),
    ],
    upcoming: { style: 'resort', city: 'Phú Quốc' },
  },
];

const TEXT: [number, string, string][] = [
  [4.5, 'Tuyệt vời', 'Đúng kiểu mình thích, chắc chắn sẽ quay lại.'],
  [3.8, 'Rất tốt', 'Phòng đẹp, nhân viên chu đáo, đáng tiền.'],
  [3, 'Ổn', 'Trải nghiệm ổn, vài chi tiết nhỏ có thể tốt hơn.'],
  [0, 'Không hợp với mình', 'Không đúng phong cách mình tìm, khó quay lại.'],
];

type Hotel = {
  id: string;
  name: string;
  city: string;
  style: Style;
  rooms: {
    roomTypeId: string;
    maxOccupancy: number;
    price: number;
    roomIds: string[];
  }[];
};

export async function seedShowcase(
  prisma: PrismaClient,
  passwordHash: string,
  commissionRate: number,
) {
  const missing: Persona[] = [];
  for (const p of PERSONAS) {
    const email = `reco.demo.${p.key}@stayreco.local`;
    if (!(await prisma.userAccount.findUnique({ where: { email } })))
      missing.push(p);
  }
  if (!missing.length) {
    console.log('Reco showcase: already there, skipped');
    return;
  }

  // Established reco hotels (rated by someone), so a stay adds to a history rather than making a hotel "not new".
  const rows = await prisma.hotel.findMany({
    where: {
      hotelPartner: { contactEmail: { startsWith: 'reco.partner' } },
      reviews: { some: {} },
    },
    select: {
      hotelId: true,
      name: true,
      city: true,
      roomTypes: {
        select: {
          roomTypeId: true,
          name: true,
          maxOccupancy: true,
          prices: {
            where: { ruleType: 'BASE' },
            select: { pricePerNight: true },
          },
          rooms: { select: { roomId: true }, orderBy: { roomNumber: 'asc' } },
        },
        orderBy: { name: 'asc' },
      },
    },
    orderBy: { name: 'asc' },
  });
  const hotels: Hotel[] = rows.flatMap((h) => {
    const style = h.roomTypes.map((r) => STYLE_OF_ROOM[r.name]).find(Boolean);
    if (!style) return [];
    return [
      {
        id: h.hotelId,
        name: h.name,
        city: h.city,
        style,
        rooms: h.roomTypes
          .map((r) => ({
            roomTypeId: r.roomTypeId,
            maxOccupancy: r.maxOccupancy,
            price: Number(r.prices[0]?.pricePerNight ?? 0),
            roomIds: r.rooms.map((x) => x.roomId),
          }))
          .sort((a, b) => a.price - b.price),
      },
    ];
  });

  const criteria = await prisma.ratingCriterion.findMany({
    select: { ratingCriterionId: true, weight: true },
    orderBy: { name: 'asc' },
  });
  const totalWeight = criteria.reduce((n, c) => n + Number(c.weight), 0);
  const codes = new Set(
    (await prisma.invoice.findMany({ select: { invoiceNumber: true } })).map(
      (i) => i.invoiceNumber,
    ),
  );
  const taken = new Set(
    (
      await prisma.roomCalendars.findMany({
        where: {
          roomId: {
            in: hotels.flatMap((h) => h.rooms.flatMap((r) => r.roomIds)),
          },
        },
        select: { roomId: true, date: true },
      })
    ).map((n) => `${n.roomId}|${n.date.toISOString().slice(0, 10)}`),
  );
  const today = todayInVietnam();
  const now = new Date();

  for (const p of missing) {
    const email = `reco.demo.${p.key}@stayreco.local`;
    const year = Number(today.slice(0, 4)) - p.age;
    const account = await prisma.userAccount.create({
      data: {
        email,
        passwordHash,
        fullName: p.fullName,
        phone: `0912${String(PERSONAS.indexOf(p)).padStart(2, '0')}0${String(p.age).padStart(3, '0')}`,
        role: 'CUSTOMER',
        status: 'ACTIVE',
        emailVerifiedAt: now,
        createdAt: vietnamDateTime(
          addDays(today, p.stays.length ? -720 : -1),
          '09:00',
        ),
        customer: {
          create: {
            gender: p.gender,
            dateOfBirth: new Date(Date.UTC(year, 2, 15)),
            nationality: p.nationality,
          },
        },
      },
      select: { userAccountId: true },
    });
    const customerId = account.userAccountId;
    if (p.preferences) {
      await prisma.customerPreference.createMany({
        data: Object.entries(p.preferences).map(
          ([preferenceKey, preferenceValue]) => ({
            customerId,
            preferenceKey,
            preferenceValue,
          }),
        ),
      });
    }

    const used: Hotel[] = [];
    const choose = (style: Style, city?: string) => {
      const pool = hotels.filter(
        (h) =>
          h.style === style && (!city || h.city === city) && !used.includes(h),
      );
      // Spread the personas over different hotels: start at a different place per persona.
      return pool.length
        ? pool[(PERSONAS.indexOf(p) * 3 + used.length) % pool.length]
        : undefined;
    };

    const bookings: Prisma.BookingCreateManyInput[] = [];
    const items: Prisma.BookingItemCreateManyInput[] = [];
    const invoices: Prisma.InvoiceCreateManyInput[] = [];
    const nights: Prisma.RoomCalendarsCreateManyInput[] = [];
    const reviews: Prisma.ReviewCreateManyInput[] = [];
    const scores: Prisma.UserItemRatingCreateManyInput[] = [];

    /** A booking on free nights near `around` (days from today); null when the hotel is full around then. */
    const book = (
      h: Hotel,
      around: number,
      count: number,
      status: 'COMPLETED' | 'CONFIRMED',
    ) => {
      const roomType =
        h.rooms.find((r) => r.maxOccupancy >= p.party) ??
        h.rooms[h.rooms.length - 1];
      for (let shift = 0; shift < 60; shift++) {
        const checkIn = addDays(today, around + (shift % 2 ? shift : -shift));
        const stay = Array.from({ length: count }, (_, k) =>
          addDays(checkIn, k),
        );
        const roomId = roomType.roomIds.find((id) =>
          stay.every((d) => !taken.has(`${id}|${d}`)),
        );
        if (!roomId) continue;
        const createdAt =
          status === 'CONFIRMED'
            ? vietnamDateTime(addDays(today, -6), '10:00')
            : vietnamDateTime(addDays(checkIn, -14), '10:00');
        const bookingId = randomUUID();
        let code = newBookingCode(createdAt);
        while (codes.has(code)) code = newBookingCode(createdAt);
        codes.add(code);
        const total = new Prisma.Decimal(roomType.price * count);
        const checkOut = addDays(checkIn, count);
        bookings.push({
          bookingId,
          customerId,
          hotelId: h.id,
          checkInDate: fromCalendarDate(checkIn),
          checkOutDate: fromCalendarDate(checkOut),
          numGuests: Math.min(p.party, roomType.maxOccupancy),
          totalAmount: total,
          status,
          guestName: p.fullName,
          contactPhone: '0912000000',
          freeCancelUntil: vietnamDateTime(addDays(checkIn, -2), '14:00'),
          cancelFeePercent: 50,
          commissionRate,
          createdAt,
          updatedAt:
            status === 'COMPLETED'
              ? vietnamDateTime(checkOut, '12:00')
              : createdAt,
        });
        items.push({
          bookingId,
          roomTypeId: roomType.roomTypeId,
          numRooms: 1,
          nightlyPrices: stay.map((date) => ({ date, price: roomType.price })),
          subtotal: total,
        });
        invoices.push({
          bookingId,
          invoiceNumber: code,
          subtotal: total,
          taxAmount: 0,
          discountAmount: 0,
          totalAmount: total,
          paymentMethod: 'SEPAY',
          paymentStatus: 'PAID',
          paidAt: new Date(createdAt.getTime() + 5 * 60_000),
          vnpayTxnRef: `seed-reco-${code}`,
          createdAt,
        });
        for (const d of stay) {
          taken.add(`${roomId}|${d}`);
          nights.push({
            roomId,
            date: fromCalendarDate(d),
            bookingId,
            status: 'BOOKED',
            priceOverride: roomType.price,
          });
        }
        return {
          bookingId,
          reviewedAt: vietnamDateTime(addDays(checkOut, 1), '20:00'),
        };
      }
      return null;
    };

    // Spread over the last two years, oldest first.
    p.stays.forEach((s, i) => {
      const around = -Math.round(700 - (i * 680) / Math.max(1, p.stays.length));
      if (s.again !== undefined) {
        const h =
          used.filter((x) => x.style === 'resort' && x.city === 'Phú Quốc')[
            s.again
          ] ?? used[s.again];
        if (h) book(h, around, 2, 'COMPLETED');
        return;
      }
      const h = choose(s.style, s.city);
      if (!h) return;
      used.push(h);
      const booked = book(h, around, 1 + (i % 3), 'COMPLETED');
      if (!booked) return;
      // Criteria around the overall, scattered deterministically, then the overall from them as the server does.
      const sub = criteria.map((c, k) => ({
        c,
        score: Math.min(
          5,
          Math.max(
            1,
            Math.round(s.rating + [0.3, -0.4, 0.1, -0.2, 0.4, -0.1][k % 6]),
          ),
        ),
      }));
      const overall = weightedAverage(
        sub.map(({ c, score }) => ({
          score,
          weight: Number(c.weight) / totalWeight,
        })),
      );
      const [, title, content] = TEXT.find(([min]) => s.rating >= min)!;
      const reviewId = randomUUID();
      reviews.push({
        reviewId,
        customerId,
        hotelId: h.id,
        bookingId: booked.bookingId,
        overallRating: overall,
        title,
        content,
        createdAt: booked.reviewedAt,
        updatedAt: booked.reviewedAt,
      });
      for (const { c, score } of sub) {
        scores.push({
          customerId,
          hotelId: h.id,
          ratingCriterionId: c.ratingCriterionId,
          reviewId,
          score,
          createdAt: booked.reviewedAt,
        });
      }
    });
    if (p.upcoming) {
      const h = choose(p.upcoming.style, p.upcoming.city);
      if (h) book(h, 24, 3, 'CONFIRMED');
    }

    await prisma.$transaction(async (tx) => {
      await tx.booking.createMany({ data: bookings });
      await tx.bookingItem.createMany({ data: items });
      await tx.invoice.createMany({ data: invoices });
      await tx.roomCalendars.createMany({ data: nights });
      await tx.review.createMany({ data: reviews });
      await tx.userItemRating.createMany({ data: scores });
    });
    console.log(
      `Reco showcase: ${email} (${p.fullName}), ${bookings.filter((b) => b.status === 'COMPLETED').length} stays, ${reviews.length} reviews`,
    );
  }
}
