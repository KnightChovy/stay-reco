import { createTestApp } from './helpers';

describe('Marketing content and approval (e2e)', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let king: string;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const idOf = (res: { body: unknown }) =>
    (res.body as { data: { id: string } }).data.id;
  const day = (days: number) =>
    new Date(Date.now() + 7 * 3_600_000 + days * 86_400_000)
      .toISOString()
      .slice(0, 10);

  /** An ACTIVE hotel with one room type and two rooms. */
  const hotel = async (email = 'owner@hotel.test') => {
    const partner = await t.signIn('HOTEL_PARTNER', email);
    const created = await t
      .api()
      .post('/api/v1/hotels')
      .set(auth(partner.token))
      .send({
        name: 'An Nhiên Riverside',
        address: '1 Bạch Đằng',
        city: 'Đà Nẵng',
        email: `contact-${email}`,
        checkInTime: '14:00',
      })
      .expect(201);
    const hotelId = idOf(created);
    await t
      .api()
      .put(`/api/v1/hotels/${hotelId}/room-config`)
      .set(auth(partner.token))
      .send({ totalRooms: 20, basePrice: 1000000 })
      .expect(200);
    const typeRes = await t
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
    const roomTypeId = idOf(typeRes);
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

  const generate = (token: string, hotelId: string, body: object = {}) =>
    t
      .api()
      .post(`/api/v1/hotels/${hotelId}/marketing-content/generate`)
      .set(auth(token))
      .send({ contentType: 'POST', brief: 'Cuối tuần còn phòng', ...body });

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
    t.ai.answer = {
      title: 'Cuối tuần bên sông Hàn',
      body: 'Mình còn vài phòng hướng biển cho cuối tuần này, bạn ghé nhé.',
    };
  });

  afterAll(async () => {
    await t.app.close();
  });

  describe('Generating', () => {
    it('writes a draft and sends the brand voice to the model', async () => {
      const h = await hotel();
      await t
        .api()
        .patch(`/api/v1/hotels/${h.hotelId}/brand-voice`)
        .set(auth(h.token))
        .send({ summary: 'Ấm áp, xưng "mình"', forbiddenWords: 'đẳng cấp' })
        .expect(200);

      const res = await generate(h.token, h.hotelId).expect(201);
      expect(res.body.data).toMatchObject({
        status: 'DRAFT',
        contentType: 'POST',
        title: 'Cuối tuần bên sông Hàn',
      });

      const call = t.ai.calls.at(-1)!;
      expect(call.purpose).toBe('marketing-content');
      expect(call.system).toContain('xưng "mình"');
      expect(call.system).toContain('đẳng cấp');
      expect(call.prompt).toContain('Cuối tuần còn phòng');
    });

    it('still writes for a hotel that has set no voice up', async () => {
      const h = await hotel();
      await generate(h.token, h.hotelId).expect(201);
      expect(t.ai.calls.at(-1)!.system).toContain('no brand voice');
    });

    it('shapes the brief by platform', async () => {
      const h = await hotel();
      await generate(h.token, h.hotelId, { platform: 'TIKTOK' }).expect(201);
      expect(t.ai.calls.at(-1)!.prompt).toContain('TikTok');
    });

    it('tells the model never to invent a price or a date', async () => {
      const h = await hotel();
      await generate(h.token, h.hotelId).expect(201);
      expect(t.ai.calls.at(-1)!.system).toContain('Never invent a fact');
    });

    it('refuses a hotel over its budget, without calling the model', async () => {
      const h = await hotel();
      t.ai.budgetLeft = 0;
      const res = await generate(h.token, h.hotelId);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('AI_BUDGET_EXCEEDED');
      expect(t.ai.calls).toHaveLength(0);
    });
  });

  describe('Choosing between variants', () => {
    const variants = (token: string, hotelId: string, body: object = {}) =>
      t
        .api()
        .post(`/api/v1/hotels/${hotelId}/marketing-content/variants`)
        .set(auth(token))
        .send({ contentType: 'POST', brief: 'Cuối tuần còn phòng', ...body });

    beforeEach(() => {
      t.ai.answer = {
        variants: [
          {
            title: 'Sông Hàn gọi',
            // A model that slips puts a link and the hashtags in the text anyway.
            body: 'Bản một. Đặt tại https://example.com/x\n\n#SongHan #StayReco',
            hashtags: ['#SongHan', 'Đà Nẵng', '#StayReco'],
          },
          { title: '', body: 'Bản hai.' },
          { title: 'Cuối tuần', body: 'Bản ba.' },
          { title: 'Thừa', body: 'Bản bốn, model viết dư.' },
        ],
      };
    });

    it('writes three versions in one call and saves none of them', async () => {
      const h = await hotel();
      const staff = await t.signInStaff(h.hotelId, 'staff@hotel.test', [
        'MARKETING',
      ]);

      const res = await variants(staff.token, h.hotelId, {
        platform: 'INSTAGRAM',
      }).expect(200);

      expect(res.body.data).toEqual([
        {
          title: 'Sông Hàn gọi',
          body: 'Bản một. Đặt tại',
          hashtags: ['#SongHan', '#ĐàNẵng', '#StayReco'],
        },
        { title: null, body: 'Bản hai.', hashtags: [] },
        { title: 'Cuối tuần', body: 'Bản ba.', hashtags: [] },
      ]);
      expect(t.ai.calls).toHaveLength(1);
      const call = t.ai.calls[0];
      expect(call.purpose).toBe('marketing-variants');
      expect(call.prompt).toContain('Instagram');
      expect(call.prompt).toContain('3 different versions');
      expect(call.system).toContain('Never invent a fact');
      expect(call.system).toContain('Never write a URL');
      expect(call.prompt).toContain('hashtags');
      expect(await t.prisma.marketingContent.count()).toBe(0);
    });

    it('saves the hashtags and the link staff chose, and lets them be changed or removed', async () => {
      const h = await hotel();
      const page = `http://localhost:3001/hotels/${h.hotelId}`;
      const created = await t
        .api()
        .post(`/api/v1/hotels/${h.hotelId}/marketing-content`)
        .set(auth(h.token))
        .send({
          contentType: 'POST',
          body: 'Bản một.',
          hashtags: ['ĐàNẵng', '#StayReco'],
          linkUrl: page,
        })
        .expect(201);
      expect(created.body.data).toMatchObject({
        hashtags: ['#ĐàNẵng', '#StayReco'],
        linkUrl: page,
      });
      const id = idOf(created);

      const edited = await t
        .api()
        .patch(`/api/v1/marketing-content/${id}`)
        .set(auth(h.token))
        .send({ hashtags: [], linkUrl: null })
        .expect(200);
      expect(edited.body.data).toMatchObject({
        hashtags: [],
        linkUrl: null,
        body: 'Bản một.',
      });

      // A piece written before the fields existed has none.
      const plain = await t
        .api()
        .post(`/api/v1/hotels/${h.hotelId}/marketing-content`)
        .set(auth(h.token))
        .send({ contentType: 'POST', body: 'Bản hai. #DaNang' })
        .expect(201);
      expect(plain.body.data).toMatchObject({ hashtags: [], linkUrl: null });
    });

    it('refuses a link away from StayReco and more than ten hashtags, on the field', async () => {
      const h = await hotel();
      const send = (body: object) =>
        t
          .api()
          .post(`/api/v1/hotels/${h.hotelId}/marketing-content`)
          .set(auth(h.token))
          .send({ contentType: 'POST', body: 'Bản một.', ...body })
          .expect(400);

      const away = await send({ linkUrl: 'https://example.com/hotels/1' });
      expect(away.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [
          {
            field: 'linkUrl',
            message: 'the link must point to the StayReco site',
          },
        ],
      });
      const many = await send({
        hashtags: Array.from({ length: 11 }, (_, i) => `#tag${i}`),
      });
      expect(many.body.details).toEqual([
        { field: 'hashtags', message: 'at most 10 hashtags' },
      ]);
      const spaced = await send({ hashtags: ['#Đà Nẵng'] });
      expect(spaced.body.details).toEqual([
        {
          field: 'hashtags',
          message: 'a hashtag has letters, digits and _ only',
        },
      ]);
      expect(await t.prisma.marketingContent.count()).toBe(0);
    });

    it('saves the version staff picked as a draft', async () => {
      const h = await hotel();
      const staff = await t.signInStaff(h.hotelId, 'staff@hotel.test', [
        'MARKETING',
      ]);

      const res = await t
        .api()
        .post(`/api/v1/hotels/${h.hotelId}/marketing-content`)
        .set(auth(staff.token))
        .send({ contentType: 'POST', title: 'Sông Hàn gọi', body: 'Bản một.' })
        .expect(201);

      expect(res.body.data).toMatchObject({
        status: 'DRAFT',
        contentType: 'POST',
        title: 'Sông Hàn gọi',
        body: 'Bản một.',
        authorName: 'Staff',
      });
      // Saving a picked version is free: the model was paid for when the variants were written.
      expect(t.ai.calls).toHaveLength(0);
      const log = await t.prisma.auditLog.findFirstOrThrow({
        where: { action: 'CONTENT_CREATED' },
      });
      expect(log.newValue).toContain(idOf(res));
    });

    it('needs the MARKETING permission for both', async () => {
      const h = await hotel();
      const desk = await t.signInStaff(h.hotelId, 'desk@hotel.test', [
        'FRONT_DESK',
      ]);

      await variants(desk.token, h.hotelId).expect(403);
      await t
        .api()
        .post(`/api/v1/hotels/${h.hotelId}/marketing-content`)
        .set(auth(desk.token))
        .send({ contentType: 'POST', body: 'x' })
        .expect(403);
      expect(t.ai.calls).toHaveLength(0);
    });

    it('refuses a hotel over its budget', async () => {
      const h = await hotel();
      t.ai.budgetLeft = 0;
      const res = await variants(h.token, h.hotelId);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('AI_BUDGET_EXCEEDED');
    });
  });

  describe('The approval round trip', () => {
    it('goes draft, submitted, approved', async () => {
      const h = await hotel();
      const staff = await t.signInStaff(h.hotelId, 'staff@hotel.test', [
        'MARKETING',
      ]);
      const draft = await generate(staff.token, h.hotelId).expect(201);
      const id = idOf(draft);
      // The staff member who asked for it is on the record.
      expect(draft.body.data.authorName).toBe('Staff');

      const submitted = await t
        .api()
        .post(`/api/v1/marketing-content/${id}/submit`)
        .set(auth(staff.token))
        .expect(200);
      expect(submitted.body.data.status).toBe('PENDING_APPROVAL');

      const approved = await t
        .api()
        .post(`/api/v1/marketing-content/${id}/approve`)
        .set(auth(h.token))
        .expect(200);
      expect(approved.body.data.status).toBe('APPROVED');
    });

    it('keeps staff from approving their own writing', async () => {
      const h = await hotel();
      const staff = await t.signInStaff(h.hotelId, 'staff@hotel.test', [
        'MARKETING',
      ]);
      const id = idOf(await generate(staff.token, h.hotelId).expect(201));
      await t
        .api()
        .post(`/api/v1/marketing-content/${id}/submit`)
        .set(auth(staff.token))
        .expect(200);

      const res = await t
        .api()
        .post(`/api/v1/marketing-content/${id}/approve`)
        .set(auth(staff.token));
      expect(res.status).toBe(403);
    });

    it('sends content back with a reason the writer can read', async () => {
      const h = await hotel();
      const id = idOf(await generate(h.token, h.hotelId).expect(201));
      await t
        .api()
        .post(`/api/v1/marketing-content/${id}/submit`)
        .set(auth(h.token))
        .expect(200);

      await t
        .api()
        .post(`/api/v1/marketing-content/${id}/reject`)
        .set(auth(h.token))
        .send({ reason: 'Đừng nhắc giá, mình chưa chốt.' })
        .expect(200);

      const res = await t
        .api()
        .get(`/api/v1/marketing-content/${id}`)
        .set(auth(h.token))
        .expect(200);
      expect(res.body.data).toMatchObject({
        status: 'REJECTED',
        rejectedReason: 'Đừng nhắc giá, mình chưa chốt.',
      });
    });

    it('puts a rejected piece back to draft when it is edited', async () => {
      const h = await hotel();
      const id = idOf(await generate(h.token, h.hotelId).expect(201));
      await t
        .api()
        .post(`/api/v1/marketing-content/${id}/submit`)
        .set(auth(h.token))
        .expect(200);
      await t
        .api()
        .post(`/api/v1/marketing-content/${id}/reject`)
        .set(auth(h.token))
        .send({ reason: 'Viết lại' })
        .expect(200);

      const res = await t
        .api()
        .patch(`/api/v1/marketing-content/${id}`)
        .set(auth(h.token))
        .send({ body: 'Bản viết lại.' })
        .expect(200);
      expect(res.body.data).toMatchObject({
        status: 'DRAFT',
        body: 'Bản viết lại.',
      });
    });

    it('freezes the text while the owner is deciding on it', async () => {
      const h = await hotel();
      const id = idOf(await generate(h.token, h.hotelId).expect(201));
      await t
        .api()
        .post(`/api/v1/marketing-content/${id}/submit`)
        .set(auth(h.token))
        .expect(200);

      const edit = await t
        .api()
        .patch(`/api/v1/marketing-content/${id}`)
        .set(auth(h.token))
        .send({ body: 'Sửa khi đang chờ duyệt' });
      expect(edit.status).toBe(409);
      expect(edit.body.code).toBe('CONTENT_STATUS_CONFLICT');
    });

    it('sends an approved piece back for approval when it is edited, and tells the owner', async () => {
      const h = await hotel();
      const staff = await t.signInStaff(h.hotelId, 'staff@hotel.test', [
        'MARKETING',
      ]);
      const id = idOf(await generate(staff.token, h.hotelId).expect(201));
      await t
        .api()
        .post(`/api/v1/marketing-content/${id}/submit`)
        .set(auth(staff.token))
        .expect(200);
      await t
        .api()
        .post(`/api/v1/marketing-content/${id}/approve`)
        .set(auth(h.token))
        .expect(200);

      // An approved piece is still not deleted: it is the record of what the owner agreed to.
      await t
        .api()
        .delete(`/api/v1/marketing-content/${id}`)
        .set(auth(staff.token))
        .expect(409);

      const edit = await t
        .api()
        .patch(`/api/v1/marketing-content/${id}`)
        .set(auth(staff.token))
        .send({ body: 'Sửa một chữ sau khi duyệt.' })
        .expect(200);
      expect(edit.body.data).toMatchObject({
        status: 'DRAFT',
        body: 'Sửa một chữ sau khi duyệt.',
      });
      const log = await t.prisma.auditLog.findFirstOrThrow({
        where: { action: 'CONTENT_REOPENED' },
      });
      expect(JSON.parse(log.newValue!)).toMatchObject({
        contentId: id,
        hotelId: h.hotelId,
        cancelledSchedules: 0,
      });

      // Edited back to a draft, it goes the whole way round again, and the owner is told why it is back.
      expect(await t.prisma.notification.count()).toBe(0);
      await t
        .api()
        .post(`/api/v1/marketing-content/${id}/submit`)
        .set(auth(staff.token))
        .expect(200);
      const notice = await t.prisma.notification.findFirstOrThrow();
      expect(notice.userAccountId).toBe(h.id);
      expect(notice.message).toContain('đã được sửa sau khi duyệt');
      const approved = await t
        .api()
        .post(`/api/v1/marketing-content/${id}/approve`)
        .set(auth(h.token))
        .expect(200);
      expect(approved.body.data.status).toBe('APPROVED');
    });

    it('does not tell the owner about a piece that was never approved', async () => {
      const h = await hotel();
      const id = idOf(await generate(h.token, h.hotelId).expect(201));
      await t
        .api()
        .post(`/api/v1/marketing-content/${id}/submit`)
        .set(auth(h.token))
        .expect(200);
      expect(await t.prisma.notification.count()).toBe(0);
    });

    it('needs the MARKETING permission to edit an approved piece', async () => {
      const h = await hotel();
      const desk = await t.signInStaff(h.hotelId, 'desk@hotel.test', [
        'FRONT_DESK',
      ]);
      const id = idOf(await generate(h.token, h.hotelId).expect(201));
      for (const action of ['submit', 'approve']) {
        await t
          .api()
          .post(`/api/v1/marketing-content/${id}/${action}`)
          .set(auth(h.token))
          .expect(200);
      }
      await t
        .api()
        .patch(`/api/v1/marketing-content/${id}`)
        .set(auth(desk.token))
        .send({ body: 'x' })
        .expect(403);
    });

    it("keeps one hotel out of another's content", async () => {
      const h = await hotel();
      const other = await hotel('other@hotel.test');
      const id = idOf(await generate(h.token, h.hotelId).expect(201));

      const res = await t
        .api()
        .get(`/api/v1/marketing-content/${id}`)
        .set(auth(other.token));
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('CONTENT_NOT_FOUND');
    });
  });

  describe('Listing', () => {
    it('filters by status, which is what an approval queue needs', async () => {
      const h = await hotel();
      const waiting = idOf(await generate(h.token, h.hotelId).expect(201));
      await generate(h.token, h.hotelId).expect(201);
      await t
        .api()
        .post(`/api/v1/marketing-content/${waiting}/submit`)
        .set(auth(h.token))
        .expect(200);

      const res = await t
        .api()
        .get(
          `/api/v1/hotels/${h.hotelId}/marketing-content?status=PENDING_APPROVAL`,
        )
        .set(auth(h.token))
        .expect(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].id).toBe(waiting);
    });
  });

  describe('Ideas', () => {
    it('suggests the empty rooms and the running promotion, without calling the model', async () => {
      const h = await hotel();
      await t
        .api()
        .post(`/api/v1/hotels/${h.hotelId}/promotions`)
        .set(auth(h.token))
        .send({
          name: 'Giảm 10% cuối năm',
          discountType: 'PERCENTAGE',
          discountValue: 10,
        })
        .expect(201);

      const res = await t
        .api()
        .get(`/api/v1/hotels/${h.hotelId}/marketing-content/ideas`)
        .set(auth(h.token))
        .expect(200);

      const kinds = (res.body.data as { kind: string }[]).map((i) => i.kind);
      expect(kinds).toContain('FREE_ROOMS');
      expect(kinds).toContain('PROMOTION');
      // Suggestions are database queries; they must cost nothing.
      expect(t.ai.calls).toHaveLength(0);
    });

    it('drops the empty-rooms idea once every room is taken', async () => {
      const h = await hotel();
      const guest = await t.signIn('CUSTOMER', 'guest@mail.test');
      for (let i = 0; i < 2; i++) {
        await t
          .api()
          .post('/api/v1/bookings')
          .set(auth(guest.token))
          .send({
            roomTypeId: h.roomTypeId,
            checkIn: day(0),
            checkOut: day(2),
            rooms: 1,
            guests: 1,
            guestName: 'Nguyễn Văn A',
            contactPhone: '0905123456',
            expectedTotal: 2000000,
          })
          .expect(201);
      }

      const res = await t
        .api()
        .get(`/api/v1/hotels/${h.hotelId}/marketing-content/ideas`)
        .set(auth(h.token))
        .expect(200);
      const kinds = (res.body.data as { kind: string }[]).map((i) => i.kind);
      expect(kinds).not.toContain('FREE_ROOMS');
    });

    const ideasOf = async (h: { token: string; hotelId: string }) =>
      (
        await t
          .api()
          .get(`/api/v1/hotels/${h.hotelId}/marketing-content/ideas`)
          .set(auth(h.token))
          .expect(200)
      ).body.data as { kind: string; brief: string }[];

    it('does not count rooms under maintenance or nights the partner closed', async () => {
      const h = await hotel();
      const rooms = await t.prisma.room.findMany({
        where: { roomType: { hotelId: h.hotelId } },
        select: { roomId: true },
      });
      await t.prisma.room.update({
        where: { roomId: rooms[0].roomId },
        data: { status: 'MAINTENANCE' },
      });
      await t.prisma.roomCalendars.create({
        data: {
          roomId: rooms[1].roomId,
          date: new Date(`${day(3)}T00:00:00Z`),
          status: 'BLOCKED',
        },
      });

      expect((await ideasOf(h)).map((i) => i.kind)).not.toContain('FREE_ROOMS');
    });

    it('suggests only a discount any guest can have, with its terms in the brief', async () => {
      const h = await hotel();
      const create = (body: object) =>
        t
          .api()
          .post(`/api/v1/hotels/${h.hotelId}/promotions`)
          .set(auth(h.token))
          .send(body)
          .expect(201);
      await create({
        name: 'Giảm 15% cuối tuần',
        discountType: 'PERCENTAGE',
        discountValue: 15,
        minBookingAmount: 1500000,
        validTo: day(10),
      });
      const usedUp = await create({
        name: 'Đã hết lượt',
        discountType: 'PERCENTAGE',
        discountValue: 30,
        maxUses: 1,
      });
      await t.prisma.promotion.update({
        where: { promotionId: idOf(usedUp) },
        data: { currentUses: 1 },
      });
      // A campaign that handed out a personal code applies to that code only.
      const codeOnly = await create({
        name: 'Chỉ cho khách thân',
        discountType: 'PERCENTAGE',
        discountValue: 40,
      });
      const guest = await t.signIn('CUSTOMER', 'guest@mail.test');
      await t
        .api()
        .post(`/api/v1/promotions/${idOf(codeOnly)}/vouchers`)
        .set(auth(h.token))
        .send({ customerIds: [guest.id] })
        .expect(201);

      const promotion = (await ideasOf(h)).find((i) => i.kind === 'PROMOTION');
      expect(promotion?.brief).toContain('Giảm 15% cuối tuần');
      expect(promotion?.brief).toContain('1.500.000');
      expect(promotion?.brief).toContain(day(10));
    });

    it("puts the guest's own words in the brief, so the writer has praise to repeat", async () => {
      const h = await hotel();
      const guest = await t.signIn('CUSTOMER', 'guest@mail.test');
      const booking = await t
        .api()
        .post('/api/v1/bookings')
        .set(auth(guest.token))
        .send({
          roomTypeId: h.roomTypeId,
          checkIn: day(0),
          checkOut: day(2),
          rooms: 1,
          guests: 1,
          guestName: 'Nguyễn Văn A',
          contactPhone: '0905123456',
          expectedTotal: 2000000,
        })
        .expect(201);
      await t.prisma.review.create({
        data: {
          customerId: guest.id,
          hotelId: h.hotelId,
          bookingId: idOf(booking),
          overallRating: 4.8,
          content: 'Bữa sáng ngon, nhân viên lễ tân rất chu đáo',
        },
      });

      const review = (await ideasOf(h)).find((i) => i.kind === 'GREAT_REVIEW');
      expect(review?.brief).toContain(
        'Bữa sáng ngon, nhân viên lễ tân rất chu đáo',
      );
      expect(review?.brief.length).toBeLessThanOrEqual(500);
    });
  });

  describe('The StayReco blog', () => {
    /** A draft the owner writes by hand (no model call), sent and approved. */
    const approved = async (
      h: { token: string; hotelId: string },
      body: object,
    ) => {
      const created = await t
        .api()
        .post(`/api/v1/hotels/${h.hotelId}/marketing-content`)
        .set(auth(h.token))
        .send(body)
        .expect(201);
      const id = idOf(created);
      await t
        .api()
        .post(`/api/v1/marketing-content/${id}/submit`)
        .set(auth(h.token))
        .expect(200);
      await t
        .api()
        .post(`/api/v1/marketing-content/${id}/approve`)
        .set(auth(h.token))
        .expect(200);
      return id;
    };

    it('shows only approved articles put on the blog, by slug or id, with nothing of the workflow', async () => {
      const h = await hotel();
      const article = await approved(h, {
        contentType: 'BLOG',
        title: '48 giờ ở Hội An',
        body: '## Ngày một\n\nDạo **phố cổ** buổi sáng, ghé [chùa Cầu](https://example.test) rồi ăn cao lầu. '.repeat(
          30,
        ),
      });
      const post = await approved(h, {
        contentType: 'POST',
        body: 'Cuối tuần ở Đà Nẵng',
      });
      // Approved but not on the blog yet: nothing public.
      const before = await t.api().get('/api/v1/blog/posts').expect(200);
      expect(before.body.data).toEqual([]);

      const put = await t
        .api()
        .post(`/api/v1/marketing-content/${article}/publish-blog`)
        .set(auth(h.token))
        .expect(200);
      expect(put.body.data).toMatchObject({ status: 'PUBLISHED' });
      const slug = put.body.data.slug as string;
      expect(slug).toMatch(/^48-gio-o-hoi-an-[0-9a-f]{6}$/);
      expect(put.body.data.blogPublishedAt).not.toBeNull();

      // Twice, a POST, or something not approved: refused.
      await t
        .api()
        .post(`/api/v1/marketing-content/${article}/publish-blog`)
        .set(auth(h.token))
        .expect(409);
      await t
        .api()
        .post(`/api/v1/marketing-content/${post}/publish-blog`)
        .set(auth(h.token))
        .expect(409);
      const draft = idOf(
        await t
          .api()
          .post(`/api/v1/hotels/${h.hotelId}/marketing-content`)
          .set(auth(h.token))
          .send({ contentType: 'BLOG', title: 'Nháp', body: 'Chưa duyệt' })
          .expect(201),
      );
      await t
        .api()
        .post(`/api/v1/marketing-content/${draft}/publish-blog`)
        .set(auth(h.token))
        .expect(409);

      const list = await t.api().get('/api/v1/blog/posts').expect(200);
      expect(list.body.data).toHaveLength(1);
      expect(list.body.data[0]).toMatchObject({
        id: article,
        slug,
        title: '48 giờ ở Hội An',
        readingMinutes: 3,
        hotel: { id: h.hotelId, name: 'An Nhiên Riverside', city: 'Đà Nẵng' },
      });
      // No markdown left in the excerpt, links kept as their words.
      expect(list.body.data[0].excerpt).toMatch(
        /^Ngày một Dạo phố cổ buổi sáng, ghé chùa Cầu/,
      );
      expect(list.body.data[0].excerpt.length).toBeLessThanOrEqual(201);
      expect(list.body.meta).toMatchObject({
        total: 1,
        cities: [{ city: 'Đà Nẵng', count: 1 }],
      });
      for (const field of ['status', 'rejectedReason', 'hotelStaffId']) {
        expect(list.body.data[0]).not.toHaveProperty(field);
      }

      const bySlug = await t
        .api()
        .get(`/api/v1/blog/posts/${slug}`)
        .expect(200);
      expect(bySlug.body.data).toMatchObject({
        id: article,
        authorName: null,
        related: [],
        hotel: { reviewCount: 0, rating: null, fromPricePerNight: 1000000 },
      });
      await t.api().get(`/api/v1/blog/posts/${article}`).expect(200);
      const hidden = await t
        .api()
        .get(`/api/v1/blog/posts/${draft}`)
        .expect(404);
      expect(hidden.body.code).toBe('CONTENT_NOT_FOUND');

      // Filters, and a hotel taken off sale hides its articles.
      const elsewhere = await t
        .api()
        .get('/api/v1/blog/posts')
        .query({ city: 'Hà Nội' })
        .expect(200);
      expect(elsewhere.body.data).toEqual([]);
      const found = await t
        .api()
        .get('/api/v1/blog/posts')
        .query({ search: 'cao lầu' })
        .expect(200);
      expect(found.body.data).toHaveLength(1);
      await t.prisma.hotel.update({
        where: { hotelId: h.hotelId },
        data: { status: 'SUSPENDED' },
      });
      const gone = await t.api().get('/api/v1/blog/posts').expect(200);
      expect(gone.body.data).toEqual([]);
      await t.api().get(`/api/v1/blog/posts/${slug}`).expect(404);
    });
  });
});
