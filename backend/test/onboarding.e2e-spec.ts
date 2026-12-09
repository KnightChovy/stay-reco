import { PaymentConfirmationService } from '../src/modules/payments/payment-confirmation.service';
import { WELCOME_PROMOTION_ID } from '../src/modules/onboarding/welcome-voucher.service';
import type { Onboarding } from '@stayreco/shared';
import { createTestApp } from './helpers';

/** First-login preferences and the welcome voucher (docs/design/onboarding-welcome-voucher.md). */
describe('Onboarding and the welcome voucher (e2e)', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let king: string;
  let seaView: string;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const idOf = (res: { body: unknown }) =>
    (res.body as { data: { id: string } }).data.id;
  const day = (days: number) =>
    new Date(Date.now() + 7 * 3_600_000 + days * 86_400_000)
      .toISOString()
      .slice(0, 10);

  /** An ACTIVE hotel in `city` with one room type at 1,000,000 a night and two rooms. */
  const hotel = async (email = 'owner@hotel.test', city = 'Đà Nẵng') => {
    const partner = await t.signIn('HOTEL_PARTNER', email);
    const hotelId = idOf(
      await t
        .api()
        .post('/api/v1/hotels')
        .set(auth(partner.token))
        .send({
          name: `Riverside ${city}`,
          address: '1 Bạch Đằng',
          city,
          email: `contact-${email}`,
          checkInTime: '14:00',
        })
        .expect(201),
    );
    await t
      .api()
      .put(`/api/v1/hotels/${hotelId}/room-config`)
      .set(auth(partner.token))
      .send({ totalRooms: 20, basePrice: 1000000 })
      .expect(200);
    const roomTypeId = idOf(
      await t
        .api()
        .post(`/api/v1/hotels/${hotelId}/room-types`)
        .set(auth(partner.token))
        .send({
          name: 'Deluxe',
          maxOccupancy: 2,
          areaSqm: 30,
          basePrice: 1000000,
          beds: [{ bedTypeId: king, quantity: 1 }],
        })
        .expect(201),
    );
    for (const roomNumber of ['101', '102']) {
      await t
        .api()
        .post(`/api/v1/hotels/${hotelId}/rooms`)
        .set(auth(partner.token))
        .send({ roomTypeId, roomNumber })
        .expect(201);
    }
    await t.prisma.hotel.update({
      where: { hotelId },
      data: { status: 'ACTIVE' },
    });
    return { ...partner, hotelId, roomTypeId };
  };

  const onboarding = (token: string) =>
    t.api().get('/api/v1/me/onboarding').set(auth(token)).expect(200);
  const complete = (token: string, body: object) =>
    t.api().post('/api/v1/me/onboarding').set(auth(token)).send(body);

  /** A two-night stay for one room: 2,000,000 before any discount. */
  const stay = { checkIn: day(0), checkOut: day(2), rooms: 1 };

  beforeAll(async () => {
    t = await createTestApp();
    await t.prisma.$executeRawUnsafe(
      'TRUNCATE TABLE amenity, bed_type RESTART IDENTITY CASCADE',
    );
    king = (
      await t.prisma.bedType.create({
        data: { name: 'Giường King', capacity: 2 },
      })
    ).bedTypeId;
  });

  beforeEach(async () => {
    await t.reset();
    await t.prisma.amenity.deleteMany();
    seaView = (
      await t.prisma.amenity.create({
        data: { name: 'Hướng biển', category: 'Tầm nhìn', icon: 'waves' },
      })
    ).amenityId;
    await t.prisma.amenity.create({
      data: { name: 'Hồ bơi', category: 'Thư giãn', icon: 'waves' },
    });
    // The amenities a hotel style is read from (HOTEL_STYLES in onboarding-taste.ts).
    for (const name of [
      'Spa & massage',
      'Wi-Fi miễn phí',
      'Bàn làm việc',
      'Lễ tân 24/7',
      'Khu vui chơi trẻ em',
    ]) {
      await t.prisma.amenity.create({
        data: { name, category: 'Tiện ích', icon: 'check' },
      });
    }
  });

  afterAll(async () => {
    await t.app.close();
  });

  it('offers the cities, hotels and views a new customer can pick from', async () => {
    const h = await hotel();
    await hotel('other@hotel.test', 'Huế');
    const guest = await t.signIn('CUSTOMER', 'guest@mail.test');

    const res = (await onboarding(guest.token)).body.data as Onboarding & {
      options: NonNullable<Onboarding['options']>;
    };
    expect(res.status).toBe('NEW');
    expect(res.voucher).toBeNull();
    expect(res.options.destinations).toEqual(
      expect.arrayContaining([
        { city: 'Đà Nẵng', hotels: 1, imageUrl: null },
        { city: 'Huế', hotels: 1, imageUrl: null },
      ]),
    );
    expect(res.options.hotels.map((x) => x.id)).toContain(h.hotelId);
    // Only the "Tầm nhìn" amenities are views.
    expect(res.options.views).toEqual([
      expect.objectContaining({ id: seaView, category: 'Tầm nhìn' }),
    ]);
  });

  describe('GET /me/onboarding/hotels: hotels that fit the answers so far', () => {
    /** A hotel of the helper, renamed and listing the amenities of one style: a style is read from them only. */
    const styled = async (
      email: string,
      city: string,
      name: string,
      amenities: readonly string[],
    ) => {
      const h = await hotel(email, city);
      await t.prisma.hotel.update({
        where: { hotelId: h.hotelId },
        data: { name },
      });
      const rows = await t.prisma.amenity.findMany({
        where: { name: { in: [...amenities] } },
      });
      await t.prisma.hotelAmenity.createMany({
        data: rows.map((a) => ({ hotelId: h.hotelId, amenityId: a.amenityId })),
      });
      return h;
    };
    const suggest = (token: string, query: string) =>
      t.api().get(`/api/v1/me/onboarding/hotels?${query}`).set(auth(token));
    const RESORT = ['Hồ bơi', 'Spa & massage'];
    // A pool alone does not make a resort: it needs the spa too.
    const BUSINESS = [
      'Wi-Fi miễn phí',
      'Bàn làm việc',
      'Lễ tân 24/7',
      'Hồ bơi',
    ];

    it('offers only hotels of the chosen style in the chosen cities', async () => {
      const resort = await styled(
        'a@h.test',
        'Đà Nẵng',
        'Sơn Trà Resort & Spa',
        RESORT,
      );
      await styled('b@h.test', 'Đà Nẵng', 'Hàn Executive Hotel', BUSINESS);
      await styled('c@h.test', 'Huế', 'Hương Resort & Spa', RESORT);
      const guest = await t.signIn('CUSTOMER', 'guest@mail.test');

      const res = await suggest(
        guest.token,
        'cities=Đà Nẵng&travelStyles=resort',
      ).expect(200);

      expect(res.body.data).toEqual([
        expect.objectContaining({
          id: resort.hotelId,
          city: 'Đà Nẵng',
          matches: ['Hồ bơi', 'Spa & massage'],
          pricePerNightFrom: 1000000,
          overBudget: false,
        }),
      ]);
    });

    it('ranks the hotels with the amenities and views picked first, and says so', async () => {
      const plain = await styled(
        'a@h.test',
        'Đà Nẵng',
        'Mỹ Khê Beach Resort',
        RESORT,
      );
      const withView = await styled(
        'b@h.test',
        'Đà Nẵng',
        'Sơn Trà Resort & Spa',
        RESORT,
      );
      await t.prisma.hotelAmenity.create({
        data: { hotelId: withView.hotelId, amenityId: seaView },
      });
      const guest = await t.signIn('CUSTOMER', 'guest@mail.test');

      const res = await suggest(
        guest.token,
        `travelStyles=resort&roomAmenities=pool&viewIds=${seaView}`,
      ).expect(200);

      const data = res.body.data as { id: string; matches: string[] }[];
      expect(data.map((h) => h.id)).toEqual([withView.hotelId, plain.hotelId]);
      expect(data[0].matches).toEqual([
        'Hồ bơi',
        'Spa & massage',
        'Hướng biển',
      ]);
    });

    it('puts a hotel well over the budget last and marks it', async () => {
      await styled('a@h.test', 'Đà Nẵng', 'Sơn Trà Resort & Spa', RESORT);
      const guest = await t.signIn('CUSTOMER', 'guest@mail.test');

      const res = await suggest(
        guest.token,
        'travelStyles=resort&budgetPerNight=500000',
      ).expect(200);

      expect(res.body.data).toEqual([
        expect.objectContaining({
          overBudget: true,
          pricePerNightFrom: 1000000,
        }),
      ]);
    });

    it('answers an empty list when nothing fits, and every hotel when nothing was said', async () => {
      const resort = await styled(
        'a@h.test',
        'Đà Nẵng',
        'Sơn Trà Resort & Spa',
        RESORT,
      );
      const guest = await t.signIn('CUSTOMER', 'guest@mail.test');

      await suggest(guest.token, 'travelStyles=family').expect(200, {
        success: true,
        message: 'OK',
        data: [],
      });
      const all = await suggest(guest.token, '').expect(200);
      expect(all.body.data).toEqual([
        expect.objectContaining({ id: resort.hotelId, matches: [] }),
      ]);
    });

    it('checks the answers and is for customers only', async () => {
      const guest = await t.signIn('CUSTOMER', 'guest@mail.test');
      await suggest(guest.token, 'travelStyles=Not A Style').expect(400);
      await suggest(guest.token, 'viewIds=nope').expect(400);
      const partner = await t.signIn('HOTEL_PARTNER', 'p@h.test');
      await suggest(partner.token, '').expect(403);
    });
  });

  it('saves the picks as preferences and issues the welcome code', async () => {
    const h = await hotel();
    const guest = await t.signIn('CUSTOMER', 'guest@mail.test');

    const res = await complete(guest.token, {
      cities: ['Đà Nẵng'],
      hotelIds: [h.hotelId],
      viewIds: [seaView],
      travelStyles: ['resort'],
      budgetMin: 500000,
      budgetPerNight: 2000000,
    }).expect(200);
    expect(res.body.data).toMatchObject({
      status: 'COMPLETED',
      options: null,
      voucher: {
        promotionId: WELCOME_PROMOTION_ID,
        hotelId: null,
        discountType: 'PERCENTAGE',
        discountValue: 5,
        maxDiscount: 200000,
        minBookingAmount: 500000,
        usable: true,
        // The 30th day counting today, to its last instant in Vietnam.
        expiresAt: `${day(29)}T16:59:59.999Z`,
      },
    });

    const prefs = await t
      .api()
      .get('/api/v1/me/preferences')
      .set(auth(guest.token))
      .expect(200);
    // The keys /account/preferences already reads, plus the new ones.
    expect(prefs.body.data.preferences).toMatchObject({
      favouriteCity: 'Đà Nẵng',
      preferredCities: 'Đà Nẵng',
      likedHotels: h.hotelId,
      preferredViews: seaView,
      travelStyles: 'resort',
      budgetPerNight: '2000000',
      budgetMin: '500000',
      onboardingStatus: 'COMPLETED',
    });

    const told = await t.prisma.notification.findMany({
      where: { userAccountId: guest.id },
    });
    expect(told).toHaveLength(1);
    expect(told[0].message).toContain(res.body.data.voucher.code);
  });

  it('issues the code once, ever, and refuses a second finish', async () => {
    const h = await hotel();
    const guest = await t.signIn('CUSTOMER', 'guest@mail.test');
    const picks = {
      cities: ['Đà Nẵng'],
      hotelIds: [h.hotelId],
      viewIds: [seaView],
      travelStyles: ['resort'],
      budgetPerNight: 2000000,
    };

    // Two at once: the account lock lets one through and the other sees it finished.
    const answers = await Promise.all([
      complete(guest.token, picks),
      complete(guest.token, picks),
    ]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
    expect(answers.find((a) => a.status === 409)?.body.code).toBe(
      'ONBOARDING_ALREADY_COMPLETED',
    );
    expect(
      await t.prisma.voucher.count({ where: { customerId: guest.id } }),
    ).toBe(1);

    const again = (await onboarding(guest.token)).body.data;
    expect(again).toMatchObject({ status: 'COMPLETED', options: null });
    expect(again.voucher.code).toBe(
      answers.find((a) => a.status === 200)?.body.data.voucher.code,
    );
  });

  it('needs a destination, a style and a price range, and only picks it offered', async () => {
    await hotel();
    const guest = await t.signIn('CUSTOMER', 'guest@mail.test');

    // Any three picks used to be enough; the three required answers are now.
    const few = await complete(guest.token, {
      viewIds: [seaView],
      roomAmenities: ['pool', 'spa'],
      budgetPerNight: 2000000,
    });
    expect(few.status).toBe(400);
    expect(few.body.details).toEqual([
      { field: 'cities', message: 'required' },
      { field: 'travelParty', message: 'required' },
    ]);

    const upsideDown = await complete(guest.token, {
      cities: ['Đà Nẵng'],
      travelStyles: ['resort'],
      budgetMin: 3000000,
      budgetPerNight: 2000000,
    });
    expect(upsideDown.status).toBe(400);
    expect(upsideDown.body.details).toEqual([
      { field: 'budgetMin', message: 'must be below budgetPerNight' },
    ]);

    const unknown = await complete(guest.token, {
      cities: ['Hà Nội'],
      viewIds: [seaView],
      travelStyles: ['resort'],
      budgetPerNight: 2000000,
    });
    expect(unknown.status).toBe(400);
    expect(unknown.body.details).toEqual([
      { field: 'cities.0', message: 'no bookable hotel there' },
    ]);
    expect(await t.prisma.voucher.count()).toBe(0);
  });

  it('does not stop a guest who has already stayed, but still lets them finish it', async () => {
    const h = await hotel();
    const regular = await t.signIn('CUSTOMER', 'regular@mail.test');
    const booking = (status: 'COMPLETED' | 'CANCELLED') =>
      t.prisma.booking.create({
        data: {
          customerId: regular.id,
          hotelId: h.hotelId,
          checkInDate: new Date('2026-10-10T00:00:00Z'),
          checkOutDate: new Date('2026-10-11T00:00:00Z'),
          totalAmount: 1000000,
          status,
          guestName: 'Khách',
          contactPhone: '0905123456',
          cancelFeePercent: 100,
          commissionRate: 8,
        },
      });

    // A cancelled booking is not a stay: still a newcomer.
    await booking('CANCELLED');
    expect((await onboarding(regular.token)).body.data.status).toBe('NEW');

    await booking('COMPLETED');
    const res = (await onboarding(regular.token)).body.data as Onboarding;
    expect(res.status).toBe('SKIPPED');
    expect(res.options).not.toBeNull();

    await complete(regular.token, {
      cities: ['Đà Nẵng'],
      viewIds: [seaView],
      roomAmenities: ['pool'],
      travelStyles: ['resort'],
      budgetPerNight: 2000000,
    }).expect(200);
    expect((await onboarding(regular.token)).body.data.status).toBe(
      'COMPLETED',
    );
  });

  it('can be skipped: saves only the answer, no code, and finishing later still earns it', async () => {
    await hotel();
    const guest = await t.signIn('CUSTOMER', 'guest@mail.test');

    const skipped = await t
      .api()
      .post('/api/v1/me/onboarding/skip')
      .set(auth(guest.token))
      .expect(200);
    expect(skipped.body.data.status).toBe('SKIPPED');
    expect(skipped.body.data.voucher).toBeNull();
    // Only the answer is saved: no preference the recommender would read.
    const keys = await t.prisma.customerPreference.findMany({
      where: { customerId: guest.id },
      select: { preferenceKey: true },
    });
    expect(keys.map((k) => k.preferenceKey).sort()).toEqual([
      'onboardingAt',
      'onboardingStatus',
    ]);

    const done = await complete(guest.token, {
      cities: ['Đà Nẵng'],
      viewIds: [seaView],
      roomAmenities: ['pool'],
      travelStyles: ['resort'],
      budgetPerNight: 2000000,
    }).expect(200);
    expect(done.body.data.voucher).not.toBeNull();

    // Once finished, skipping is refused.
    const again = await t
      .api()
      .post('/api/v1/me/onboarding/skip')
      .set(auth(guest.token))
      .expect(409);
    expect(again.body.code).toBe('ONBOARDING_ALREADY_COMPLETED');
  });

  it('caps a platform discount at 8 % of the rooms, whatever the code says', async () => {
    const h = await hotel();
    const guest = await t.signIn('CUSTOMER', 'guest@mail.test');
    const platform = await t.prisma.promotion.create({
      data: {
        hotelId: null,
        name: 'Nền tảng 20%',
        discountType: 'PERCENTAGE',
        discountValue: 20,
        requiresCode: true,
      },
    });
    await t.prisma.voucher.create({
      data: {
        promotionId: platform.promotionId,
        customerId: guest.id,
        code: 'PLATFORM20X',
        discountType: 'PERCENTAGE',
        discountValue: 20,
      },
    });

    const res = await t
      .api()
      .post('/api/v1/bookings/discount-quote')
      .set(auth(guest.token))
      .send({ roomTypeId: h.roomTypeId, ...stay, code: 'PLATFORM20X' })
      .expect(200);
    // 20 % would be 400,000; the platform pays for its discounts out of an 8 % commission.
    expect(res.body.data.discount).toMatchObject({ amount: 160000 });
    expect(res.body.data.expectedTotal).toBe(1840000);
  });

  it('pays for the welcome code out of the commission, so the hotel nets what it would have', async () => {
    const h = await hotel();
    const guest = await t.signIn('CUSTOMER', 'guest@mail.test');
    const manager = await t.signIn('PLATFORM_MANAGER', 'manager@mail.test');
    const { code } = (
      await complete(guest.token, {
        cities: ['Đà Nẵng'],
        hotelIds: [h.hotelId],
        viewIds: [seaView],
        travelStyles: ['resort'],
        budgetPerNight: 2000000,
      }).expect(200)
    ).body.data.voucher;

    // 5 % of 2,000,000 = 100,000, under the 200,000 cap.
    const booking = (
      await t
        .api()
        .post('/api/v1/bookings')
        .set(auth(guest.token))
        .send({
          roomTypeId: h.roomTypeId,
          ...stay,
          guests: 1,
          guestName: 'Nguyễn Văn A',
          contactPhone: '0905123456',
          expectedTotal: 1900000,
          code,
        })
        .expect(201)
    ).body.data as { id: string; code: string };
    await t.app.get(PaymentConfirmationService).confirm({
      code: booking.code,
      amount: 1900000,
      transactionId: `txn-${booking.code}`,
      paidAt: new Date(),
    });

    // Before check-out the platform screen already forecasts the commission net of the discount...
    const period = `from=${day(-1)}&to=${day(3)}`;
    const expected = await t
      .api()
      .get(`/api/v1/platform/commissions?${period}`)
      .set(auth(manager.token))
      .expect(200);
    expect(expected.body.data).toEqual([
      expect.objectContaining({
        status: 'EXPECTED',
        total: 1900000,
        rate: 8,
        // 8 % of the 2,000,000 the stay was worth, less the 100,000 the platform gave away.
        amount: 60000,
      }),
    ]);

    for (const action of ['check-in', 'check-out']) {
      await t
        .api()
        .post(`/api/v1/bookings/${booking.id}/${action}`)
        .set(auth(h.token))
        .send({})
        .expect(200);
    }

    // ...and check-out charges exactly that.
    const charged = await t
      .api()
      .get(`/api/v1/platform/commissions?${period}`)
      .set(auth(manager.token))
      .expect(200);
    expect(charged.body.data).toEqual([
      expect.objectContaining({ status: 'CHARGED', amount: 60000 }),
    ]);

    // The hotel nets 2,000,000 − 8 % = 1,840,000, exactly as if the guest had paid in full.
    const wallet = await t.prisma.wallet.findFirstOrThrow({
      where: { hotelId: h.hotelId },
    });
    const { _sum } = await t.prisma.walletTransaction.aggregate({
      where: { walletId: wallet.walletId, bookingId: booking.id },
      _sum: { amount: true },
    });
    expect(_sum.amount?.toNumber()).toBe(1840000);
  });

  it('pays for the welcome code out of the commission on a cancellation fee too', async () => {
    const h = await hotel();
    const guest = await t.signIn('CUSTOMER', 'guest@mail.test');
    const { code } = (
      await complete(guest.token, {
        cities: ['Đà Nẵng'],
        hotelIds: [h.hotelId],
        viewIds: [seaView],
        travelStyles: ['resort'],
        budgetPerNight: 2000000,
      }).expect(200)
    ).body.data.voucher;
    const booking = (
      await t
        .api()
        .post('/api/v1/bookings')
        .set(auth(guest.token))
        .send({
          roomTypeId: h.roomTypeId,
          ...stay,
          guests: 1,
          guestName: 'Nguyễn Văn A',
          contactPhone: '0905123456',
          expectedTotal: 1900000,
          code,
        })
        .expect(201)
    ).body.data as { id: string; code: string };
    await t.app.get(PaymentConfirmationService).confirm({
      code: booking.code,
      amount: 1900000,
      transactionId: `txn-${booking.code}`,
      paidAt: new Date(),
    });

    // Booked after the default free-cancellation deadline: a 100 % fee, so all 1,900,000 stay with the hotel.
    const res = await t
      .api()
      .post(`/api/v1/bookings/${booking.id}/cancel`)
      .set(auth(guest.token))
      .send({ reason: 'Plans changed' })
      .expect(200);
    expect(res.body.data).toMatchObject({
      status: 'CANCELLED',
      paymentStatus: 'PAID',
    });

    // 8 % of the 2,000,000 it was worth, less the 100,000 code: the hotel nets 1,840,000 as without the code.
    const commission = await t.prisma.walletTransaction.findFirstOrThrow({
      where: { idempotencyKey: `commission:${booking.id}:platform` },
    });
    expect(commission.amount.toNumber()).toBe(60000);
    const wallet = await t.prisma.wallet.findFirstOrThrow({
      where: { hotelId: h.hotelId },
    });
    const { _sum } = await t.prisma.walletTransaction.aggregate({
      where: { walletId: wallet.walletId, bookingId: booking.id },
      _sum: { amount: true },
    });
    expect(_sum.amount?.toNumber()).toBe(1840000);
  });

  it('still shows the welcome code once a cancellation gave it back: invoice, statement and platform figures', async () => {
    const h = await hotel();
    const guest = await t.signIn('CUSTOMER', 'guest@mail.test');
    const manager = await t.signIn('PLATFORM_MANAGER', 'manager@mail.test');
    const { code } = (
      await complete(guest.token, {
        cities: ['Đà Nẵng'],
        hotelIds: [h.hotelId],
        viewIds: [seaView],
        travelStyles: ['resort'],
        budgetPerNight: 2000000,
      }).expect(200)
    ).body.data.voucher;
    const booking = (
      await t
        .api()
        .post('/api/v1/bookings')
        .set(auth(guest.token))
        .send({
          roomTypeId: h.roomTypeId,
          ...stay,
          guests: 1,
          guestName: 'Nguyễn Văn A',
          contactPhone: '0905123456',
          expectedTotal: 1900000,
          code,
        })
        .expect(201)
    ).body.data as { id: string; code: string };
    await t.app.get(PaymentConfirmationService).confirm({
      code: booking.code,
      amount: 1900000,
      transactionId: `txn-${booking.code}`,
      paidAt: new Date(),
    });
    // A 100 % fee (booked after the default deadline): cancelled at once, and the code goes back to the guest.
    await t
      .api()
      .post(`/api/v1/bookings/${booking.id}/cancel`)
      .set(auth(guest.token))
      .send({ reason: 'Plans changed' })
      .expect(200);
    expect(
      await t.prisma.booking.findUniqueOrThrow({
        where: { bookingId: booking.id },
        select: { promotionId: true, voucherId: true },
      }),
    ).toEqual({ promotionId: null, voucherId: null });

    // The invoice still says what was taken off, and by which code: not points.
    const discount = {
      kind: 'VOUCHER',
      name: 'Quà chào mừng thành viên mới',
      code,
      amount: 100000,
    };
    for (const token of [guest.token, h.token]) {
      const { body } = await t
        .api()
        .get(`/api/v1/bookings/${booking.id}`)
        .set(auth(token))
        .expect(200);
      expect(body.data.invoice).toMatchObject({ discount, points: null });
    }

    // The statement keeps it as StayReco's discount.
    const lines = await t
      .api()
      .get(`/api/v1/hotels/${h.hotelId}/revenue/bookings`)
      .set(auth(h.token))
      .expect(200);
    expect(lines.body.data).toEqual([
      expect.objectContaining({
        recognitionType: 'CANCELLATION_FEE',
        platformDiscount: 100000,
        hotelDiscount: 0,
        pointsRedeemed: 0,
        amountPaid: 1900000,
        commission: 60000,
      }),
    ]);

    // The platform counts it as a booking from a promotion, with its discount.
    const overview = await t
      .api()
      .get('/api/v1/platform/stats/overview')
      .set(auth(manager.token))
      .expect(200);
    expect(overview.body.data.revenue.platformDiscounts.value).toBe(100000);
    expect(overview.body.data.bySource).toContainEqual(
      expect.objectContaining({ source: 'PROMOTION', bookings: 1 }),
    );
  });

  it("stacks the welcome code on the hotel's promotion; the platform pays back only its own part", async () => {
    const h = await hotel();
    const guest = await t.signIn('CUSTOMER', 'guest@mail.test');
    const manager = await t.signIn('PLATFORM_MANAGER', 'manager@mail.test');
    await t
      .api()
      .post(`/api/v1/hotels/${h.hotelId}/promotions`)
      .set(auth(h.token))
      .send({
        name: 'Giảm 10% tháng 12',
        discountType: 'PERCENTAGE',
        discountValue: 10,
      })
      .expect(201);
    const { code } = (
      await complete(guest.token, {
        cities: ['Đà Nẵng'],
        hotelIds: [h.hotelId],
        viewIds: [seaView],
        travelStyles: ['resort'],
        budgetPerNight: 2000000,
      }).expect(200)
    ).body.data.voucher;

    // The hotel's 10 % comes off the 2,000,000 rooms; the welcome 5 % off the 1,800,000 left.
    const quote = await t
      .api()
      .post('/api/v1/bookings/discount-quote')
      .set(auth(guest.token))
      .send({ roomTypeId: h.roomTypeId, ...stay, code })
      .expect(200);
    expect(quote.body.data).toMatchObject({
      promotion: { name: 'Giảm 10% tháng 12', amount: 200000 },
      voucher: { code, amount: 90000 },
      expectedTotal: 1710000,
    });

    const booking = (
      await t
        .api()
        .post('/api/v1/bookings')
        .set(auth(guest.token))
        .send({
          roomTypeId: h.roomTypeId,
          ...stay,
          guests: 1,
          guestName: 'Nguyễn Văn A',
          contactPhone: '0905123456',
          expectedTotal: 1710000,
          code,
        })
        .expect(201)
    ).body.data as { id: string; code: string };
    await t.app.get(PaymentConfirmationService).confirm({
      code: booking.code,
      amount: 1710000,
      transactionId: `txn-${booking.code}`,
      paidAt: new Date(),
    });

    // (1,710,000 + 90,000) × 8 % − 90,000: the platform pays back its 90,000, not the hotel's 200,000.
    const period = `from=${day(-1)}&to=${day(3)}`;
    const expected = await t
      .api()
      .get(`/api/v1/platform/commissions?${period}`)
      .set(auth(manager.token))
      .expect(200);
    expect(expected.body.data).toEqual([
      expect.objectContaining({ status: 'EXPECTED', amount: 54000 }),
    ]);
    for (const action of ['check-in', 'check-out']) {
      await t
        .api()
        .post(`/api/v1/bookings/${booking.id}/${action}`)
        .set(auth(h.token))
        .send({})
        .expect(200);
    }
    const commission = await t.prisma.walletTransaction.findFirstOrThrow({
      where: { idempotencyKey: `commission:${booking.id}:platform` },
    });
    expect(commission.amount.toNumber()).toBe(54000);

    // The hotel nets 1,800,000 − 8 %, as with its promotion alone: the welcome code costs it nothing.
    const wallet = await t.prisma.wallet.findFirstOrThrow({
      where: { hotelId: h.hotelId },
    });
    const { _sum } = await t.prisma.walletTransaction.aggregate({
      where: { walletId: wallet.walletId, bookingId: booking.id },
      _sum: { amount: true },
    });
    expect(_sum.amount?.toNumber()).toBe(1656000);

    // The statement splits the two: the hotel's promotion, StayReco's code.
    const lines = await t
      .api()
      .get(`/api/v1/hotels/${h.hotelId}/revenue/bookings`)
      .set(auth(h.token))
      .expect(200);
    expect(lines.body.data).toEqual([
      expect.objectContaining({
        recognitionType: 'STAY',
        roomRevenue: 2000000,
        hotelDiscount: 200000,
        platformDiscount: 90000,
        pointsRedeemed: 0,
        amountPaid: 1710000,
        commission: 54000,
      }),
    ]);

    // The invoice shows them apart too.
    const { body } = await t
      .api()
      .get(`/api/v1/bookings/${booking.id}`)
      .set(auth(guest.token))
      .expect(200);
    expect(body.data.invoice).toMatchObject({
      promotion: {
        kind: 'PROMOTION',
        name: 'Giảm 10% tháng 12',
        amount: 200000,
      },
      voucher: {
        kind: 'VOUCHER',
        name: 'Quà chào mừng thành viên mới',
        code,
        amount: 90000,
      },
      points: null,
      total: 1710000,
    });

    // The platform counts only its own part as its discount.
    const overview = await t
      .api()
      .get('/api/v1/platform/stats/overview')
      .set(auth(manager.token))
      .expect(200);
    expect(overview.body.data.revenue.platformDiscounts.value).toBe(90000);
  });
});
