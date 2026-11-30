import { NotificationsService } from '../src/modules/notifications/notifications.service';
import { PushService } from '../src/modules/notifications/push.service';
import { createTestApp, PASSWORD } from './helpers';

const PHONE_A = 'ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]';
const PHONE_B = 'ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]';

describe('Push notifications (e2e)', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const register = (token: string, pushToken: string) =>
    t
      .api()
      .put('/api/v1/me/push-token')
      .set(auth(token))
      .send({ token: pushToken });

  /** Writes a notification as the app does, then waits for its pushes. */
  const notify = async (accountId: string, title = 'Đặt phòng thành công') => {
    await t.app.get(NotificationsService).create({
      userAccountId: accountId,
      type: 'BOOKING',
      title,
      message: 'Đơn SR-261130-0001 đã được xác nhận.',
      link: '/account/bookings/abc',
    });
    await t.app.get(PushService).idle();
  };

  /** A second sign-in of the same account: another phone. */
  const signInAgain = async (email: string) =>
    (
      await t
        .api()
        .post('/api/v1/auth/login')
        .send({ email, password: PASSWORD })
        .expect(200)
    ).body.data.accessToken as string;

  beforeAll(async () => {
    t = await createTestApp();
  });

  beforeEach(async () => {
    await t.reset();
  });

  afterAll(async () => {
    await t.app.close();
  });

  it('pushes a new notification to the phone of the session, with the link to open', async () => {
    const guest = await t.signIn('CUSTOMER', 'guest@mail.test');
    const other = await t.signIn('CUSTOMER', 'other@mail.test');
    await register(guest.token, PHONE_A).expect(204);

    await notify(guest.id);
    await notify(other.id);
    expect(t.push.sent).toEqual([
      {
        to: PHONE_A,
        title: 'Đặt phòng thành công',
        body: 'Đơn SR-261130-0001 đã được xác nhận.',
        data: {
          notificationId: expect.any(String),
          type: 'BOOKING',
          link: '/account/bookings/abc',
        },
        sound: 'default',
      },
    ]);
    // The in-app notification is there as always.
    expect(
      await t.prisma.notification.count({
        where: { userAccountId: guest.id },
      }),
    ).toBe(1);

    await register(guest.token, 'not-a-token').expect(400);
  });

  it('reaches every phone the account is signed in on, and none after signing out there', async () => {
    const guest = await t.signIn('CUSTOMER', 'guest@mail.test');
    const secondPhone = await signInAgain('guest@mail.test');
    await register(guest.token, PHONE_A).expect(204);
    await register(secondPhone, PHONE_B).expect(204);

    await notify(guest.id);
    expect(t.push.sent.map((m) => m.to).sort()).toEqual([PHONE_A, PHONE_B]);

    // Signing out on phone B; turning pushes off on phone A.
    await t
      .api()
      .post('/api/v1/auth/logout')
      .set(auth(secondPhone))
      .expect(204);
    await t
      .api()
      .delete('/api/v1/me/push-token')
      .set(auth(guest.token))
      .expect(204);
    t.push.sent.length = 0;
    await notify(guest.id);
    expect(t.push.sent).toEqual([]);
  });

  it('gives a phone to the account that registered it last', async () => {
    const first = await t.signIn('CUSTOMER', 'first@mail.test');
    const second = await t.signIn('HOTEL_PARTNER', 'second@hotel.test');
    await register(first.token, PHONE_A).expect(204);
    await register(second.token, PHONE_A).expect(204);

    await notify(first.id);
    await notify(second.id);
    expect(t.push.sent.map((m) => m.title)).toHaveLength(1);
    expect(
      await t.prisma.authSession.count({ where: { pushToken: PHONE_A } }),
    ).toBe(1);
  });

  it('forgets a phone Expo reports as no longer registered', async () => {
    const guest = await t.signIn('CUSTOMER', 'guest@mail.test');
    await register(guest.token, PHONE_A).expect(204);
    t.push.tickets.set(PHONE_A, {
      status: 'error',
      message: 'not registered',
      details: { error: 'DeviceNotRegistered' },
    });

    await notify(guest.id);
    expect(
      await t.prisma.authSession.count({ where: { pushToken: { not: null } } }),
    ).toBe(0);
    t.push.sent.length = 0;
    await notify(guest.id);
    expect(t.push.sent).toEqual([]);
  });
});
