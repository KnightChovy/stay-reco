import { createTestApp } from './helpers';

/**
 * A conversation handed from the assistant to a hotel's staff: the customer's button and the assistant's tool, the
 * assistant falling silent, the inbox, one staff member taking it, answering, giving it back and closing it.
 */
describe('Assistant hand-over to hotel staff (e2e)', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  /** An ACTIVE hotel of a new partner. */
  const hotel = async (name: string, email: string) => {
    const partner = await t.signIn('HOTEL_PARTNER', email);
    const h = await t.prisma.hotel.create({
      data: {
        hotelPartnerId: partner.id,
        name,
        address: '1 Bạch Đằng',
        city: 'Đà Nẵng',
        country: 'Vietnam',
        email: `contact-${email}`,
        status: 'ACTIVE',
      },
    });
    return { hotelId: h.hotelId, owner: partner };
  };

  /** A conversation whose assistant answer showed `hotelId` on a card, as a search would have. */
  const conversationShowing = async (
    token: string,
    hotelId: string,
    name: string,
  ) => {
    t.ai.script = [{ text: `Bạn thử ${name} nhé.` }];
    const res = await t
      .api()
      .post('/api/v1/me/conversations')
      .set(auth(token))
      .send({ content: 'Tìm khách sạn ở Đà Nẵng' })
      .expect(201);
    const conversationId = res.body.data.conversationId as string;
    await t.prisma.message.update({
      where: { messageId: res.body.data.reply.id as string },
      data: {
        metadata: {
          hotels: [{ id: hotelId, name, city: 'Đà Nẵng', styles: [] }],
        },
      },
    });
    return conversationId;
  };

  const say = (token: string, id: string, content: string) =>
    t
      .api()
      .post(`/api/v1/conversations/${id}/messages`)
      .set(auth(token))
      .send({ content });
  const inbox = (hotelId: string, path = '') =>
    `/api/v1/hotels/${hotelId}/conversations${path}`;

  beforeAll(async () => {
    t = await createTestApp();
  });

  beforeEach(async () => {
    await t.reset();
  });

  afterAll(() => t.app.close());

  it('hands a conversation to a hotel it showed, and the assistant falls silent', async () => {
    const a = await hotel('Biển Xanh', 'a@hotel.test');
    const b = await hotel('Núi Đồi', 'b@hotel.test');
    const care = await t.signInStaff(a.hotelId, 'care@hotel.test', [
      'CUSTOMER_CARE',
    ]);
    await t.signInStaff(a.hotelId, 'desk@hotel.test', ['FRONT_DESK']);
    const me = await t.signIn('CUSTOMER', 'me@guest.test');
    const id = await conversationShowing(me.token, a.hotelId, 'Biển Xanh');

    // Not a hotel of this conversation.
    const other = await t
      .api()
      .post(`/api/v1/conversations/${id}/escalate`)
      .set(auth(me.token))
      .send({ hotelId: b.hotelId })
      .expect(400);
    expect(other.body.details[0].field).toBe('hotelId');

    const res = await t
      .api()
      .post(`/api/v1/conversations/${id}/escalate`)
      .set(auth(me.token))
      .send({ hotelId: a.hotelId, reason: 'Hỏi về xe đón sân bay' })
      .expect(200);
    expect(res.body.data).toMatchObject({
      status: 'ESCALATED',
      hotel: { id: a.hotelId, name: 'Biển Xanh' },
      handledBy: null,
    });
    expect((res.body.data.messages as { role: string }[]).at(-1)).toMatchObject(
      { role: 'SYSTEM' },
    );
    const again = await t
      .api()
      .post(`/api/v1/conversations/${id}/escalate`)
      .set(auth(me.token))
      .send({})
      .expect(409);
    expect(again.body.code).toBe('CONVERSATION_STATUS_CONFLICT');

    // Only the staff who answer customers are told; the front desk and the owner are not.
    const notified = await t.prisma.notification.findMany({
      select: { userAccountId: true, link: true },
    });
    expect(notified).toEqual([
      { userAccountId: care.id, link: `/staff/inbox?conversation=${id}` },
    ]);

    // The assistant is silent: the message waits, the answer is the platform's note, the model is not called.
    const chats = t.ai.chats.length;
    const waiting = await say(me.token, id, 'Có xe 7 chỗ không?').expect(201);
    expect(waiting.body.data.reply).toMatchObject({
      role: 'SYSTEM',
      author: null,
    });
    expect(t.ai.chats.length).toBe(chats);
  });

  it('lets one staff member take it, answer, give it back and close it; the owner only reads', async () => {
    const a = await hotel('Biển Xanh', 'a@hotel.test');
    const lan = await t.signInStaff(a.hotelId, 'lan@hotel.test', [
      'CUSTOMER_CARE',
    ]);
    const minh = await t.signInStaff(a.hotelId, 'minh@hotel.test', [
      'CUSTOMER_CARE',
    ]);
    const desk = await t.signInStaff(a.hotelId, 'desk@hotel.test', [
      'FRONT_DESK',
    ]);
    await t.prisma.userAccount.update({
      where: { userAccountId: lan.id },
      data: { fullName: 'Lan' },
    });
    const me = await t.signIn('CUSTOMER', 'me@guest.test');
    const id = await conversationShowing(me.token, a.hotelId, 'Biển Xanh');
    await t
      .api()
      .post(`/api/v1/conversations/${id}/escalate`)
      .set(auth(me.token))
      .send({ hotelId: a.hotelId, reason: 'Muốn đổi phòng' })
      .expect(200);
    await say(me.token, id, 'Cho mình phòng tầng cao nhé').expect(201);

    const waiting = await t
      .api()
      .get(inbox(a.hotelId))
      .set(auth(lan.token))
      .expect(200);
    expect(waiting.body.meta.total).toBe(1);
    expect(waiting.body.data[0]).toMatchObject({
      id,
      status: 'ESCALATED',
      customer: { id: me.id },
      handledBy: null,
      reason: 'Muốn đổi phòng',
      awaitingReply: true,
      lastMessage: { role: 'USER', content: 'Cho mình phòng tầng cao nhé' },
    });
    // The owner reads; a staff member without CUSTOMER_CARE does not.
    await t.api().get(inbox(a.hotelId)).set(auth(a.owner.token)).expect(200);
    await t.api().get(inbox(a.hotelId)).set(auth(desk.token)).expect(403);
    const ownerTakes = await t
      .api()
      .post(inbox(a.hotelId, `/${id}/take-over`))
      .set(auth(a.owner.token))
      .expect(403);
    expect(ownerTakes.body.code).toBe('FORBIDDEN');

    // Two staff at once: one wins.
    const both = await Promise.all(
      [lan, minh].map((s) =>
        t
          .api()
          .post(inbox(a.hotelId, `/${id}/take-over`))
          .set(auth(s.token)),
      ),
    );
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const holder = both[0].status === 200 ? lan : minh;
    const other = holder === lan ? minh : lan;

    // Only the holder answers.
    const notMine = await t
      .api()
      .post(inbox(a.hotelId, `/${id}/messages`))
      .set(auth(other.token))
      .send({ content: 'Chào bạn' })
      .expect(409);
    expect(notMine.body.code).toBe('CONVERSATION_STATUS_CONFLICT');
    const answer = await t
      .api()
      .post(inbox(a.hotelId, `/${id}/messages`))
      .set(auth(holder.token))
      .send({ content: 'Đã xếp phòng tầng 12 cho bạn.' })
      .expect(201);
    expect(answer.body.data).toMatchObject({
      role: 'STAFF',
      author: holder === lan ? 'Lan' : 'Staff',
    });
    const seen = await t
      .api()
      .get(`/api/v1/conversations/${id}`)
      .set(auth(me.token))
      .expect(200);
    expect(seen.body.data.handledBy).toBe(holder === lan ? 'Lan' : 'Staff');
    expect(
      (seen.body.data.messages as { role: string }[]).at(-1),
    ).toMatchObject({
      role: 'STAFF',
      content: 'Đã xếp phòng tầng 12 cho bạn.',
    });
    expect(
      await t.prisma.notification.count({
        where: { userAccountId: me.id, link: `/assistant?conversation=${id}` },
      }),
    ).toBe(1);

    // Given back: the assistant answers again and the conversation leaves the inbox.
    await t
      .api()
      .post(inbox(a.hotelId, `/${id}/release`))
      .set(auth(holder.token))
      .expect(200);
    t.ai.script = [{ text: 'Mình có thể giúp gì thêm?' }];
    const ai = await say(me.token, id, 'Cảm ơn').expect(201);
    expect(ai.body.data.reply).toMatchObject({ role: 'ASSISTANT' });
    await t
      .api()
      .get(inbox(a.hotelId, `/${id}`))
      .set(auth(holder.token))
      .expect(404);

    // Handed over again, then closed by someone while nobody holds it: the customer starts a new conversation.
    await t
      .api()
      .post(`/api/v1/conversations/${id}/escalate`)
      .set(auth(me.token))
      .send({})
      .expect(200);
    const closed = await t
      .api()
      .post(inbox(a.hotelId, `/${id}/close`))
      .set(auth(other.token))
      .expect(200);
    expect(closed.body.data.status).toBe('CLOSED');
    const after = await say(me.token, id, 'Còn ai không?').expect(409);
    expect(after.body.code).toBe('CONVERSATION_STATUS_CONFLICT');
    const closedTab = await t
      .api()
      .get(inbox(a.hotelId, '?tab=closed'))
      .set(auth(holder.token))
      .expect(200);
    expect((closedTab.body.data as { id: string }[]).map((c) => c.id)).toEqual([
      id,
    ]);
  });

  it('lets the assistant hand over to a hotel of the conversation only, and tells the owner when nobody can answer', async () => {
    const a = await hotel('Biển Xanh', 'a@hotel.test');
    const b = await hotel('Núi Đồi', 'b@hotel.test');
    const me = await t.signIn('CUSTOMER', 'me@guest.test');
    const id = await conversationShowing(me.token, a.hotelId, 'Biển Xanh');

    t.ai.script = [
      {
        calls: [
          {
            name: 'escalate_to_staff',
            args: { hotelId: b.hotelId, reason: 'x' },
          },
          {
            name: 'escalate_to_staff',
            args: { hotelId: a.hotelId, reason: 'Khách khiếu nại tiếng ồn' },
          },
        ],
      },
      { text: 'Mình đã chuyển cho nhân viên Biển Xanh, bạn chờ chút nhé.' },
    ];
    await say(me.token, id, 'Phòng ồn quá, cho mình gặp khách sạn').expect(201);
    const [refused, done] = t.ai
      .lastToolResults()
      .map((r) => r.response as Record<string, unknown>);
    expect(refused.error).toEqual(expect.stringContaining('Chỉ chuyển được'));
    expect(done).toMatchObject({ ok: true, hotel: 'Biển Xanh' });

    const c = await t.prisma.conversation.findUniqueOrThrow({
      where: { conversationId: id },
      select: { status: true, hotelId: true },
    });
    expect(c).toEqual({ status: 'ESCALATED', hotelId: a.hotelId });
    // No staff with CUSTOMER_CARE: the owner is told to give someone the permission.
    const notes = await t.prisma.notification.findMany({
      select: { userAccountId: true, link: true },
    });
    expect(notes).toEqual([
      { userAccountId: a.owner.id, link: '/partner/staff' },
    ]);
  });
});
