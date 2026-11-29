import { AlertDetectionService } from '../src/modules/alerts/alert-detection.service';
import { HoldExpiryService } from '../src/modules/bookings/hold-expiry.service';
import { PaymentConfirmationService } from '../src/modules/payments/payment-confirmation.service';
import { KnowledgeService } from '../src/modules/knowledge/knowledge.service';
import { readFileSync } from 'fs';
import { join } from 'path';
import { createTestApp } from './helpers';

/**
 * The articles the migration seeds. A test reset truncates them with the hotels (an article may belong to a hotel), so
 * they are written again from the migration itself: the tests search the very text the database ships with.
 */
const SEEDED_ARTICLES = (() => {
  const sql = readFileSync(
    join(
      __dirname,
      '../prisma/migrations/20261129120000_ai_settings_knowledge_inbox_alerts/migration.sql',
    ),
    'utf8',
  );
  const start = sql.indexOf('INSERT INTO "knowledge_article"');
  return sql.slice(start, sql.indexOf(';', sql.lastIndexOf('now())')) + 1);
})();

/**
 * The four SRS functions built on the assistant: the admin's AI settings (UC81, 3.16.8), the knowledge index the
 * assistant answers from (3.4.5), staff taking chats over in the hotel inbox (3.8.1, UC40-41), and the alerts the
 * detection job raises for the hotel (3.8.4-3.8.5). The model is FakeAi (scripted turns, word-hash embeddings).
 */
