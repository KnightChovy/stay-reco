import { HttpException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  type JWTPayload,
  SignJWT,
} from 'jose';
import type { Env } from '../../../config/env';
import { SocialIdentityService } from './social-identity.service';

const GOOGLE_CLIENT = 'ios-client.apps.googleusercontent.com';
const APPLE_CLIENT = 'com.stayreco.app';

type Keys = Awaited<ReturnType<typeof generateKeyPair>>;

/** The service with our own key set standing in for Google's and Apple's, and the given client ids. */
async function setUp(
  ids: { google?: string[]; apple?: string[] } = {
    google: [GOOGLE_CLIENT],
    apple: [APPLE_CLIENT],
  },
) {
  const keys: Keys = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'k1', alg: 'RS256' };
  const config = {
    get: (key: keyof Env) =>
      key === 'GOOGLE_CLIENT_IDS' ? (ids.google ?? []) : (ids.apple ?? []),
  } as unknown as ConfigService<Env, true>;
  const service = new SocialIdentityService(config);
  const local = createLocalJWKSet({ keys: [jwk] });
  service.keys.GOOGLE = local;
  service.keys.APPLE = local;
  return { service, keys };
}

/** A token as the provider would sign it; `claims` overrides any default. */
function token(
  keys: Keys,
  claims: JWTPayload = {},
  {
    issuer = 'https://accounts.google.com',
    audience = GOOGLE_CLIENT,
    expires = '10m',
  } = {},
) {
  return new SignJWT({
    email: 'Lan@Gmail.com',
    email_verified: true,
    name: 'Nguyễn Thị Lan',
    ...claims,
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(issuer)
    .setAudience(audience)
    .setSubject('google-123')
    .setIssuedAt()
    .setExpirationTime(expires)
    .sign(keys.privateKey);
}

/** The error code an expected failure carries. */
async function codeOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (err) {
    if (err instanceof HttpException) {
      const body = err.getResponse() as { code: string };
      return `${err.getStatus()} ${body.code}`;
    }
    throw err;
  }
  throw new Error('expected a failure');
}

describe('SocialIdentityService', () => {
  it('reads a Google token: verified email lower-cased, the name and the subject', async () => {
    const { service, keys } = await setUp();
    await expect(service.verify('GOOGLE', await token(keys))).resolves.toEqual({
      provider: 'GOOGLE',
      subject: 'google-123',
      email: 'lan@gmail.com',
      name: 'Nguyễn Thị Lan',
    });
    // Google also signs with the short form of its issuer.
    await expect(
      service.verify(
        'GOOGLE',
        await token(keys, {}, { issuer: 'accounts.google.com' }),
      ),
    ).resolves.toMatchObject({ email: 'lan@gmail.com' });
  });

  it('refuses a token for another app, from another issuer, expired or without a verified email', async () => {
    const { service, keys } = await setUp();
    const refused = [
      await token(keys, {}, { audience: 'someone-else' }),
      await token(keys, {}, { issuer: 'https://evil.example' }),
      await token(keys, {}, { expires: '-5m' }),
      await token(keys, { email_verified: false }),
      await token(keys, { email: undefined }),
      'not-a-jwt',
    ];
    for (const t of refused) {
      expect(await codeOf(service.verify('GOOGLE', t))).toBe(
        '401 AUTH_SOCIAL_TOKEN_INVALID',
      );
    }
    // Signed by another key: not the provider's.
    const other = await generateKeyPair('RS256');
    expect(await codeOf(service.verify('GOOGLE', await token(other)))).toBe(
      '401 AUTH_SOCIAL_TOKEN_INVALID',
    );
  });

  it('reads an Apple token, whose email_verified may be a string, and never a name', async () => {
    const { service, keys } = await setUp();
    const apple = await token(
      keys,
      { email: 'abc@privaterelay.appleid.com', email_verified: 'true' },
      { issuer: 'https://appleid.apple.com', audience: APPLE_CLIENT },
    );
    await expect(service.verify('APPLE', apple)).resolves.toEqual({
      provider: 'APPLE',
      subject: 'google-123',
      email: 'abc@privaterelay.appleid.com',
      name: null,
    });
    // A Google token is not an Apple one.
    expect(await codeOf(service.verify('APPLE', await token(keys)))).toBe(
      '401 AUTH_SOCIAL_TOKEN_INVALID',
    );
  });

  it('checks the nonce, raw or hashed, when the app sends one', async () => {
    const { service, keys } = await setUp();
    const apple = (nonce: string) =>
      token(
        keys,
        { nonce },
        { issuer: 'https://appleid.apple.com', audience: APPLE_CLIENT },
      );
    const hashed = createHash('sha256').update('raw-nonce').digest('hex');
    await expect(
      service.verify('APPLE', await apple('raw-nonce'), 'raw-nonce'),
    ).resolves.toBeTruthy();
    await expect(
      service.verify('APPLE', await apple(hashed), 'raw-nonce'),
    ).resolves.toBeTruthy();
    expect(
      await codeOf(
        service.verify('APPLE', await apple('raw-nonce'), 'another'),
      ),
    ).toBe('401 AUTH_SOCIAL_TOKEN_INVALID');
  });

  it('answers 503 when the provider has no client id configured', async () => {
    const { service, keys } = await setUp({ google: [GOOGLE_CLIENT] });
    expect(await codeOf(service.verify('APPLE', await token(keys)))).toBe(
      '503 AUTH_SOCIAL_DISABLED',
    );
  });
});
