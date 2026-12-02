import { vietnamDateTime } from '../src/common/http/calendar-date';
import { NoShowService } from '../src/modules/bookings/no-show.service';
import { SettlementService } from '../src/modules/bookings/settlement.service';
import { PaymentConfirmationService } from '../src/modules/payments/payment-confirmation.service';
import { FILES, createTestApp } from './helpers';

/** Booking disputes (money-rules §7.4): the customer reports, the hotel answers, a platform manager decides. */
describe('Booking disputes (e2e)', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let king: string;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const day = (days: number) =>
    new Date(Date.now() + 7 * 3_600_000 + days * 86_400_000)
      .toISOString()
      .slice(0, 10);
  const DAY = 86_400_000;

  /** An ACTIVE hotel (check-in 14:00, check-out 12:00) with one room type (1,000,000 a night, 4 rooms). */
  const hotel = async (email = 'owner@hotel.test') => {
    const partner = await t.signIn('HOTEL_PARTNER', email);
    const res = await t
      .api()
      .post('/api/v1/hotels')
      .set(auth(partner.token))
      .send({
        name: 'Riverside',
        address: '1 Bạch Đằng',
        city: 'Đà Nẵng',
        email: `contact-${email}`,
        checkInTime: '14:00',
        checkOutTime: '12:00',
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
    for (let n = 1; n <= 4; n++) {
      await t
        .api()
        .post(`/api/v1/hotels/${hotelId}/rooms`)
        .set(auth(partner.token))
        .send({ roomTypeId, roomNumber: `10${n}` })
        .expect(201);
    }
    await t.prisma.hotel.update({
      where: { hotelId },
      data: { status: 'ACTIVE' },
    });
    return { ...partner, hotelId, roomTypeId };
  };

  /** A paid booking of 2 nights (2,000,000) starting 30 days ahead. */
  const paidBooking = async (token: string, roomTypeId: string) => {
    const res = await t
      .api()
      .post('/api/v1/bookings')
      .set(auth(token))
      .send({
        roomTypeId,
        checkIn: day(30),
        checkOut: day(32),
        guests: 1,
        guestName: 'Nguyễn Văn A',
        contactPhone: '0905123456',
        expectedTotal: 2000000,
      })
      .expect(201);
    const booking = res.body.data as { id: string; code: string };
    await t.app.get(PaymentConfirmationService).confirm({
      code: booking.code,
      amount: 2000000,
      transactionId: `txn-${booking.code}`,
      paidAt: new Date(),
    });
    return booking;
  };

  /** Moves a booking's stay `days` earlier, nights included, so it can be checked in, marked or disputed today. */
  const shift = async (bookingId: string, days: number) => {
    await t.prisma.$executeRaw`
      UPDATE booking SET check_in_date = check_in_date - ${days}::int,
        check_out_date = check_out_date - ${days}::int
      WHERE booking_id = ${bookingId}::uuid`;
    await t.prisma.$executeRaw`
      UPDATE room_calendars SET date = date - ${days}::int
      WHERE booking_id = ${bookingId}::uuid`;
  };

  const dispute = (token: string, id: string, body: object) =>
    t.api().post(`/api/v1/bookings/${id}/dispute`).set(auth(token)).send(body);
  const resolve = (token: string, id: string, body: object) =>
    t.api().post(`/api/v1/disputes/${id}/resolve`).set(auth(token)).send(body);
  const noRoom = {
    reason: 'NO_ROOM',
    description: 'Tới khách sạn lúc 15:00, lễ tân báo hết phòng.',
  };

  const wallets = async (hotelId: string, customerId: string) => {
    const [h, c] = await Promise.all([
      t.prisma.wallet.findUnique({ where: { hotelId } }),
      t.prisma.wallet.findUnique({ where: { customerId } }),
    ]);
    return {
      hotelPending: Number(h?.balancePending ?? 0),
      hotelAvailable: Number(h?.balanceAvailable ?? 0),
      customerAvailable: Number(c?.balanceAvailable ?? 0),
    };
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

  it('sends a customer who has not arrived yet to cancelling, and keeps other customers out', async () => {
    const h = await hotel();
    const me = await t.signIn('CUSTOMER', 'guest@mail.test');
    const booking = await paidBooking(me.token, h.roomTypeId);

    const early = await dispute(me.token, booking.id, noRoom).expect(409);
    expect(early.body.code).toBe('DISPUTE_NOT_ALLOWED');

    const other = await t.signIn('CUSTOMER', 'other@mail.test');
    await shift(booking.id, 30);
    const hidden = await dispute(other.token, booking.id, noRoom).expect(404);
    expect(hidden.body.code).toBe('BOOKING_NOT_FOUND');
    // Too short to tell the platform anything.
    await dispute(me.token, booking.id, {
      reason: 'NO_ROOM',
      description: 'hết',
    }).expect(400);
  });

  it('refunds a guest who found no room, from the money still held, and records it on the partner', async () => {
    const h = await hotel();
    const me = await t.signIn('CUSTOMER', 'guest@mail.test');
    const booking = await paidBooking(me.token, h.roomTypeId);
    await shift(booking.id, 30); // arrives today

    const opened = await dispute(me.token, booking.id, noRoom).expect(201);
    expect(opened.body.data).toMatchObject({
      status: 'OPEN',
      reason: 'NO_ROOM',
      paid: 2000000,
      refundable: 2000000,
      hotelResponse: null,
    });
    const again = await dispute(me.token, booking.id, noRoom).expect(409);
    expect(again.body.code).toBe('DISPUTE_EXISTS');
    // The partner hears about it in the app.
    expect(
      await t.prisma.notification.count({
        where: { userAccountId: h.id, title: { contains: 'sự cố' } },
      }),
    ).toBe(1);

    // The hotel's side: the owner or staff with REFUND, once.
    const desk = await t.signInStaff(h.hotelId, 'desk@hotel.test', [
      'FRONT_DESK',
    ]);
    await t
      .api()
      .post(`/api/v1/bookings/${booking.id}/dispute/respond`)
      .set(auth(desk.token))
      .send({ response: 'Khách tới muộn, phòng đã giao cho đoàn khác.' })
      .expect(403);
    await t
      .api()
      .post(`/api/v1/bookings/${booking.id}/dispute/respond`)
      .set(auth(h.token))
      .send({ response: 'Khách tới muộn, phòng đã giao cho đoàn khác.' })
      .expect(200);
    const twice = await t
      .api()
      .post(`/api/v1/bookings/${booking.id}/dispute/respond`)
      .set(auth(h.token))
      .send({ response: 'Một lần nữa cho chắc chắn.' })
      .expect(409);
    expect(twice.body.code).toBe('DISPUTE_STATUS_CONFLICT');

    const manager = await t.signIn('PLATFORM_MANAGER', 'pm@stayreco.test');
    const queue = await t
      .api()
      .get('/api/v1/disputes')
      .set(auth(manager.token))
      .expect(200);
    expect(queue.body.data).toHaveLength(1);
    const id = queue.body.data[0].id as string;
    expect(queue.body.data[0].hotelResponse).toContain('đoàn khác');
    // The manager finds the case by the phone the customer gives, typed any way.
    const search = async (text: string) =>
      (
        (
          await t
            .api()
            .get(`/api/v1/disputes?search=${encodeURIComponent(text)}`)
            .set(auth(manager.token))
            .expect(200)
        ).body as { data: { id: string }[] }
      ).data.map((d) => d.id);
    expect(await search('+84 905 123 456')).toEqual([id]);
    expect(await search('0999999999')).toEqual([]);

    // More than was paid is refused; the hotel cannot decide its own case.
    await resolve(manager.token, id, {
      decision: 'CUSTOMER',
      refundAmount: 2000001,
      note: 'Hoàn toàn bộ',
    }).expect(400);
    await resolve(h.token, id, { decision: 'HOTEL', note: 'Không' }).expect(
      403,
    );

    const decided = await resolve(manager.token, id, {
      decision: 'CUSTOMER',
      refundAmount: 2000000,
      note: 'Khách sạn xác nhận đã giao phòng cho người khác.',
    }).expect(200);
    expect(decided.body.data).toMatchObject({
      status: 'RESOLVED_FOR_CUSTOMER',
      refundAmount: 2000000,
      refundable: 0,
      bookingStatus: 'CANCELLED',
    });
    expect(await wallets(h.hotelId, me.id)).toEqual({
      hotelPending: 0,
      hotelAvailable: 0,
      customerAvailable: 2000000,
    });
    const invoice = await t.prisma.invoice.findUniqueOrThrow({
      where: { bookingId: booking.id },
    });
    expect(invoice.paymentStatus).toBe('REFUNDED');
    // The nights go back on sale, and the partner has a compliance case.
    expect(
      await t.prisma.roomCalendars.count({ where: { bookingId: booking.id } }),
    ).toBe(0);
    const cases = await t.prisma.policyViolation.findMany({
      where: { hotelPartnerId: h.id },
    });
    expect(cases).toMatchObject([
      { violationType: 'BOOKING_DISPUTE', severity: 'HIGH' },
    ]);

    const late = await resolve(manager.token, id, {
      decision: 'HOTEL',
      note: 'Đổi ý',
    }).expect(409);
    expect(late.body.code).toBe('DISPUTE_STATUS_CONFLICT');
    const mine = await t
      .api()
      .get(`/api/v1/bookings/${booking.id}/dispute`)
      .set(auth(me.token))
      .expect(200);
    expect(mine.body.data.resolutionNote).toContain('giao phòng');
  });

  it('holds back the settlement of a disputed no-show until the platform decides', async () => {
    const h = await hotel();
    const me = await t.signIn('CUSTOMER', 'guest@mail.test');
    const booking = await paidBooking(me.token, h.roomTypeId);
    await shift(booking.id, 32); // checks out today
    expect(
      await t.app.get(NoShowService).markDue(vietnamDateTime(day(0), '12:00')),
    ).toBe(1);

    await dispute(me.token, booking.id, {
      reason: 'WRONG_NO_SHOW',
      description: 'Tôi đã ở 2 đêm, lễ tân quên bấm nhận phòng.',
    }).expect(201);
    const settlement = t.app.get(SettlementService);
    const later = new Date(Date.now() + 3 * DAY);
    expect(await settlement.settleDue(later)).toBe(0);

    const manager = await t.signIn('PLATFORM_MANAGER', 'pm@stayreco.test');
    const { body } = await t
      .api()
      .get(`/api/v1/bookings/${booking.id}/dispute`)
      .set(auth(manager.token))
      .expect(200);
    await resolve(manager.token, body.data.id as string, {
      decision: 'HOTEL',
      note: 'Camera cho thấy khách không tới.',
    }).expect(200);
    // Decided for the hotel: nothing moved, and the booking settles as usual (2,000,000 - 8 % commission).
    expect(await settlement.settleDue(later)).toBe(1);
    expect(await wallets(h.hotelId, me.id)).toEqual({
      hotelPending: 0,
      hotelAvailable: 1840000,
      customerAvailable: 0,
    });
    expect(await t.prisma.policyViolation.count()).toBe(0);
  });

  it('rewrites a no-show the customer won: stayed, or turned away at the desk', async () => {
    if (
      !(await t.prisma.loyaltyProgram.findFirst({ where: { hotelId: null } }))
    ) {
      await t.prisma.loyaltyProgram.create({
        data: { name: 'StayMiles', pointsPerCurrency: 0.001, pointValue: 100 },
      });
    }
    const h = await hotel();
    const h2 = await hotel('owner2@hotel.test');
    const manager = await t.signIn('PLATFORM_MANAGER', 'pm@stayreco.test');
    const stayed = await t.signIn('CUSTOMER', 'stayed@mail.test');
    const refused = await t.signIn('CUSTOMER', 'refused@mail.test');
    const a = await paidBooking(stayed.token, h.roomTypeId);
    const b = await paidBooking(refused.token, h2.roomTypeId);
    // Both checked out yesterday, never checked in, and were marked at yesterday's check-out time: a mark at today's
    // 12:00 would sit after the decision in the timeline whenever the test runs in the morning.
    await shift(a.id, 33);
    await shift(b.id, 33);
    expect(
      await t.app.get(NoShowService).markDue(vietnamDateTime(day(-1), '12:00')),
    ).toBe(2);
    const opened = async (token: string, bookingId: string) => {
      await dispute(token, bookingId, {
        reason: 'WRONG_NO_SHOW',
        description: 'Tôi đã tới khách sạn.',
      }).expect(201);
      const res = await t
        .api()
        .get(`/api/v1/bookings/${bookingId}/dispute`)
        .set(auth(manager.token))
        .expect(200);
      return res.body.data.id as string;
    };
    const bookingOf = async (token: string, bookingId: string) =>
      (
        await t
          .api()
          .get(`/api/v1/bookings/${bookingId}`)
          .set(auth(token))
          .expect(200)
      ).body.data as { status: string; timeline: { event: string }[] };
    const points = async (customerId: string) =>
      (await t.prisma.loyaltyAccount.findFirst({ where: { customerId } }))
        ?.pointsBalance ?? 0;

    // A no-show decided for the customer must say what happened; a decision for the hotel must not.
    const first = await opened(stayed.token, a.id);
    await resolve(manager.token, first, {
      decision: 'CUSTOMER',
      refundAmount: 2000000,
      note: 'Khách đúng.',
    }).expect(400);
    await resolve(manager.token, first, {
      decision: 'HOTEL',
      outcome: 'STAYED',
      note: 'Khách sai.',
    }).expect(400);

    // The guest stayed, the desk forgot to check them in: the stay is completed and earns its points, no refund.
    const kept = await resolve(manager.token, first, {
      decision: 'CUSTOMER',
      outcome: 'STAYED',
      note: 'Sổ giao ca ghi khách đã ở phòng 302.',
    }).expect(200);
    expect(kept.body.data).toMatchObject({
      status: 'RESOLVED_FOR_CUSTOMER',
      outcome: 'STAYED',
      refundAmount: null,
      bookingStatus: 'COMPLETED',
    });
    const stay = await bookingOf(stayed.token, a.id);
    expect(stay.status).toBe('COMPLETED');
    expect(stay.timeline.at(-1)?.event).toBe('STAY_RESTORED');
    expect(await points(stayed.id)).toBe(2000);
    expect(await wallets(h.hotelId, stayed.id)).toMatchObject({
      customerAvailable: 0,
    });

    // The guest came and was refused: refunded in full, cancelled, no longer a no-show.
    const second = await opened(refused.token, b.id);
    const refunded = await resolve(manager.token, second, {
      decision: 'CUSTOMER',
      outcome: 'TURNED_AWAY',
      refundAmount: 2000000,
      note: 'Khách sạn đã bán phòng cho người khác.',
    }).expect(200);
    expect(refunded.body.data).toMatchObject({
      outcome: 'TURNED_AWAY',
      refundAmount: 2000000,
      bookingStatus: 'CANCELLED',
    });
    const gone = await bookingOf(refused.token, b.id);
    expect(gone.status).toBe('CANCELLED');
    expect(gone.timeline.map((e) => e.event)).toContain('TURNED_AWAY');
    expect(await points(refused.id)).toBe(0);
    expect(await wallets(h2.hotelId, refused.id)).toMatchObject({
      customerAvailable: 2000000,
    });
  });

  it('takes a refund decided after settlement from the available balance, below zero if it must', async () => {
    const h = await hotel();
    const me = await t.signIn('CUSTOMER', 'guest@mail.test');
    const booking = await paidBooking(me.token, h.roomTypeId);
    await shift(booking.id, 32);
    await t.app.get(NoShowService).markDue(vietnamDateTime(day(0), '12:00'));
    await t.app
      .get(SettlementService)
      .settleDue(new Date(Date.now() + 2 * DAY));
    expect((await wallets(h.hotelId, me.id)).hotelAvailable).toBe(1840000);

    await dispute(me.token, booking.id, noRoom).expect(201);
    const manager = await t.signIn('PLATFORM_MANAGER', 'pm@stayreco.test');
    const { body } = await t
      .api()
      .get('/api/v1/disputes')
      .set(auth(manager.token))
      .expect(200);
    await resolve(manager.token, body.data[0].id as string, {
      decision: 'CUSTOMER',
      refundAmount: 2000000,
      note: 'Khách sạn bán trùng phòng.',
    }).expect(200);

    // The hotel paid the commission and gives back the whole stay: 160,000 below zero, so it cannot withdraw
    // until later stays cover it. The ledger still balances.
    expect(await wallets(h.hotelId, me.id)).toEqual({
      hotelPending: 0,
      hotelAvailable: -160000,
      customerAvailable: 2000000,
    });
    const hotelWallet = await t.prisma.wallet.findUniqueOrThrow({
      where: { hotelId: h.hotelId },
    });
    const { _sum } = await t.prisma.walletTransaction.aggregate({
      where: { walletId: hotelWallet.walletId },
      _sum: { amount: true },
    });
    expect(Number(_sum.amount)).toBe(-160000);
  });

  it('lets a customer whose refund was refused before the stay take it to the platform', async () => {
    const h = await hotel();
    const me = await t.signIn('CUSTOMER', 'guest@mail.test');
    const booking = await paidBooking(me.token, h.roomTypeId);
    await t
      .api()
      .post(`/api/v1/bookings/${booking.id}/cancel`)
      .set(auth(me.token))
      .send({ reason: 'Plans changed' })
      .expect(200);
    // Waiting for the hotel: not yet.
    await dispute(me.token, booking.id, {
      reason: 'REFUND_REFUSED',
      description: 'Khách sạn không trả lời yêu cầu hoàn tiền.',
    }).expect(409);
    await t
      .api()
      .post(`/api/v1/bookings/${booking.id}/reject-refund`)
      .set(auth(h.token))
      .send({ code: 'FRAUD_SUSPECTED', note: 'Không có bằng chứng gì cả' })
      .expect(200);

    await dispute(me.token, booking.id, {
      reason: 'REFUND_REFUSED',
      description: 'Tôi huỷ trong hạn miễn phí mà bị từ chối.',
    }).expect(201);
  });

  it('shows the manager what the records say, and which side they point to', async () => {
    const h = await hotel();
    const me = await t.signIn('CUSTOMER', 'guest@mail.test');
    const manager = await t.signIn('PLATFORM_MANAGER', 'pm@stayreco.test');
    const factsOf = async (bookingId: string) => {
      const res = await t
        .api()
        .get(`/api/v1/bookings/${bookingId}/dispute`)
        .set(auth(manager.token))
        .expect(200);
      return res.body.data.facts as {
        lines: { text: string; favours: string | null }[];
        suggestion: string | null;
      };
    };

    // The desk looked the booking up, then the owner marked a no-show: the guest was there.
    const seen = await paidBooking(me.token, h.roomTypeId);
    await shift(seen.id, 31); // checked in yesterday
    await t
      .api()
      .get(`/api/v1/hotels/${h.hotelId}/bookings/lookup`)
      .query({ code: seen.code })
      .set(auth(h.token))
      .expect(200);
    await t
      .api()
      .post(`/api/v1/bookings/${seen.id}/no-show`)
      .set(auth(h.token))
      .expect(200);
    await dispute(me.token, seen.id, {
      reason: 'WRONG_NO_SHOW',
      description: 'Lễ tân đã quét mã của tôi rồi bảo chờ.',
    }).expect(201);
    // A lookup after the no-show proves nothing about the guest being there in time.
    await t
      .api()
      .get(`/api/v1/hotels/${h.hotelId}/bookings/lookup`)
      .query({ code: seen.code })
      .set(auth(h.token))
      .expect(200);
    const forGuest = await factsOf(seen.id);
    expect(forGuest.suggestion).toBe('CUSTOMER');
    expect(forGuest.lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          favours: 'CUSTOMER',
          text: expect.stringContaining('quét mã của đơn 1 lượt'),
        }),
        expect.objectContaining({
          favours: null,
          text: expect.stringContaining('1 lần tra cứu sau thời điểm đó'),
        }),
        expect.objectContaining({
          text: expect.stringContaining('chủ khách sạn'),
        }),
      ]),
    );
    // The customer and the hotel never see the facts.
    const mine = await t
      .api()
      .get(`/api/v1/bookings/${seen.id}/dispute`)
      .set(auth(me.token))
      .expect(200);
    expect(mine.body.data.facts).toBeNull();

    // Nobody ever looked it up and the hotel answered: the records point to the hotel.
    const other = await t.signIn('CUSTOMER', 'other@mail.test');
    const unseen = await paidBooking(other.token, h.roomTypeId);
    await shift(unseen.id, 33); // left yesterday, nights clear of the first booking
    await t.app.get(NoShowService).markDue(vietnamDateTime(day(0), '12:00'));
    await dispute(other.token, unseen.id, {
      reason: 'WRONG_NO_SHOW',
      description: 'Tôi đã tới nhưng bị ghi không đến.',
    }).expect(201);
    await t
      .api()
      .post(`/api/v1/bookings/${unseen.id}/dispute/respond`)
      .set(auth(h.token))
      .send({ response: 'Không có ai tới quầy với mã đơn này.' })
      .expect(200);
    const forHotel = await factsOf(unseen.id);
    expect(forHotel.suggestion).toBe('HOTEL');
    expect(forHotel.lines.map((l) => l.text)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('chưa từng tra cứu'),
        expect.stringContaining('hệ thống'),
      ]),
    );

    // A hotel silent for two days lets the customer's account stand.
    await t.prisma.bookingDispute.updateMany({
      where: { bookingId: seen.id },
      data: { createdAt: new Date(Date.now() - 50 * 3_600_000) },
    });
    const silent = await factsOf(seen.id);
    expect(silent.lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          favours: 'CUSTOMER',
          text: expect.stringContaining('chưa giải trình sau 50 giờ'),
        }),
      ]),
    );
  });

  it('takes proof files from both sides, shows each side its own, and asks for more', async () => {
    const h = await hotel();
    const me = await t.signIn('CUSTOMER', 'guest@mail.test');
    const manager = await t.signIn('PLATFORM_MANAGER', 'pm@stayreco.test');
    const booking = await paidBooking(me.token, h.roomTypeId);
    await shift(booking.id, 30); // arrives today
    const upload = async (token: string, file: Buffer, name: string) => {
      const res = await t
        .api()
        .post('/api/v1/disputes/evidence')
        .set(auth(token))
        .attach('file', file, name)
        .expect(201);
      return res.body.data as {
        id: string;
        side: string | null;
        sha256: string;
        contentType: string;
      };
    };
    const read = async (token: string) =>
      (
        await t
          .api()
          .get(`/api/v1/bookings/${booking.id}/dispute`)
          .set(auth(token))
          .expect(200)
      ).body.data as {
        id: string;
        evidence: { id: string; side: string; supplement: boolean }[];
        evidenceRequest: { from: string; dueAt: string } | null;
        hotelAddendum: string | null;
        facts: { lines: { text: string; favours: string | null }[] } | null;
      };
    const link = (token: string, evidenceId: string) =>
      t
        .api()
        .get(`/api/v1/bookings/${booking.id}/dispute/evidence/${evidenceId}`)
        .set(auth(token));

    // A text file is not proof.
    await t
      .api()
      .post('/api/v1/disputes/evidence')
      .set(auth(me.token))
      .attach('file', FILES.text, 'note.txt')
      .expect(400);
    const photo = await upload(me.token, FILES.jpg, 'quay-le-tan.jpg');
    expect(photo).toMatchObject({ side: null, contentType: 'image/jpeg' });
    expect(photo.sha256).toMatch(/^[0-9a-f]{64}$/);

    const opened = await dispute(me.token, booking.id, {
      ...noRoom,
      evidence: [photo.id],
    }).expect(201);
    expect(opened.body.data.evidence).toEqual([
      expect.objectContaining({ id: photo.id, side: 'CUSTOMER' }),
    ]);

    // The hotel cannot attach the customer's file, nor the same file twice.
    const respond = (body: object) =>
      t
        .api()
        .post(`/api/v1/bookings/${booking.id}/dispute/respond`)
        .set(auth(h.token))
        .send(body);
    const stolen = await respond({
      response: 'Khách tới lúc phòng đã giao cho người khác.',
      evidence: [photo.id],
    }).expect(400);
    expect(stolen.body.details[0].field).toBe('evidence.0');
    const shift1 = await upload(h.token, FILES.pdf, 'so-giao-ca.pdf');
    await respond({
      response: 'Sổ giao ca cho thấy khách không tới quầy.',
      evidence: [shift1.id],
    }).expect(200);

    // Each side sees only its own files; the manager sees both and opens any.
    expect((await read(me.token)).evidence.map((e) => e.id)).toEqual([
      photo.id,
    ]);
    expect((await read(h.token)).evidence.map((e) => e.id)).toEqual([
      shift1.id,
    ]);
    const full = await read(manager.token);
    expect(full.evidence.map((e) => e.side)).toEqual(['CUSTOMER', 'HOTEL']);
    expect(full.facts!.lines.map((l) => l.text)).toEqual(
      expect.arrayContaining([
        // The type booked, not the whole hotel, with the room held for this booking.
        expect.stringMatching(
          /loại .+: đã bán 1\/4 phòng\. 1 phòng .+ giữ cho đơn này/,
        ),
        expect.stringContaining('Khách gửi 1 tệp'),
        expect.stringContaining('kèm 1 tệp'),
      ]),
    );
    await link(manager.token, shift1.id).expect(200);
    await link(me.token, photo.id).expect(200);
    await link(me.token, shift1.id).expect(404);

    // Nothing asked yet: nothing to supplement.
    const supplement = (token: string, body: object) =>
      t
        .api()
        .post(`/api/v1/bookings/${booking.id}/dispute/evidence`)
        .set(auth(token))
        .send(body);
    const unasked = await supplement(h.token, {
      note: 'Gửi thêm ảnh camera sảnh.',
    }).expect(409);
    expect(unasked.body.code).toBe('DISPUTE_STATUS_CONFLICT');

    // The manager asks the hotel: only the hotel sees the request, only it can answer.
    const askHotel = () =>
      t
        .api()
        .post(`/api/v1/disputes/${full.id}/request-evidence`)
        .set(auth(manager.token))
        .send({
          from: 'HOTEL',
          note: 'Gửi ảnh camera sảnh từ 14:00 đến 16:00 ngày nhận phòng.',
        })
        .expect(200);
    await askHotel();
    expect((await read(me.token)).evidenceRequest).toBeNull();
    expect((await read(h.token)).evidenceRequest).toMatchObject({
      from: 'HOTEL',
    });
    await supplement(me.token, { note: 'Tôi gửi thêm ảnh.' }).expect(409);
    const camera = await upload(h.token, FILES.png, 'camera.png');
    await supplement(h.token, {
      note: 'Ảnh camera sảnh lúc 15:05, không có khách nào tới quầy.',
      evidence: [camera.id],
    }).expect(200);
    const after = await read(h.token);
    expect(after.evidenceRequest).toBeNull();
    expect(after.hotelAddendum).toContain('Ảnh camera sảnh lúc 15:05');
    // Kept apart from what came with the answer.
    expect(after.evidence.map((e) => e.supplement)).toEqual([false, true]);

    // Asked again and silent for two days: that counts against the hotel.
    await askHotel();
    await t.prisma.bookingDispute.update({
      where: { disputeId: full.id },
      data: { evidenceRequestedAt: new Date(Date.now() - 50 * 3_600_000) },
    });
    expect((await read(manager.token)).facts!.lines).toEqual(
      expect.arrayContaining([
        {
          favours: 'CUSTOMER',
          text: expect.stringContaining('chưa bổ sung bằng chứng'),
        },
      ]),
    );
  });

  it('keeps points to the money a stay still paid, and gives a deadline to decide', async () => {
    if (
      !(await t.prisma.loyaltyProgram.findFirst({ where: { hotelId: null } }))
    ) {
      await t.prisma.loyaltyProgram.create({
        data: { name: 'StayMiles', pointsPerCurrency: 0.001, pointValue: 100 },
      });
    }
    const h = await hotel();
    const manager = await t.signIn('PLATFORM_MANAGER', 'pm@stayreco.test');
    const balance = async (customerId: string) =>
      (await t.prisma.loyaltyAccount.findFirst({ where: { customerId } }))
        ?.pointsBalance ?? 0;
    const stay = async (bookingId: string, step: 'check-in' | 'check-out') =>
      t
        .api()
        .post(`/api/v1/bookings/${bookingId}/${step}`)
        .set(auth(h.token))
        .send({})
        .expect(200);
    const decide = async (bookingId: string, refundAmount: number) => {
      const opened = await t
        .api()
        .get(`/api/v1/bookings/${bookingId}/dispute`)
        .set(auth(manager.token))
        .expect(200);
      await resolve(manager.token, opened.body.data.id, {
        decision: 'CUSTOMER',
        refundAmount,
        note: 'Phòng không đúng mô tả.',
      }).expect(200);
    };
    const other = {
      reason: 'OTHER',
      description: 'Phòng không có nước nóng suốt kỳ ở.',
    };

    // Booked first, then moved, so each holds its own room.
    const during = await t.signIn('CUSTOMER', 'during@mail.test');
    const after = await t.signIn('CUSTOMER', 'after@mail.test');
    const late = await t.signIn('CUSTOMER', 'late@mail.test');
    const a = await paidBooking(during.token, h.roomTypeId);
    const b = await paidBooking(after.token, h.roomTypeId);
    const c = await paidBooking(late.token, h.roomTypeId);
    await shift(a.id, 31); // checked in yesterday, leaves tomorrow
    await shift(b.id, 31);
    await shift(c.id, 30); // arrives today

    // Refunded 500,000 during the stay: check-out earns on the 1,500,000 left, not on 2,000,000.
    await stay(a.id, 'check-in');
    const opened = await dispute(during.token, a.id, other).expect(201);
    // Five working days to decide; nothing late yet.
    const decideBy = new Date(opened.body.data.decideBy as string);
    expect(decideBy.getTime() - Date.now()).toBeGreaterThan(5 * DAY - 60_000);
    expect(opened.body.data.overdueDays).toBe(0);
    await decide(a.id, 500000);
    await stay(a.id, 'check-out');
    expect(await balance(during.id)).toBe(1500);

    // A completed stay refunded half: half its points go back, written in the history.
    await stay(b.id, 'check-in');
    await stay(b.id, 'check-out');
    expect(await balance(after.id)).toBe(2000);
    await dispute(after.token, b.id, other).expect(201);
    await decide(b.id, 1000000);
    expect(await balance(after.id)).toBe(1000);
    const history = await t
      .api()
      .get('/api/v1/me/loyalty/entries')
      .set(auth(after.token))
      .expect(200);
    expect(history.body.data[0]).toMatchObject({
      kind: 'REVOKED',
      points: -1000,
    });

    // Still open a week later: overdue, and counted on the manager's overview.
    await dispute(late.token, c.id, noRoom).expect(201);
    await t.prisma.bookingDispute.updateMany({
      where: { bookingId: c.id },
      data: { createdAt: new Date(Date.now() - 9 * DAY) },
    });
    const overdue = await t
      .api()
      .get(`/api/v1/bookings/${c.id}/dispute`)
      .set(auth(late.token))
      .expect(200);
    expect(overdue.body.data.overdueDays).toBeGreaterThan(0);
    const overview = await t
      .api()
      .get('/api/v1/platform/stats/overview')
      .set(auth(manager.token))
      .expect(200);
    expect(overview.body.data.queue.disputes).toMatchObject({
      open: 1,
      overdue: 1,
    });
  });

  it('closes a week after the check-out date', async () => {
    const h = await hotel();
    const me = await t.signIn('CUSTOMER', 'guest@mail.test');
    const booking = await paidBooking(me.token, h.roomTypeId);
    await shift(booking.id, 32 + 8);
    const res = await dispute(me.token, booking.id, noRoom).expect(409);
    expect(res.body.code).toBe('DISPUTE_NOT_ALLOWED');
  });
});
