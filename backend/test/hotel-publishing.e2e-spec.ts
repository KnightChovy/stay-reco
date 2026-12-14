import { HotelPublishingService } from '../src/modules/hotels/hotel-publishing.service';
import { createTestApp } from './helpers';

describe('Putting a verified hotel on sale (e2e)', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let king: string;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  /** `days` from today in Vietnam, as the API counts them. */
  const day = (days: number) =>
    new Date(Date.now() + 7 * 3_600_000 + days * 86_400_000)
      .toISOString()
      .slice(0, 10);
  const HOUR = 3_600_000;

  /**
   * A hotel just approved: ACTIVE, not on sale. `ready` gives it 3 photos and a room type with a price and a room.
   */
  const verifiedHotel = async (ready: boolean) => {
    const partner = await t.signIn('HOTEL_PARTNER', 'owner@hotel.test');
    const res = await t
      .api()
      .post('/api/v1/hotels')
      .set(auth(partner.token))
      .send({
        name: 'Hotel Mở Bán',
        address: '1 Bạch Đằng',
        city: 'Đà Nẵng',
        email: 'contact@hotel.test',
        checkInTime: '14:00',
      })
      .expect(201);
    const hotelId = res.body.data.id as string;
    if (ready) {
      await t
        .api()
        .put(`/api/v1/hotels/${hotelId}/room-config`)
        .set(auth(partner.token))
        .send({ totalRooms: 10, basePrice: 1000000 })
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
      await t
        .api()
        .post(`/api/v1/hotels/${hotelId}/rooms`)
        .set(auth(partner.token))
        .send({ roomTypeId: rt.body.data.id, roomNumber: '101' })
        .expect(201);
      await t.prisma.hotelImage.createMany({
        data: [1, 2, 3].map((n) => ({
          hotelId,
          imageUrl: `https://img.test/${n}.jpg`,
          storageKey: `hotel/${n}`,
          isCover: n === 1,
          sortOrder: n,
        })),
      });
    }
    await t.prisma.hotel.update({
      where: { hotelId },
      data: { status: 'ACTIVE', isPublished: false },
    });
    return { ...partner, hotelId };
  };

  const publication = (token: string, hotelId: string) =>
    t.api().get(`/api/v1/hotels/${hotelId}/publication`).set(auth(token));
  const publish = (token: string, hotelId: string, body: object) =>
    t
      .api()
      .post(`/api/v1/hotels/${hotelId}/publish`)
      .set(auth(token))
      .send(body);
  /** The owner's hotel list item (`GET /me/hotels`), which carries the badges. */
  const listed = async (token: string) => {
    const res = await t
      .api()
      .get('/api/v1/me/hotels')
      .set(auth(token))
      .expect(200);
    return res.body.data[0] as {
      isPublished: boolean;
      publishAt: string | null;
    };
  };
  /** The hotel ids a customer search for Đà Nẵng shows. */
  const searched = async () => {
    const res = await t
      .api()
      .get('/api/v1/hotels')
      .query({
        destination: 'Đà Nẵng',
        checkIn: day(10),
        checkOut: day(11),
        guests: 1,
      })
      .expect(200);
    return (res.body.data as { id: string }[]).map((h) => h.id);
  };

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

  it('says what is missing and refuses to go on sale without it', async () => {
    const h = await verifiedHotel(false);
    const view = await publication(h.token, h.hotelId).expect(200);
    expect(view.body.data).toEqual({
      status: 'ACTIVE',
      onSale: false,
      isPublished: false,
      publishAt: null,
      publishedAt: null,
      photos: 0,
      sellableRoomTypes: 0,
      missing: [
        { field: 'photos', message: 'at least 3 hotel photos; it has 0' },
        {
          field: 'roomTypes',
          message: 'at least one room type with a base price and a room',
        },
      ],
    });
    const refused = await publish(h.token, h.hotelId, {
      publishNow: true,
    }).expect(409);
    expect(refused.body.code).toBe('HOTEL_NOT_READY_TO_PUBLISH');
    expect(refused.body.details).toEqual(view.body.data.missing);

    const other = await t.signIn('HOTEL_PARTNER', 'other@hotel.test');
    // Another partner's hotel is "not found", as everywhere.
    await publication(other.token, h.hotelId).expect(404);
  });

  it('puts the hotel on sale now and takes it off sale again', async () => {
    const h = await verifiedHotel(true);
    expect(await searched()).toEqual([]);

    const res = await publish(h.token, h.hotelId, { publishNow: true }).expect(
      200,
    );
    expect(res.body.data).toMatchObject({
      onSale: true,
      isPublished: true,
      publishAt: null,
      publishedAt: expect.any(String),
      photos: 3,
      sellableRoomTypes: 1,
      missing: [],
    });
    expect(await searched()).toEqual([h.hotelId]);
    const again = await publish(h.token, h.hotelId, {
      publishNow: true,
    }).expect(409);
    expect(again.body.code).toBe('HOTEL_STATUS_CONFLICT');

    const off = await t
      .api()
      .post(`/api/v1/hotels/${h.hotelId}/unpublish`)
      .set(auth(h.token))
      .expect(200);
    expect(off.body.data).toMatchObject({ onSale: false, isPublished: false });
    expect(await searched()).toEqual([]);
    await t
      .api()
      .post(`/api/v1/hotels/${h.hotelId}/unpublish`)
      .set(auth(h.token))
      .expect(409);
    const actions = await t.prisma.auditLog.findMany({
      where: { action: { in: ['HOTEL_PUBLISHED', 'HOTEL_UNPUBLISHED'] } },
      orderBy: { createdAt: 'asc' },
      select: { action: true },
    });
    expect(actions.map((a) => a.action)).toEqual([
      'HOTEL_PUBLISHED',
      'HOTEL_UNPUBLISHED',
    ]);
  });

  it('schedules going on sale, within 90 days, and the job does it when the time comes', async () => {
    const h = await verifiedHotel(true);
    const now = Date.now();
    const past = await publish(h.token, h.hotelId, {
      scheduledAt: new Date(now - HOUR).toISOString(),
    }).expect(400);
    expect(past.body.details).toEqual([
      { field: 'scheduledAt', message: 'must be in the future' },
    ]);
    await publish(h.token, h.hotelId, {
      scheduledAt: new Date(now + 91 * 24 * HOUR).toISOString(),
    }).expect(400);

    const at = new Date(now + 2 * HOUR);
    const scheduled = await publish(h.token, h.hotelId, {
      scheduledAt: at.toISOString(),
    }).expect(200);
    expect(scheduled.body.data).toMatchObject({
      onSale: false,
      publishAt: at.toISOString(),
    });

    const job = t.app.get(HotelPublishingService);
    expect(await job.publishDue(new Date(now + HOUR))).toEqual({
      published: 0,
      failed: 0,
    });
    expect(await job.publishDue(at)).toEqual({ published: 1, failed: 0 });
    expect(await searched()).toEqual([h.hotelId]);
    const view = await publication(h.token, h.hotelId).expect(200);
    expect(view.body.data).toMatchObject({
      onSale: true,
      publishAt: null,
      publishedAt: at.toISOString(),
    });
    const notes = await t.prisma.notification.findMany({
      where: { userAccountId: h.id },
    });
    expect(notes).toEqual([
      expect.objectContaining({
        type: 'SYSTEM',
        title: 'Khách sạn Hotel Mở Bán đã mở bán',
        link: '/partner/verification',
      }),
    ]);
  });

  it('cancels a schedule, and drops one whose hotel is no longer ready when the time comes', async () => {
    const h = await verifiedHotel(true);
    await t
      .api()
      .delete(`/api/v1/hotels/${h.hotelId}/publish`)
      .set(auth(h.token))
      .expect(409);
    const at = new Date(Date.now() + HOUR);
    await publish(h.token, h.hotelId, { scheduledAt: at.toISOString() }).expect(
      200,
    );
    // The hotel list shows the scheduled time, so the badge needs no detail call.
    expect(await listed(h.token)).toMatchObject({
      isPublished: false,
      publishAt: at.toISOString(),
    });
    const cancelled = await t
      .api()
      .delete(`/api/v1/hotels/${h.hotelId}/publish`)
      .set(auth(h.token))
      .expect(200);
    expect(cancelled.body.data).toMatchObject({ publishAt: null });
    expect(await listed(h.token)).toMatchObject({ publishAt: null });

    await publish(h.token, h.hotelId, { scheduledAt: at.toISOString() }).expect(
      200,
    );
    await t.prisma.hotelImage.deleteMany({
      where: { hotelId: h.hotelId, sortOrder: 3 },
    });
    expect(await t.app.get(HotelPublishingService).publishDue(at)).toEqual({
      published: 0,
      failed: 1,
    });
    const view = await publication(h.token, h.hotelId).expect(200);
    expect(view.body.data).toMatchObject({
      onSale: false,
      publishAt: null,
      missing: [
        { field: 'photos', message: 'at least 3 hotel photos; it has 2' },
      ],
    });
    const note = await t.prisma.notification.findFirstOrThrow({
      where: { userAccountId: h.id },
    });
    expect(note).toMatchObject({
      title: 'Khách sạn Hotel Mở Bán chưa mở bán được',
      message:
        'Đến giờ đã lên lịch nhưng khách sạn chưa đủ điều kiện mở bán: cần ít nhất 3 ảnh khách sạn. Hãy bổ sung rồi mở bán hoặc lên lịch lại.',
    });
    expect(
      await t.prisma.auditLog.count({
        where: { action: 'HOTEL_PUBLISH_FAILED' },
      }),
    ).toBe(1);
  });
});
