import {
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import {
  createRemoteJWKSet,
  errors,
  jwtVerify,
  type JWTPayload,
  type JWTVerifyGetKey,
} from 'jose';
import { ErrorCode } from '../../../common/errors/error-code';
import type { Env } from '../../../config/env';

export type SocialProvider = 'GOOGLE' | 'APPLE';

/** Who the provider says signed in, once its token has been checked. */
export interface SocialIdentity {
  provider: SocialProvider;
  /** The provider's stable user id (`sub`). */
  subject: string;
  /** Verified by the provider, lower-cased. An Apple "Hide My Email" relay address is stable per app. */
  email: string;
  /** Google gives it in the token; Apple never does (the app sends it on the first sign-in). */
  name: string | null;
}

const PROVIDERS = {
  GOOGLE: {
    label: 'Google',
    keys: 'https://www.googleapis.com/oauth2/v3/certs',
    // Google signs with either form of its issuer.
    issuer: ['https://accounts.google.com', 'accounts.google.com'],
    audiences: 'GOOGLE_CLIENT_IDS',
  },
  APPLE: {
    label: 'Apple',
    keys: 'https://appleid.apple.com/auth/keys',
    issuer: ['https://appleid.apple.com'],
    audiences: 'APPLE_CLIENT_IDS',
  },
} as const satisfies Record<
  SocialProvider,
  {
    label: string;
    keys: string;
    issuer: string[];
    audiences: 'GOOGLE_CLIENT_IDS' | 'APPLE_CLIENT_IDS';
  }
>;

const invalidToken = (provider: SocialProvider, why: string) =>
  new UnauthorizedException({
    code: ErrorCode.AUTH_SOCIAL_TOKEN_INVALID,
    message: `The ${PROVIDERS[provider].label} sign-in could not be verified: ${why}`,
  });

/** Apple sends `email_verified` as a boolean or as the string "true". */
const isTrue = (v: unknown) => v === true || v === 'true';

/**
 * Checks a Google ID token or a Sign in with Apple identity token: signed with the provider's published keys, issued
 * by it, for one of our client ids, not expired, and carrying a verified email. Nothing is called on the provider but
 * its key set, which jose fetches once and caches.
 */
@Injectable()
export class SocialIdentityService {
  private readonly logger = new Logger('SocialIdentity');

  /** The providers' public keys. Replaced by local key sets in the tests, which sign their own tokens. */
  readonly keys: Record<SocialProvider, JWTVerifyGetKey> = {
    GOOGLE: createRemoteJWKSet(new URL(PROVIDERS.GOOGLE.keys)),
    APPLE: createRemoteJWKSet(new URL(PROVIDERS.APPLE.keys)),
  };

  constructor(private readonly config: ConfigService<Env, true>) {}

  /**
   * @param nonce For Apple: the raw nonce the app passed to Sign in with Apple. The token carries it as is or as its
   * SHA-256 (what the native SDK sends), and either is accepted; a token without the expected nonce is refused.
   */
  async verify(
    provider: SocialProvider,
    token: string,
    nonce?: string,
  ): Promise<SocialIdentity> {
    const { issuer, audiences, label } = PROVIDERS[provider];
    const audience = this.config.get(audiences, { infer: true });
    if (!audience.length) {
      throw new ServiceUnavailableException({
        code: ErrorCode.AUTH_SOCIAL_DISABLED,
        message: `${label} sign-in is not configured`,
      });
    }

    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(token, this.keys[provider], {
        issuer,
        audience,
        algorithms: ['RS256', 'ES256'],
        clockTolerance: 60,
      }));
    } catch (err) {
      if (err instanceof errors.JWTExpired) {
        throw invalidToken(provider, 'the token has expired');
      }
      if (
        err instanceof errors.JOSEError &&
        !(err instanceof errors.JWKSTimeout)
      ) {
        throw invalidToken(provider, 'the token is not valid for this app');
      }
      // Anything else comes from fetching the provider's key set (timeout, network): not the customer's fault.
      this.logger.warn(`${label} key set unavailable: ${String(err)}`);
      throw new ServiceUnavailableException({
        code: ErrorCode.SERVICE_UNAVAILABLE,
        message: `${label} did not answer; try again`,
      });
    }

    const email =
      typeof payload.email === 'string'
        ? payload.email.trim().toLowerCase()
        : '';
    if (!payload.sub || !email || !isTrue(payload.email_verified)) {
      throw invalidToken(provider, 'the account has no verified email');
    }
    if (nonce !== undefined) {
      const hashed = createHash('sha256').update(nonce).digest('hex');
      if (payload.nonce !== nonce && payload.nonce !== hashed) {
        throw invalidToken(provider, 'the nonce does not match');
      }
    }
    const name =
      provider === 'GOOGLE' && typeof payload.name === 'string'
        ? payload.name.trim()
        : '';
    return { provider, subject: payload.sub, email, name: name || null };
  }
}