describe('AI settings, knowledge, inbox and alerts (e2e)', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let king: string;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const day = (days: number) =>
    new Date(Date.now() + 7 * 3_600_000 + days * 86_400_000)
      .toISOString()
      .slice(0, 10);

  const hotel = async (email = 'owner@hotel.test') => {
    const partner = await t.signIn('HOTEL_PARTNER', email);
    const res = await t
      .api()
      .post('/api/v1/hotels')
      .set(auth(partner.token))
      .send({
        name: 'Sơn Trà Riverside',
        address: '1 Bạch Đằng',
        city: 'Đà Nẵng',
        email: `contact-${email}`,
        checkInTime: '14:00',
        checkOutTime: '12:00',
        description:
          'Khách sạn có hồ bơi vô cực trên sân thượng nhìn ra sông Hàn, mở cửa từ 6 giờ sáng tới 10 giờ tối.',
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
    for (let n = 1; n <= 6; n++) {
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

  const book = (token: string, roomTypeId: string, offset = 30) =>
    t
      .api()
      .post('/api/v1/bookings')
      .set(auth(token))
      .send({
        roomTypeId,
        checkIn: day(offset),
        checkOut: day(offset + 2),
        guests: 1,
        guestName: 'Nguyễn Văn A',
        contactPhone: '0905123456',
        expectedTotal: 2000000,
      })
      .expect(201);

  const say = (token: string, content: string, conversationId?: string) =>
    t
      .api()
      .post(
        conversationId
          ? `/api/v1/conversations/${conversationId}/messages`
          : '/api/v1/me/conversations',
      )
      .set(auth(token))
      .send({ content });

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
    await t.prisma.$executeRawUnsafe(SEEDED_ARTICLES);
  });

  afterAll(() => t.app.close());

  describe('system AI settings (UC81)', () => {
    it('lets only the admin change the model, key, limits and filters, and audits it without the key', async () => {
      const admin = await t.signIn('ADMIN', 'admin@stayreco.test');
      const customer = await t.signIn('CUSTOMER', 'guest@mail.test');
      await t
        .api()
        .get('/api/v1/admin/ai-settings')
        .set(auth(customer.token))
        .expect(403);

      const before = await t
        .api()
        .get('/api/v1/admin/ai-settings')
        .set(auth(admin.token))
        .expect(200);
      expect(before.body.data).toMatchObject({
        assistantEnabled: true,
        handoffEnabled: true,
        groundedAnswers: true,
        safety: { level: 'BALANCED', blockedTerms: [] },
      });
      expect(before.body.data.modelOptions.text).toContain('gemini-3.8-flash');
      expect(before.body.data.modelOptions.text).not.toContain(
        'gemini-embedding-001',
      );

      const changed = await t
        .api()
        .patch('/api/v1/admin/ai-settings')
        .set(auth(admin.token))
        .send({
          models: { assistant: 'gemini-3.5-flash-lite' },
          limits: { assistantMessagesPerDay: 20, marketingMonthlyUsd: 8 },
          safety: { level: 'STRICT', blockedTerms: ['Cờ Bạc', 'cờ bạc'] },
        })
        .expect(200);
      expect(changed.body.data).toMatchObject({
        models: { assistant: 'gemini-3.5-flash-lite' },
        limits: { assistantMessagesPerDay: 20, marketingMonthlyUsd: 8 },
        safety: { level: 'STRICT', blockedTerms: ['cờ bạc'] },
      });
      // Untouched fields keep their value.
      expect(changed.body.data.models.image).toBe(
        before.body.data.models.image,
      );

      const key = 'AIzaSyTEST-not-a-real-key-9QzX';
      const withKey = await t
        .api()
        .put('/api/v1/admin/ai-settings/api-key')
        .set(auth(admin.token))
        .send({ apiKey: key })
        .expect(200);
      expect(withKey.body.data.apiKey).toMatchObject({
        configured: true,
        source: 'ADMIN',
        masked: '••••••••9QzX',
      });
      const stored = await t.prisma.aiConfig.findFirst({
        where: { configKey: 'platform.apiKey' },
      });
      expect(stored?.configValue).not.toContain(key);
      const logs = await t.prisma.auditLog.findMany({
        where: {
          action: { in: ['AI_SETTINGS_UPDATED', 'AI_API_KEY_CHANGED'] },
        },
      });
      expect(logs).toHaveLength(2);
      expect(JSON.stringify(logs)).not.toContain(key);

      const cleared = await t
        .api()
        .delete('/api/v1/admin/ai-settings/api-key')
        .set(auth(admin.token))
        .expect(200);
      expect(cleared.body.data.apiKey.source).not.toBe('ADMIN');
    });

    it('stops the assistant when switched off, on a banned word, and past the daily limit', async () => {
      const admin = await t.signIn('ADMIN', 'admin@stayreco.test');
      const customer = await t.signIn('CUSTOMER', 'guest@mail.test');
      const set = (body: object) =>
        t
          .api()
          .patch('/api/v1/admin/ai-settings')
          .set(auth(admin.token))
          .send(body)
          .expect(200);

      await set({ assistantEnabled: false });
      const off = await say(customer.token, 'Xin chào').expect(503);
      expect(off.body.code).toBe('AI_UNAVAILABLE');

      await set({
        assistantEnabled: true,
        safety: { blockedTerms: ['cờ bạc'] },
        limits: { assistantMessagesPerDay: 1 },
      });
      // Accents and case do not matter; the model is never called.
      const banned = await say(customer.token, 'Chỗ nào CO BAC vậy?').expect(
        400,
      );
      expect(banned.body.code).toBe('AI_BLOCKED_CONTENT');
      expect(t.ai.chats).toHaveLength(0);

      t.ai.script = [{ text: 'Chào bạn!' }];
      const first = await say(customer.token, 'Xin chào').expect(201);
      const second = await say(
        customer.token,
        'Còn phòng không?',
        first.body.data.conversationId,
      ).expect(429);
      expect(second.body.code).toBe('AI_LIMIT_REACHED');
    });

    it('runs a prompt in the sandbox with what the knowledge search finds', async () => {
      const admin = await t.signIn('ADMIN', 'admin@stayreco.test');
      await t.app.get(KnowledgeService).reindexAll();
      const res = await t
        .api()
        .post('/api/v1/admin/ai-settings/sandbox')
        .set(auth(admin.token))
        .send({ prompt: 'Huỷ phòng thì được hoàn tiền thế nào?' })
        .expect(200);
      expect(res.body.data).toMatchObject({
        text: t.ai.sandboxAnswer,
        blockedTerm: null,
      });
      expect(res.body.data.knowledge[0].title).toMatch(/huỷ|Hoàn tiền/i);
      // The passages were given to the model.
      expect(t.ai.calls.at(-1)?.system).toContain(
        (res.body.data.knowledge as { text: string }[])[0].text.slice(0, 40),
      );
    });
  });

  describe('knowledge index (3.4.5)', () => {
    it('indexes articles and active hotels, and finds by meaning or, with no model, by words', async () => {
      const admin = await t.signIn('ADMIN', 'admin@stayreco.test');
      const h = await hotel();
      const knowledge = t.app.get(KnowledgeService);
      const done = await knowledge.reindexAll();
      expect(done.sources).toBeGreaterThanOrEqual(8 + 2); // 8 articles, the hotel and its room type
      expect(done.embedded).toBe(done.chunks);

      const search = (q: string, hotelId?: string) =>
        t
          .api()
          .get('/api/v1/admin/knowledge/search')
          .query({ q, ...(hotelId && { hotelId }) })
          .set(auth(admin.token))
          .expect(200)
          .then((r) => r.body.data as { title: string; method: string }[]);

      const byMeaning = await search('Điểm StayMiles được tính như thế nào?');
      expect(byMeaning[0]).toMatchObject({
        title: 'Điểm StayMiles và hạng thành viên',
        method: 'VECTOR',
      });
      // A hotel's own text only when that hotel is asked about.
      expect(
        (await search('hồ bơi sân thượng', h.hotelId)).map((x) => x.title),
      ).toContain('Sơn Trà Riverside');
      expect(
        (await search('hồ bơi sân thượng')).map((x) => x.title),
      ).not.toContain('Sơn Trà Riverside');

      t.ai.available = false;
      const byWords = await search('giữ phòng bao lâu để chuyển khoản');
      expect(byWords[0]).toMatchObject({
        title: 'Giữ phòng và thanh toán bằng chuyển khoản',
        method: 'KEYWORD',
      });
    });

    it('re-indexes an article when it changes and drops it when unpublished or removed', async () => {
      const admin = await t.signIn('ADMIN', 'admin@stayreco.test');
      const categories = await t
        .api()
        .get('/api/v1/admin/knowledge-categories')
        .set(auth(admin.token))
        .expect(200);
      const categoryId = categories.body.data[3].id as string;
      const created = await t
        .api()
        .post('/api/v1/admin/knowledge-articles')
        .set(auth(admin.token))
        .send({
          categoryId,
          title: 'Thú cưng',
          content: 'Khách sạn trên StayReco tự quyết việc nhận thú cưng.',
        })
        .expect(201);
      const id = created.body.data.id as string;
      expect(created.body.data).toMatchObject({ chunks: 1, embeddedChunks: 1 });

      const longer = `${'Chó mèo dưới 10 kg được nhận ở một số khách sạn. '.repeat(30)}\n\nPhí vệ sinh do khách sạn báo.`;
      const updated = await t
        .api()
        .patch(`/api/v1/admin/knowledge-articles/${id}`)
        .set(auth(admin.token))
        .send({ content: longer })
        .expect(200);
      expect(updated.body.data.chunks).toBeGreaterThan(1);
      expect(
        await t.prisma.contentEmbedding.count({
          where: { knowledgeArticleId: id },
        }),
      ).toBe(updated.body.data.chunks);

      const hidden = await t
        .api()
        .patch(`/api/v1/admin/knowledge-articles/${id}`)
        .set(auth(admin.token))
        .send({ isPublished: false })
        .expect(200);
      expect(hidden.body.data.chunks).toBe(0);

      await t
        .api()
        .delete(`/api/v1/admin/knowledge-articles/${id}`)
        .set(auth(admin.token))
        .expect(204);
      await t
        .api()
        .patch(`/api/v1/admin/knowledge-articles/${id}`)
        .set(auth(admin.token))
        .send({ title: 'x' })
        .expect(404);
    });

    it('lets the assistant answer from the knowledge and shows its sources', async () => {
      const customer = await t.signIn('CUSTOMER', 'guest@mail.test');
      await t.app.get(KnowledgeService).reindexAll();
      t.ai.script = [
        {
          calls: [
            {
              name: 'search_knowledge',
              args: { query: 'huỷ phòng có được hoàn tiền không' },
            },
          ],
        },
        { text: 'Trong hạn huỷ miễn phí bạn được hoàn toàn bộ.' },
      ];
      const res = await say(
        customer.token,
        'Huỷ phòng có mất tiền không?',
      ).expect(201);
      const [result] = t.ai.lastToolResults();
      expect(result.name).toBe('search_knowledge');
      expect(JSON.stringify(result.response)).toContain('huỷ miễn phí');
      expect(
        (res.body.data.reply.sources as { title: string }[]).map(
          (s) => s.title,
        ),
      ).toContain('Chính sách huỷ phòng');
      // The knowledge tool is always offered; the rule to use it is in the instructions.
      expect(t.ai.chats[0].system).toContain('search_knowledge');
    });
  });

  describe('handing chats to a person: StayReco support or the hotel of a booking (3.8.1)', () => {
    /** A booking of `token` at the hotel, paid (CONFIRMED). */
    const paid = async (token: string, roomTypeId: string) => {
      const res = await book(token, roomTypeId);
      const booking = res.body.data as { id: string; code: string };
      await t.app.get(PaymentConfirmationService).confirm({
        code: booking.code,
        amount: 2000000,
        transactionId: `txn-${booking.code}`,
        paidAt: new Date(),
      });
      return booking;
    };

    it('keeps a chat only browsing a hotel away from its staff, and hands it to StayReco support by default', async () => {
      const h = await hotel();
      const care = await t.signInStaff(h.hotelId, 'care@hotel.test', [
        'CUSTOMER_CARE',
      ]);
      const pm = await t.signIn('PLATFORM_MANAGER', 'pm@stayreco.test');
      const pm2 = await t.signIn('PLATFORM_MANAGER', 'pm2@stayreco.test');
      const customer = await t.signIn('CUSTOMER', 'guest@mail.test');

      // Looking at a hotel's rooms does not reach the hotel.
      t.ai.script = [
        { calls: [{ name: 'get_hotel_rooms', args: { hotelId: h.hotelId } }] },
        { text: 'Khách sạn có phòng Deluxe.' },
      ];
      const opened = await say(
        customer.token,
        'Sơn Trà Riverside có phòng gì?',
      ).expect(201);
      const id = opened.body.data.conversationId as string;
      expect(opened.body.data.handler).toMatchObject({
        mode: 'AI',
        target: null,
        booking: null,
      });
      const hotelInbox = await t
        .api()
        .get(`/api/v1/hotels/${h.hotelId}/inbox`)
        .set(auth(care.token))
        .expect(200);
      expect(hotelInbox.body.data).toHaveLength(0);
      // Nor can the customer send it to that hotel without a booking there.
      await t
        .api()
        .post(`/api/v1/conversations/${id}/request-staff`)
        .set(auth(customer.token))
        .send({ target: 'HOTEL' })
        .expect(409);

      // StayReco support: on top of the platform inbox, managers told.
      const asked = await t
        .api()
        .post(`/api/v1/conversations/${id}/request-staff`)
        .set(auth(customer.token))
        .send({ reason: 'Tôi chưa nhận được tiền hoàn' })
        .expect(200);
      expect(asked.body.data.handler).toMatchObject({
        mode: 'WAITING',
        target: 'PLATFORM',
      });
      const waiting = await t
        .api()
        .get('/api/v1/platform/inbox')
        .query({ filter: 'waiting' })
        .set(auth(pm.token))
        .expect(200);
      expect(waiting.body.data[0]).toMatchObject({
        id,
        reason: 'Tôi chưa nhận được tiền hoàn',
      });
      expect(
        await t.prisma.notification.count({
          where: { userAccountId: pm.id, type: 'ALERT' },
        }),
      ).toBe(1);
      await t
        .api()
        .get('/api/v1/platform/inbox')
        .set(auth(care.token))
        .expect(403);

      // Nobody answers yet: the AI stays silent.
      const pending = await say(customer.token, 'Có ai không?', id).expect(201);
      expect(pending.body.data.reply).toBeNull();
      expect(t.ai.chats).toHaveLength(2);

      // One manager takes it over; another cannot, nor write before taking it.
      const inbox = '/api/v1/platform/inbox';
      await t
        .api()
        .post(`${inbox}/${id}/messages`)
        .set(auth(pm.token))
        .send({ content: 'Chào bạn' })
        .expect(409);
      const taken = await t
        .api()
        .post(`${inbox}/${id}/take-over`)
        .set(auth(pm.token))
        .expect(200);
      expect(taken.body.data.handler).toMatchObject({
        mode: 'STAFF',
        target: 'PLATFORM',
      });
      await t
        .api()
        .post(`${inbox}/${id}/take-over`)
        .set(auth(pm2.token))
        .expect(409);
      await t
        .api()
        .post(`${inbox}/${id}/messages`)
        .set(auth(pm.token))
        .send({ content: 'Khoản hoàn sẽ về ví trong hôm nay.' })
        .expect(201);
      const thread = await t
        .api()
        .get(`/api/v1/conversations/${id}`)
        .set(auth(customer.token))
        .expect(200);
      expect((thread.body.data.messages as object[]).at(-1)).toMatchObject({
        role: 'STAFF',
        author: 'pm · Hỗ trợ StayReco',
        content: 'Khoản hoàn sẽ về ví trong hôm nay.',
      });

      // Handed back: the AI answers the next message, knowing what support said.
      await t
        .api()
        .post(`${inbox}/${id}/hand-back`)
        .set(auth(pm2.token))
        .expect(409);
      await t
        .api()
        .post(`${inbox}/${id}/hand-back`)
        .set(auth(pm.token))
        .expect(200);
      t.ai.script = [{ text: 'Bạn cần gì thêm không?' }];
      const back = await say(customer.token, 'Cảm ơn', id).expect(201);
      expect(back.body.data.reply.content).toBe('Bạn cần gì thêm không?');
      expect(JSON.stringify(t.ai.chats.at(-1)?.contents)).toContain(
        'Khoản hoàn sẽ về ví',
      );
    });

    it('lets a customer message the front desk about a booking, which only that hotel sees and answers', async () => {
      const h = await hotel();
      const care = await t.signInStaff(h.hotelId, 'care@hotel.test', [
        'CUSTOMER_CARE',
      ]);
      const desk = await t.signInStaff(h.hotelId, 'desk@hotel.test', [
        'FRONT_DESK',
      ]);
      const pm = await t.signIn('PLATFORM_MANAGER', 'pm@stayreco.test');
      const customer = await t.signIn('CUSTOMER', 'guest@mail.test');
      const booking = await paid(customer.token, h.roomTypeId);
      const inbox = `/api/v1/hotels/${h.hotelId}/inbox`;

      // From the booking page: the chat about the booking goes to its hotel.
      const opened = await t
        .api()
        .post(`/api/v1/bookings/${booking.id}/message-hotel`)
        .set(auth(customer.token))
        .send({ content: 'Cho mình nhận phòng lúc 10 giờ được không?' })
        .expect(200);
      const id = opened.body.data.id as string;
      expect(opened.body.data.handler).toMatchObject({
        mode: 'WAITING',
        target: 'HOTEL',
        hotelId: h.hotelId,
        booking: { code: booking.code, canMessageHotel: true },
      });
      const list = await t.api().get(inbox).set(auth(care.token)).expect(200);
      expect(list.body.data[0]).toMatchObject({
        id,
        bookingCode: booking.code,
        handler: { mode: 'WAITING' },
      });
      await t.api().get(inbox).set(auth(desk.token)).expect(403);
      // Not StayReco's: the platform inbox does not hold it.
      const platform = await t
        .api()
        .get('/api/v1/platform/inbox')
        .set(auth(pm.token))
        .expect(200);
      expect(platform.body.data).toHaveLength(0);

      await t
        .api()
        .post(`${inbox}/${id}/take-over`)
        .set(auth(care.token))
        .expect(200);
      const answered = await t
        .api()
        .post(`${inbox}/${id}/messages`)
        .set(auth(care.token))
        .send({ content: 'Được ạ, phòng sẵn sàng từ 10 giờ.' })
        .expect(201);
      expect(answered.body.data.booking).toMatchObject({
        code: booking.code,
        hotelName: 'Sơn Trà Riverside',
      });
      const thread = await t
        .api()
        .get(`/api/v1/conversations/${id}`)
        .set(auth(customer.token))
        .expect(200);
      expect(
        (thread.body.data.messages as { role: string; author: string }[]).map(
          (m) => m.role,
        ),
      ).toEqual(['SYSTEM', 'USER', 'SYSTEM', 'STAFF']);

      // Another hotel's staff never see it.
      const elsewhere = await hotel('owner2@hotel.test');
      const stranger = await t.signInStaff(
        elsewhere.hotelId,
        'care3@hotel.test',
        ['CUSTOMER_CARE'],
      );
      await t
        .api()
        .get(`/api/v1/hotels/${elsewhere.hotelId}/inbox/${id}`)
        .set(auth(stranger.token))
        .expect(404);
    });

    it('lets the assistant pick who to hand the chat to, unless the admin switched it off', async () => {
      const h = await hotel();
      const admin = await t.signIn('ADMIN', 'admin@stayreco.test');
      const customer = await t.signIn('CUSTOMER', 'guest@mail.test');
      const booking = await paid(customer.token, h.roomTypeId);

      // A booking of the customer: the hotel's front desk.
      t.ai.script = [
        {
          calls: [
            {
              name: 'request_staff',
              args: {
                target: 'HOTEL',
                bookingCode: booking.code,
                reason: 'Xin đưa đón sân bay',
              },
            },
          ],
        },
        { text: 'Mình đã chuyển cho lễ tân khách sạn.' },
      ];
      const toHotel = await say(
        customer.token,
        'Cho tôi gặp khách sạn về đơn của tôi',
      ).expect(201);
      expect(toHotel.body.data.handler).toMatchObject({
        mode: 'WAITING',
        target: 'HOTEL',
        hotelId: h.hotelId,
      });

      // No booking named: StayReco support.
      t.ai.script = [
        {
          calls: [
            {
              name: 'request_staff',
              args: { target: 'PLATFORM', reason: 'Lỗi ví' },
            },
          ],
        },
        { text: 'Mình đã chuyển cho đội hỗ trợ StayReco.' },
      ];
      const toPlatform = await say(
        customer.token,
        'Ví tôi bị sai số dư',
      ).expect(201);
      expect(toPlatform.body.data.handler).toMatchObject({
        mode: 'WAITING',
        target: 'PLATFORM',
      });

      await t
        .api()
        .patch('/api/v1/admin/ai-settings')
        .set(auth(admin.token))
        .send({ handoffEnabled: false })
        .expect(200);
      t.ai.script = [{ text: 'Chào bạn' }];
      const other = await say(customer.token, 'Xin chào').expect(201);
      expect(JSON.stringify(t.ai.chats.at(-1))).not.toContain('request_staff');
      const refused = await t
        .api()
        .post(
          `/api/v1/conversations/${other.body.data.conversationId}/request-staff`,
        )
        .set(auth(customer.token))
        .send({})
        .expect(409);
      expect(refused.body.code).toBe('HANDOFF_NOT_ALLOWED');
    });
  });

  describe('alerts (3.8.4-3.8.5)', () => {
    it('raises one alert for a burst of bookings, which staff take and close with a note', async () => {
      const h = await hotel();
      const staff = await t.signInStaff(h.hotelId, 'desk@hotel.test', [
        'BOOKING',
      ]);
      const marketer = await t.signInStaff(h.hotelId, 'mkt@hotel.test', [
        'MARKETING',
      ]);
      const customer = await t.signIn('CUSTOMER', 'burst@mail.test');
      for (const offset of [30, 33, 36, 39]) {
        await book(customer.token, h.roomTypeId, offset);
      }
      const list = await t
        .api()
        .get(`/api/v1/hotels/${h.hotelId}/alerts`)
        .set(auth(staff.token))
        .expect(200);
      // Four bookings, one alert: the third raised it, the fourth updated it.
      expect(list.body.data).toHaveLength(1);
      expect(list.body.data[0]).toMatchObject({
        type: 'BOOKING_BURST',
        status: 'OPEN',
        evidence: { count: 4, customerName: 'burst' },
      });
      await t
        .api()
        .get(`/api/v1/hotels/${h.hotelId}/alerts`)
        .set(auth(marketer.token))
        .expect(403);

      const id = list.body.data[0].id as string;
      await t
        .api()
        .post(`/api/v1/alerts/${id}/take`)
        .set(auth(staff.token))
        .expect(200);
      await t
        .api()
        .post(`/api/v1/alerts/${id}/take`)
        .set(auth(h.token))
        .expect(409);
      await t
        .api()
        .post(`/api/v1/alerts/${id}/resolve`)
        .set(auth(h.token))
        .send({ note: 'x' })
        .expect(409);
      const closed = await t
        .api()
        .post(`/api/v1/alerts/${id}/resolve`)
        .set(auth(staff.token))
        .send({ note: 'Đã gọi khách: đặt cho đoàn công ty, hợp lệ.' })
        .expect(200);
      expect(closed.body.data).toMatchObject({
        status: 'RESOLVED',
        resolutionNote: 'Đã gọi khách: đặt cho đoàn công ty, hợp lệ.',
        takenBy: { id: staff.id },
        resolvedBy: { id: staff.id },
      });
      const active = await t
        .api()
        .get(`/api/v1/hotels/${h.hotelId}/alerts`)
        .set(auth(staff.token))
        .expect(200);
      expect(active.body.data).toHaveLength(0);
    });

    it('raises alerts for unpaid holds, a review below the threshold and a negative wallet', async () => {
      const h = await hotel();
      const customer = await t.signIn('CUSTOMER', 'late@mail.test');
      for (const offset of [30, 33, 36]) {
        const b = await book(customer.token, h.roomTypeId, offset);
        await t.prisma.roomCalendars.updateMany({
          where: { bookingId: b.body.data.id },
          data: { holdExpiresAt: new Date(Date.now() - 60_000) },
        });
        await t.app.get(HoldExpiryService).expireDue();
      }
      // The owner sets the threshold; a 3.5 review is then below it.
      await t
        .api()
        .put(`/api/v1/hotels/${h.hotelId}/alert-settings`)
        .set(auth(h.token))
        .send({ ratingThreshold: 4 })
        .expect(200);
      const b = await book(customer.token, h.roomTypeId, 40);
      await t.prisma.booking.update({
        where: { bookingId: b.body.data.id },
        data: { status: 'COMPLETED' },
      });
      const review = await t.prisma.review.create({
        data: {
          customerId: customer.id,
          hotelId: h.hotelId,
          bookingId: b.body.data.id,
          overallRating: 3.5,
          content: 'Phòng ồn, điều hoà kêu to.',
        },
      });
      const detection = t.app.get(AlertDetectionService);
      await detection.afterReview(review.reviewId);
      await t.prisma.wallet.upsert({
        where: { hotelId: h.hotelId },
        create: {
          hotelId: h.hotelId,
          ownerType: 'HOTEL',
          balanceAvailable: -160000,
        },
        update: { balanceAvailable: -160000 },
      });
      await detection.afterWalletChange(h.hotelId);

      const list = await t
        .api()
        .get(`/api/v1/hotels/${h.hotelId}/alerts`)
        .set(auth(h.token))
        .expect(200);
      const byType = Object.fromEntries(
        (
          list.body.data as {
            type: string;
            evidence: object;
            severity: string;
          }[]
        ).map((a) => [a.type, a]),
      );
      expect(byType.PAYMENT_FAILURES).toMatchObject({ evidence: { count: 3 } });
      expect(byType.LOW_RATING).toMatchObject({
        evidence: { rating: 3.5, threshold: 4 },
      });
      expect(byType.NEGATIVE_BALANCE).toMatchObject({
        severity: 'HIGH',
        evidence: { availableBalance: -160000 },
      });
      // The severe ones first.
      expect(list.body.data[0].severity).toBe('HIGH');
      const settings = await t
        .api()
        .get(`/api/v1/hotels/${h.hotelId}/alert-settings`)
        .set(auth(h.token))
        .expect(200);
      // The same customer also booked 4 times within the hour: a burst on top.
      expect(byType.BOOKING_BURST).toMatchObject({ evidence: { count: 4 } });
      expect(settings.body.data).toMatchObject({ ratingThreshold: 4, open: 4 });
    });
  });
});
