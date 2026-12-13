import { createTestApp } from './helpers';

describe('Stay limits set by the admin (e2e)', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let king: string;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  /** `days` from today in Vietnam, as the API counts them. */
  const day = (days: number) =>
    new Date(Date.now() + 7 * 3_600_000 + days * 86_400_000)
      .toISOString()
      .slice(0, 10);
  const checkIn = day(30);
  const checkOut = day(32);
  const defaults = { maxNights: 30, maxRooms: 8, maxItems: 5, maxGuests: 30 };

  /** An ACTIVE hotel with one room type (2 guests, 1,000,000 a night) and `rooms` physical rooms. */
  const hotel = async (rooms: number) => {
    const partner = await t.signIn('HOTEL_PARTNER', 'p@hotel.test');
    const res = await t
      .api()
      .post('/api/v1/hotels')
      .set(auth(partner.token))
      .send({
        name: 'Hotel Limits',
        address: '1 Bạch Đằng',
        city: 'Đà Nẵng',
        email: 'contact@hotel.test',
        checkInTime: '14:00',
      })
      .expect(201);
    const hotelId = res.body.data.id as string;
    await t
      .api()
      .put(`/api/v1/hotels/${hotelId}/room-config`)
      .set(auth(partner.token))
      .send({ totalRooms: 20, basePrice: 1000000 })
      .expect(200);
    const rt = await t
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
      .expect(201);
    const roomTypeId = rt.body.data.id as string;
    for (let n = 1; n <= rooms; n++) {
      await t
        .api()
        .post(`/api/v1/hotels/${hotelId}/rooms`)
        .set(auth(partner.token))
        .send({ roomTypeId, roomNumber: `${100 + n}` })
        .expect(201);
    }
    await t.prisma.hotel.update({
      where: { hotelId },
      data: { status: 'ACTIVE' },
    });
    return { hotelId, roomTypeId };
  };

  const setLimits = (token: string, body: Record<string, unknown>) =>
    t.api().put('/api/v1/admin/booking-limits').set(auth(token)).send(body);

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
  });

  afterAll(async () => {
    await t.app.close();
  });

  it('shows the defaults until the admin changes them, to anyone', async () => {
    const pub = await t.api().get('/api/v1/booking-limits').expect(200);
    expect(pub.body.data).toEqual(defaults);

    const admin = await t.signIn('ADMIN', 'admin@stayreco.test');
    const view = await t
      .api()
      .get('/api/v1/admin/booking-limits')
      .set(auth(admin.token))
      .expect(200);
    expect(view.body.data).toEqual({
      ...defaults,
      defaults,
      ceilings: { maxNights: 90, maxRooms: 50, maxItems: 10, maxGuests: 200 },
      updatedAt: null,
    });

    const customer = await t.signIn('CUSTOMER', 'guest@mail.test');
    await t
      .api()
      .get('/api/v1/admin/booking-limits')
      .set(auth(customer.token))
      .expect(403);
  });

  it('refuses limits that no booking could meet or past the ceilings', async () => {
    const admin = await t.signIn('ADMIN', 'admin@stayreco.test');
    const mixed = await setLimits(admin.token, {
      maxNights: 30,
      maxRooms: 3,
      maxItems: 4,
      maxGuests: 2,
    }).expect(400);
    expect(mixed.body.details).toEqual([
      { field: 'maxItems', message: 'maxItems must not be above maxRooms' },
      { field: 'maxRooms', message: 'maxRooms must not be above maxGuests' },
    ]);
    const high = await setLimits(admin.token, {
      ...defaults,
      maxRooms: 51,
    }).expect(400);
    expect(high.body.details[0].field).toBe('maxRooms');
    await setLimits(admin.token, { maxRooms: 10 }).expect(400);
    expect(await t.prisma.aiConfig.count()).toBe(0);
  });

  it('holds search, the hotel page, the quote and bookings to the limits in force, audited', async () => {
    const h = await hotel(10);
    const admin = await t.signIn('ADMIN', 'admin@stayreco.test');
    const customer = await t.signIn('CUSTOMER', 'guest@mail.test');
    const lowered = { maxNights: 1, maxRooms: 3, maxItems: 1, maxGuests: 6 };

    const saved = await setLimits(admin.token, lowered).expect(200);
    expect(saved.body.data).toMatchObject({
      ...lowered,
      defaults,
      updatedAt: expect.any(String),
    });
    const audit = await t.prisma.auditLog.findFirstOrThrow({
      where: { action: 'BOOKING_LIMITS_UPDATED' },
    });
    expect(JSON.parse(String(audit.newValue))).toEqual({
      before: defaults,
      after: lowered,
    });
    const pub = await t.api().get('/api/v1/booking-limits').expect(200);
    expect(pub.body.data).toEqual(lowered);

    const search = await t
      .api()
      .get('/api/v1/hotels')
      .query({ destination: 'Đà Nẵng', checkIn, checkOut, guests: 7, rooms: 4 })
      .expect(400);
    expect(search.body).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [
        { field: 'checkOut', message: 'at most 1 nights' },
        { field: 'rooms', message: 'at most 3 rooms' },
        { field: 'guests', message: 'at most 6 guests' },
      ],
    });
    await t
      .api()
      .get(`/api/v1/hotels/${h.hotelId}/listing`)
      .query({ rooms: 4, guests: 4 })
      .expect(400);
    await t
      .api()
      .get(`/api/v1/room-types/${h.roomTypeId}/listing`)
      .query({ guests: 7 })
      .expect(400);

    const items = [{ roomTypeId: h.roomTypeId, rooms: 4 }];
    const quote = await t
      .api()
      .post('/api/v1/bookings/discount-quote')
      .set(auth(customer.token))
      .send({ items, checkIn, checkOut: day(31) })
      .expect(400);
    expect(quote.body.details).toEqual([
      { field: 'items', message: 'at most 3 rooms in total' },
    ]);
    const booking = await t
      .api()
      .post('/api/v1/bookings')
      .set(auth(customer.token))
      .send({
        items,
        checkIn,
        checkOut: day(31),
        guests: 4,
        guestName: 'Nguyễn Văn A',
        contactPhone: '0905123456',
        expectedTotal: 4000000,
      })
      .expect(400);
    expect(booking.body.details).toEqual([
      { field: 'items', message: 'at most 3 rooms in total' },
    ]);
    expect(await t.prisma.booking.count()).toBe(0);
  });

  it('lets a booking go past the old fixed limits once the admin raises them', async () => {
    const h = await hotel(10);
    const admin = await t.signIn('ADMIN', 'admin@stayreco.test');
    const customer = await t.signIn('CUSTOMER', 'guest@mail.test');
    const body = {
      roomTypeId: h.roomTypeId,
      rooms: 10,
      checkIn,
      checkOut,
      guests: 20,
      guestName: 'Đoàn công ty A',
      contactPhone: '0905123456',
      expectedTotal: 20000000,
    };
    const before = await t
      .api()
      .post('/api/v1/bookings')
      .set(auth(customer.token))
      .send(body)
      .expect(400);
    expect(before.body.details).toEqual([
      { field: 'rooms', message: 'at most 8 rooms' },
    ]);

    await setLimits(admin.token, { ...defaults, maxRooms: 12 }).expect(200);
    const search = await t
      .api()
      .get('/api/v1/hotels')
      .query({
        destination: 'Đà Nẵng',
        checkIn,
        checkOut,
        guests: 20,
        rooms: 10,
      })
      .expect(200);
    expect((search.body.data as { id: string }[]).map((x) => x.id)).toEqual([
      h.hotelId,
    ]);
    const made = await t
      .api()
      .post('/api/v1/bookings')
      .set(auth(customer.token))
      .send(body)
      .expect(201);
    expect(made.body.data).toMatchObject({ rooms: 10, guests: 20 });
  });
});
