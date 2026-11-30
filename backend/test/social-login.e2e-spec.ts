// First: sets the client ids before the app module is loaded.
import { APPLE_CLIENT, GOOGLE_CLIENT } from './social-login.env';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  type JWTPayload,
  SignJWT,
} from 'jose';
import { SocialIdentityService } from '../src/modules/auth/services/social-identity.service';
import { createTestApp, PASSWORD } from './helpers';

describe('Google and Apple sign-in (e2e)', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let keys: Awaited<ReturnType<typeof generateKeyPair>>;

  /** A token as Google or Apple would sign it, with our test key standing in for theirs. */
  const token = (
    provider: 'google' | 'apple',
    email: string,
    claims: JWTPayload = {},
  ) =>
    new SignJWT({
      email,
      email_verified: provider === 'google' ? true : 'true',
      ...(provider === 'google' && { name: 'Trần Văn Google' }),
      ...claims,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .setIssuer(
        provider === 'google'
          ? 'https://accounts.google.com'
          : 'https://appleid.apple.com',
      )
      .setAudience(provider === 'google' ? GOOGLE_CLIENT : APPLE_CLIENT)
      .setSubject(`${provider}-${email}`)
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(keys.privateKey);

  const google = async (email: string, status: number, claims?: JWTPayload) =>
    t
      .api()
      .post('/api/v1/auth/google')
      .send({ idToken: await token('google', email, claims) })
      .expect(status);

  const audits = (action: string) =>
    t.prisma.auditLog.findMany({
      where: { action },
      orderBy: { createdAt: 'asc' },
    });

  beforeAll(async () => {
    t = await createTestApp();
    keys = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'test' };
    const social = t.app.get(SocialIdentityService);
    social.keys.GOOGLE = createLocalJWKSet({ keys: [jwk] });
    social.keys.APPLE = createLocalJWKSet({ keys: [jwk] });
  });

  beforeEach(async () => {
    await t.reset();
  });

  afterAll(async () => {
    await t.app.close();
  });

  it('creates an active customer on the first Google sign-in and signs the same one in again', async () => {
    const first = await google('Lan@Gmail.com', 200);
    expect(first.body.data).toMatchObject({
      account: {
        email: 'lan@gmail.com',
        fullName: 'Trần Văn Google',
        role: 'CUSTOMER',
        status: 'ACTIVE',
        emailVerified: true,
      },
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
    });
    const stored = await t.prisma.userAccount.findUniqueOrThrow({
      where: { email: 'lan@gmail.com' },
      include: { customer: true },
    });
    expect(stored.passwordHash).toBeNull();
    expect(stored.customer).not.toBeNull();

    // The access token works like one from a password sign-in.
    await t
      .api()
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${first.body.data.accessToken}`)
      .expect(200);

    const again = await google('lan@gmail.com', 200);
    expect(again.body.data.account.id).toBe(first.body.data.account.id);
    expect(await t.prisma.userAccount.count()).toBe(1);

    const registered = await audits('ACCOUNT_REGISTERED');
    expect(registered).toHaveLength(1);
    expect(JSON.parse(registered[0].newValue!)).toMatchObject({
      provider: 'GOOGLE',
    });
    expect(await audits('LOGIN_SUCCESS')).toHaveLength(2);
  });

  it('signs in a customer who registered with a password, and activates one still waiting for the email code', async () => {
    const existing = await t.signIn('CUSTOMER', 'binh@gmail.com');
    const res = await google('binh@gmail.com', 200);
    expect(res.body.data.account.id).toBe(existing.id);
    // The password keeps working.
    await t
      .api()
      .post('/api/v1/auth/login')
      .send({ email: 'binh@gmail.com', password: PASSWORD })
      .expect(200);

    await t
      .api()
      .post('/api/v1/auth/register/customer')
      .send({ email: 'chi@gmail.com', password: PASSWORD, fullName: 'Chi' })
      .expect(201);
    const activated = await google('chi@gmail.com', 200);
    expect(activated.body.data.account).toMatchObject({
      fullName: 'Chi',
      status: 'ACTIVE',
      emailVerified: true,
    });
  });

  it('refuses the email of a hotel or platform account, a suspended customer and a bad token', async () => {
    await t.signIn('HOTEL_PARTNER', 'owner@hotel.vn');
    const partner = await google('owner@hotel.vn', 409);
    expect(partner.body.code).toBe('AUTH_SOCIAL_ACCOUNT_NOT_ALLOWED');

    const suspended = await t.signIn('CUSTOMER', 'dung@gmail.com');
    await t.prisma.userAccount.update({
      where: { userAccountId: suspended.id },
      data: { status: 'SUSPENDED' },
    });
    expect((await google('dung@gmail.com', 403)).body.code).toBe(
      'AUTH_ACCOUNT_SUSPENDED',
    );

    const unverified = await google('em@gmail.com', 401, {
      email_verified: false,
    });
    expect(unverified.body.code).toBe('AUTH_SOCIAL_TOKEN_INVALID');
    await t
      .api()
      .post('/api/v1/auth/google')
      .send({ idToken: 'not-a-token' })
      .expect(401);

    // Nothing was created, and each refusal of a known account is logged.
    expect(await t.prisma.userAccount.count()).toBe(2);
    const failed = await audits('LOGIN_FAILED');
    expect(
      failed.map((a) => (JSON.parse(a.newValue!) as { reason: string }).reason),
    ).toEqual(['SOCIAL_NOT_CUSTOMER', 'ACCOUNT_SUSPENDED']);
  });

  it('names a new Apple account with the name the app sends, and gives the web a cookie', async () => {
    const res = await t
      .api()
      .post('/api/v1/auth/apple')
      .set('X-Client-Type', 'web')
      .send({
        identityToken: await token('apple', 'xyz@privaterelay.appleid.com'),
        fullName: 'Phạm Minh Apple',
      })
      .expect(200);
    expect(res.body.data.account).toMatchObject({
      email: 'xyz@privaterelay.appleid.com',
      fullName: 'Phạm Minh Apple',
    });
    expect(res.body.data.refreshToken).toBeUndefined();
    expect(String(res.headers['set-cookie'])).toContain('refresh_token=');

    // Apple sends no name later; the account keeps its own.
    const later = await t
      .api()
      .post('/api/v1/auth/apple')
      .send({
        identityToken: await token('apple', 'xyz@privaterelay.appleid.com'),
      })
      .expect(200);
    expect(later.body.data.account.fullName).toBe('Phạm Minh Apple');

    // A Google token is not accepted as an Apple one.
    await t
      .api()
      .post('/api/v1/auth/apple')
      .send({ identityToken: await token('google', 'a@gmail.com') })
      .expect(401);
  });
});
