import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as argon2 from 'argon2';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { UserRole } from '../src/generated/prisma/client';
import { MailMessage, MailService } from '../src/modules/mail/mail.service';
import { PrismaService } from '../src/prisma/prisma.service';

const PASSWORD = 'Password123';

describe('Auth (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const outbox: MailMessage[] = [];

  const api = () => request(app.getHttpServer());

  /** Extracts the token from the last email sent to `to`. */
  const lastTokenFor = (to: string) => {
    const mail = [...outbox].reverse().find((m) => m.to === to);
    const match = mail?.text.match(/token=([^\s]+)/);
    if (!match) throw new Error(`No token mailed to ${to}`);
    return decodeURIComponent(match[1]);
  };

  /** Extracts the 6-digit verification code from the last email sent to `to`. */
  const lastCodeFor = (to: string) => {
    const mail = [...outbox].reverse().find((m) => m.to === to);
    const match = mail?.text.match(/Mã xác thực của bạn: (\d{6})/);
    if (!match) throw new Error(`No code mailed to ${to}`);
    return match[1];
  };

  type SignedIn = {
    account: { id: string; status: string; emailVerified: boolean };
    accessToken: string;
    refreshToken: string;
  };

  /** Registration only: the account stays PENDING_VERIFICATION and no tokens are returned. */
  const registerCustomer = async (email = 'alice@example.com') => {
    const res = await api()
      .post('/api/v1/auth/register/customer')
      .send({ email, password: PASSWORD, fullName: 'Alice' })
      .expect(201);
    return res.body.data as {
      account: { id: string; status: string; emailVerified: boolean };
    };
  };

  const verifyEmail = (email: string, code: string) =>
    api().post('/api/v1/auth/verify-email').send({ email, code });

  /** Full sign-up: register, then verify with the mailed code (which signs the account in). */
  const signUpCustomer = async (email = 'alice@example.com') => {
    await registerCustomer(email);
    const res = await verifyEmail(email, lastCodeFor(email)).expect(200);
    return res.body.data as SignedIn;
  };

  const login = async (email: string, password = PASSWORD) => {
    const res = await api()
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.data as { accessToken: string; refreshToken: string };
  };

  /** There is no hotel API yet, so tests insert hotels directly. */
  const createHotel = (hotelPartnerId: string) =>
    prisma.hotel.create({
      data: {
        hotelPartnerId,
        name: 'Riverside Hotel',
        address: '1 Bach Dang',
        city: 'Da Nang',
        country: 'Vietnam',
        email: 'contact@riverside.test',
      },
    });

  /** Full partner sign-up (register + verify). */
  const signUpPartner = async (email: string, companyName?: string) => {
    await api()
      .post('/api/v1/auth/register/partner')
      .send({
        email,
        password: PASSWORD,
        fullName: 'Owner',
        phone: '0901234567',
        companyName,
      })
      .expect(201);
    const res = await verifyEmail(email, lastCodeFor(email)).expect(200);
    return res.body.data as {
      account: { id: string; profile: { partnerName: string } };
      accessToken: string;
    };
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService)
      .useValue({
        send: (m: MailMessage) => {
          outbox.push(m);
          return Promise.resolve();
        },
      })
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    outbox.length = 0;
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE user_account, audit_log RESTART IDENTITY CASCADE',
    );
  });

  afterAll(async () => {
    await app.close();
  });

  describe('response contract', () => {
    it('answers the bare host address with the service name instead of a 404', async () => {
      const res = await api().get('/').expect(200);
      expect(res.body).toEqual({
        success: true,
        message: 'OK',
        data: {
          name: 'StayReco API',
          status: 'running',
          health: '/api/v1/health',
        },
      });
      await api().get('/api/v1').expect(404);
    });

    it('wraps success as { success, message, data }', async () => {
      const res = await api().get('/api/v1/health').expect(200);
      expect(res.body).toEqual({
        success: true,
        message: 'OK',
        data: { status: 'ok' },
      });
    });

    it('sends no body for 204', async () => {
      const res = await api()
        .post('/api/v1/auth/forgot-password')
        .send({ email: 'nobody@example.com' })
        .expect(204);
      expect(res.text).toBe('');
    });

    it('formats validation errors with field details', async () => {
      const res = await api()
        .post('/api/v1/auth/register/customer')
        .send({ email: 'not-an-email', password: 'short', fullName: 'B' })
        .expect(400);
      expect(res.body).toMatchObject({
        success: false,
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
      });
      const fields = (res.body.details as { field: string }[]).map(
        (d) => d.field,
      );
      expect(fields).toEqual(expect.arrayContaining(['email', 'password']));
    });

    it('gives errors without a specific code one derived from the status', async () => {
      const res = await api().get('/api/v1/auth/me').expect(401);
      expect(res.body).toEqual({
        success: false,
        message: 'Unauthorized',
        code: 'UNAUTHENTICATED',
      });
      const missing = await api().get('/api/v1/does-not-exist').expect(404);
      expect(missing.body).toMatchObject({ success: false, code: 'NOT_FOUND' });
    });
  });

  describe('register', () => {
    it('creates a pending customer, returns no tokens and mails a 6-digit code', async () => {
      const body = await registerCustomer();

      expect(body).not.toHaveProperty('accessToken');
      expect(body).not.toHaveProperty('refreshToken');
      expect(body.account).toMatchObject({
        email: 'alice@example.com',
        fullName: 'Alice',
        role: 'CUSTOMER',
        status: 'PENDING_VERIFICATION',
        emailVerified: false,
        profile: { dateOfBirth: null, gender: null, nationality: null },
      });
      expect(body.account).not.toHaveProperty('passwordHash');
      expect(outbox).toHaveLength(1);
      expect(lastCodeFor('alice@example.com')).toMatch(/^\d{6}$/);
    });

    it('normalizes email and rejects duplicates', async () => {
      await registerCustomer();
      const dup = await api()
        .post('/api/v1/auth/register/partner')
        .send({
          email: '  ALICE@example.com ',
          password: PASSWORD,
          fullName: 'A',
          phone: '0901234567',
        })
        .expect(409);
      expect(dup.body.code).toBe('AUTH_EMAIL_TAKEN');
    });

    it('rejects weak passwords and unknown fields', async () => {
      await api()
        .post('/api/v1/auth/register/customer')
        .send({ email: 'b@example.com', password: 'short', fullName: 'B' })
        .expect(400);
      await api()
        .post('/api/v1/auth/register/customer')
        .send({
          email: 'b@example.com',
          password: PASSWORD,
          fullName: 'B',
          role: 'ADMIN',
        })
        .expect(400);
    });
  });

  describe('login & me', () => {
    it('rejects wrong credentials with the same message', async () => {
      await signUpCustomer();
      const wrongPw = await api()
        .post('/api/v1/auth/login')
        .send({ email: 'alice@example.com', password: 'Wrong12345' })
        .expect(401);
      const unknown = await api()
        .post('/api/v1/auth/login')
        .send({ email: 'nobody@example.com', password: PASSWORD })
        .expect(401);
      expect(wrongPw.body.message).toBe(unknown.body.message);
      expect(wrongPw.body.code).toBe('AUTH_INVALID_CREDENTIALS');
      expect(unknown.body.code).toBe('AUTH_INVALID_CREDENTIALS');
    });

    it('logs in and reads /me', async () => {
      await signUpCustomer();
      const { accessToken } = await login('alice@example.com');

      const me = await api()
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      expect(me.body.data).toMatchObject({ email: 'alice@example.com' });

      await api().get('/api/v1/auth/me').expect(401);
      await api()
        .get('/api/v1/auth/me')
        .set('Authorization', 'Bearer garbage')
        .expect(401);
    });

    it('locks the account after 5 failed attempts', async () => {
      await signUpCustomer();
      for (let i = 0; i < 5; i++) {
        await api()
          .post('/api/v1/auth/login')
          .send({ email: 'alice@example.com', password: 'Wrong12345' })
          .expect(401);
      }
      const locked = await api()
        .post('/api/v1/auth/login')
        .send({ email: 'alice@example.com', password: PASSWORD })
        .expect(403);
      expect(locked.body.code).toBe('AUTH_ACCOUNT_LOCKED');
    });
  });

  describe('email verification (OTP)', () => {
    const email = 'alice@example.com';
    const wrongCodeFor = (code: string) =>
      code === '000000' ? '111111' : '000000';

    it('blocks login until the code is entered, then activates and signs in', async () => {
      await registerCustomer();

      const blocked = await api()
        .post('/api/v1/auth/login')
        .send({ email, password: PASSWORD })
        .expect(403);
      expect(blocked.body.code).toBe('AUTH_EMAIL_NOT_VERIFIED');

      const code = lastCodeFor(email);
      const wrong = await verifyEmail(email, wrongCodeFor(code)).expect(400);
      expect(wrong.body.code).toBe('AUTH_OTP_INVALID');

      const verified = await verifyEmail(email, code).expect(200);
      expect(verified.body.data.accessToken).toEqual(expect.any(String));
      expect(verified.body.data.account).toMatchObject({
        status: 'ACTIVE',
        emailVerified: true,
      });

      // The code works once.
      await verifyEmail(email, code).expect(400);
      await login(email);
    });

    it('discards the code after too many attempts', async () => {
      await registerCustomer();
      const code = lastCodeFor(email);

      for (let i = 0; i < 5; i++) {
        const res = await verifyEmail(email, wrongCodeFor(code)).expect(400);
        expect(res.body.code).toBe('AUTH_OTP_INVALID');
      }
      const expired = await verifyEmail(email, code).expect(400);
      expect(expired.body.code).toBe('AUTH_OTP_EXPIRED');
    });

    it('resend invalidates the previous code', async () => {
      await registerCustomer();
      const first = lastCodeFor(email);
      await api()
        .post('/api/v1/auth/resend-verification')
        .send({ email })
        .expect(204);
      const second = lastCodeFor(email);

      if (first !== second) await verifyEmail(email, first).expect(400);
      await verifyEmail(email, second).expect(200);
    });

    it('answers an unknown email like a wrong code', async () => {
      const res = await verifyEmail('nobody@example.com', '123456').expect(400);
      expect(res.body.code).toBe('AUTH_OTP_INVALID');
    });

    it('rejects codes that are not 6 digits', async () => {
      await registerCustomer();
      const res = await verifyEmail(email, '12ab').expect(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('refresh & sessions', () => {
    it('rotates refresh tokens and revokes the session on reuse', async () => {
      const { refreshToken: first } = await signUpCustomer();

      const rotated = await api()
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: first })
        .expect(200);
      const second = rotated.body.data.refreshToken as string;
      expect(second).not.toBe(first);

      // Replaying the used token = theft → whole session revoked.
      const replay = await api()
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: first })
        .expect(401);
      expect(replay.body.code).toBe('AUTH_REFRESH_TOKEN_INVALID');
      await api()
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: second })
        .expect(401);
      const me = await api()
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${rotated.body.data.accessToken}`)
        .expect(401);
      expect(me.body.code).toBe('UNAUTHENTICATED');
    });

    it('logout revokes the access token immediately', async () => {
      const { accessToken, refreshToken } = await signUpCustomer();

      await api()
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(204);
      await api()
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(401);
      await api()
        .post('/api/v1/auth/refresh')
        .send({ refreshToken })
        .expect(401);
    });

    it('lists sessions and revokes another device', async () => {
      const { accessToken: a } = await signUpCustomer();
      const { accessToken: b } = await login('alice@example.com');

      const list = await api()
        .get('/api/v1/auth/sessions')
        .set('Authorization', `Bearer ${a}`)
        .expect(200);
      expect(list.body.data).toHaveLength(2);
      const other = (list.body.data as { id: string; current: boolean }[]).find(
        (s) => !s.current,
      )!;

      await api()
        .delete(`/api/v1/auth/sessions/${other.id}`)
        .set('Authorization', `Bearer ${a}`)
        .expect(204);
      await api()
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${b}`)
        .expect(401);
      await api()
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${a}`)
        .expect(200);
    });

    it('web clients get the refresh token as an httpOnly cookie', async () => {
      await signUpCustomer();
      const res = await api()
        .post('/api/v1/auth/login')
        .set('X-Client-Type', 'web')
        .send({ email: 'alice@example.com', password: PASSWORD })
        .expect(200);

      expect(res.body.data.refreshToken).toBeUndefined();
      const cookies = res.get('Set-Cookie') ?? [];
      const cookie = cookies.find((c) => c.startsWith('refresh_token='));
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('Path=/api/v1/auth');
      // Outside production web and API share localhost over HTTP: Lax, and no Secure flag that would drop the cookie.
      expect(cookie).toContain('SameSite=Lax');
      expect(cookie).not.toContain('Secure');

      const refreshed = await api()
        .post('/api/v1/auth/refresh')
        .set('X-Client-Type', 'web')
        .set('Cookie', cookie!.split(';')[0])
        .expect(200);
      expect(refreshed.body.data.accessToken).toEqual(expect.any(String));
    });
  });

  describe('passwords', () => {
    it('forgot password is silent for unknown emails', async () => {
      await api()
        .post('/api/v1/auth/forgot-password')
        .send({ email: 'nobody@example.com' })
        .expect(204);
      expect(outbox).toHaveLength(0);
    });

    it('reset password revokes all sessions', async () => {
      const { accessToken } = await signUpCustomer();
      await api()
        .post('/api/v1/auth/forgot-password')
        .send({ email: 'alice@example.com' })
        .expect(204);

      await api()
        .post('/api/v1/auth/reset-password')
        .send({
          token: lastTokenFor('alice@example.com'),
          newPassword: 'NewPass456',
        })
        .expect(204);

      await api()
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(401);
      await api()
        .post('/api/v1/auth/login')
        .send({ email: 'alice@example.com', password: PASSWORD })
        .expect(401);
      await login('alice@example.com', 'NewPass456');
    });

    it('change password keeps the current session only', async () => {
      const { accessToken: current } = await signUpCustomer();
      const { accessToken: other } = await login('alice@example.com');

      const wrong = await api()
        .post('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${current}`)
        .send({ currentPassword: 'Wrong12345', newPassword: 'NewPass456' })
        .expect(401);
      expect(wrong.body.code).toBe('AUTH_WRONG_PASSWORD');
      await api()
        .post('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${current}`)
        .send({ currentPassword: PASSWORD, newPassword: 'NewPass456' })
        .expect(204);

      await api()
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${current}`)
        .expect(200);
      await api()
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${other}`)
        .expect(401);
    });
  });

  describe('invitations', () => {
    it('partner invites staff who accepts and becomes active', async () => {
      const partner = await signUpPartner('owner@hotel.com', 'Hotel Co');
      expect(partner.account.profile).toMatchObject({
        partnerName: 'Hotel Co',
      });
      const partnerToken = partner.accessToken;
      const hotel = await createHotel(partner.account.id);
      const invite = {
        email: 'staff@hotel.com',
        fullName: 'Staff',
        hotelId: hotel.hotelId,
        position: 'Receptionist',
      };

      const { accessToken: customerToken } = await signUpCustomer();
      await api()
        .post('/api/v1/auth/invitations/staff')
        .set('Authorization', `Bearer ${customerToken}`)
        .send(invite)
        .expect(403);

      await api()
        .post('/api/v1/auth/invitations/staff')
        .set('Authorization', `Bearer ${partnerToken}`)
        .send(invite)
        .expect(201);

      // Invited account cannot log in before accepting.
      await api()
        .post('/api/v1/auth/login')
        .send({ email: 'staff@hotel.com', password: PASSWORD })
        .expect(401);

      const token = lastTokenFor('staff@hotel.com');
      const accepted = await api()
        .post('/api/v1/auth/invitations/accept')
        .send({ token, password: PASSWORD })
        .expect(201);
      expect(accepted.body.data.account).toMatchObject({
        role: 'HOTEL_STAFF',
        status: 'ACTIVE',
        emailVerified: true,
        profile: { hotelId: hotel.hotelId, position: 'Receptionist' },
      });

      await api()
        .post('/api/v1/auth/invitations/accept')
        .send({ token, password: PASSWORD })
        .expect(400);
      await login('staff@hotel.com');
    });

    it("a partner cannot invite staff to another partner's hotel", async () => {
      const a = await signUpPartner('a@hotel.com');
      const b = await signUpPartner('b@hotel.com');
      const hotelOfB = await createHotel(b.account.id);

      const res = await api()
        .post('/api/v1/auth/invitations/staff')
        .set('Authorization', `Bearer ${a.accessToken}`)
        .send({
          email: 'staff@hotel.com',
          fullName: 'Staff',
          hotelId: hotelOfB.hotelId,
          position: 'Receptionist',
        })
        .expect(404);
      expect(res.body.code).toBe('HOTEL_NOT_FOUND');
    });

    it('only admins can invite platform managers', async () => {
      await prisma.userAccount.create({
        data: {
          email: 'admin@example.com',
          fullName: 'Admin',
          passwordHash: await argon2.hash(PASSWORD),
          role: UserRole.ADMIN,
          admin: { create: {} },
        },
      });
      const { accessToken: adminToken } = await login('admin@example.com');
      const { accessToken: customerToken } = await signUpCustomer();

      await api()
        .post('/api/v1/auth/invitations/platform-manager')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ email: 'pm@example.com', fullName: 'PM' })
        .expect(403);
      await api()
        .post('/api/v1/auth/invitations/platform-manager')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ email: 'pm@example.com', fullName: 'PM' })
        .expect(201);

      await api()
        .post('/api/v1/auth/invitations/accept')
        .send({ token: lastTokenFor('pm@example.com'), password: PASSWORD })
        .expect(201);
      await login('pm@example.com');
    });
  });
});
