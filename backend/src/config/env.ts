import { z } from 'zod';

/** "true" / "false" from .env (z.coerce.boolean would treat "false" as true). */
const booleanString = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');

/** "a, b,c" → ["a", "b", "c"]; empty or missing → []. */
const commaList = z
  .string()
  .default('')
  .transform((v) =>
    v
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
  );

const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.string().min(1),
    CORS_ORIGINS: z
      .string()
      .default('')
      .transform((v) =>
        v
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean),
      ),
    WEB_APP_URL: z.url(),
    JWT_ACCESS_SECRET: z.string().min(32),
    /** Signs the e-voucher QR tokens (`GET /bookings/:id/voucher`). Changing it invalidates the vouchers already shown. */
    VOUCHER_SIGNING_SECRET: z.string().min(32),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
    /**
     * OAuth client ids whose Google ID tokens `POST /auth/google` accepts (the `aud` claim), comma-separated: the iOS,
     * Android and web clients of the Google Cloud project. Empty: the endpoint answers 503 AUTH_SOCIAL_DISABLED.
     */
    GOOGLE_CLIENT_IDS: commaList,
    /**
     * Audiences of Sign in with Apple identity tokens `POST /auth/apple` accepts, comma-separated: the iOS bundle id
     * (and a Services ID for the web, if one is added). Empty: the endpoint answers 503 AUTH_SOCIAL_DISABLED.
     */
    APPLE_CLIENT_IDS: commaList,
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
    /** Email verification code mailed after registration. */
    EMAIL_OTP_TTL_MINUTES: z.coerce.number().int().positive().default(10),
    EMAIL_OTP_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
    /** Platform commission (%) given to newly registered partners. Business rule: 8–15%. */
    DEFAULT_COMMISSION_RATE: z.coerce.number().min(8).max(15),
    /** Holding period (BR-22): days after check-out or no-show before the hotel's money becomes available. */
    WALLET_HOLD_DAYS: z.preprocess(
      (v) => (v === '' ? undefined : v),
      z.coerce.number().int().min(0).default(1),
    ),
    /** Review window (BR-12): days after check-out during which a guest may write or edit the review of a stay. */
    REVIEW_WINDOW_DAYS: z.preprocess(
      (v) => (v === '' ? undefined : v),
      z.coerce.number().int().min(1).default(30),
    ),
    /**
     * The welcome voucher a customer earns by finishing onboarding (docs/design/onboarding-welcome-voucher.md, W5):
     * percent of the rooms, at most 8 (the platform cap, money-rules §2.1), so start-up refuses more.
     */
    WELCOME_VOUCHER_PERCENT: z.preprocess(
      (v) => (v === '' ? undefined : v),
      z.coerce.number().positive().max(8).default(5),
    ),
    /** The most the welcome voucher takes off, in whole dong. */
    WELCOME_VOUCHER_MAX_DISCOUNT: z.preprocess(
      (v) => (v === '' ? undefined : v),
      z.coerce.number().int().positive().default(200_000),
    ),
    /** The smallest room subtotal the welcome voucher applies to, in whole dong; 0 for none. */
    WELCOME_VOUCHER_MIN_BOOKING: z.preprocess(
      (v) => (v === '' ? undefined : v),
      z.coerce.number().int().min(0).default(500_000),
    ),
    /** Days the welcome voucher is valid for, counting the day it is issued. */
    WELCOME_VOUCHER_DAYS: z.preprocess(
      (v) => (v === '' ? undefined : v),
      z.coerce.number().int().min(1).default(30),
    ),
    /** Gemini API key for the marketing writer. Leave empty to disable it: the endpoints answer 503. */
    GEMINI_API_KEY: z.string().optional(),
    /** Model the marketing writer calls. Flash is the default: a draft costs a fraction of a cent. */
    GEMINI_MODEL: z.string().default('gemini-3.8-flash'),
    /** Model that draws the picture of a draft (A4). Billed per image, far above a caption: see model-pricing.ts. */
    GEMINI_IMAGE_MODEL: z.string().default('gemini-3.1-flash-image'),
    /**
     * The Meta Graph API version the Facebook and Instagram publishers call. It has to be a version the connected
     * app is allowed to use; Meta retires one about every two years.
     */
    META_GRAPH_VERSION: z.string().default('v26.0'),
    /**
     * The Meta app the owner-facing connect flow runs through. Leave `META_APP_ID` empty and the OAuth endpoints
     * answer 503: pasting a page token by hand still works, which is how the flow is demonstrated without an app.
     */
    META_APP_ID: z.string().optional(),
    /** The app secret. Never leaves the server: it is what turns Facebook's one-time code into a token. */
    META_APP_SECRET: z.string().optional(),
    /**
     * Where Facebook sends the owner's browser back to. It must match a Valid OAuth Redirect URI on the app
     * exactly, including the scheme and any trailing slash, and it is a page in our frontend rather than an API
     * route: a redirect carries no Authorization header, so that page posts the code back inside the owner's session.
     */
    META_OAUTH_REDIRECT_URI: z.string().url().optional(),
    /**
     * Ask Facebook for the Instagram scopes too. Only an app with the Instagram use case added may: without it the
     * login dialog stops on "Invalid Scopes: instagram_basic, instagram_content_publish". Off: Facebook pages only.
     */
    META_INSTAGRAM: booleanString,
    /**
     * Python of the recommender (`recommender/`), e.g. the conda env's python.exe. Set, a customer who finishes
     * onboarding or changes preferences gets the model's own list in seconds (`train.py --customer`); empty, they keep
     * the list ranked from their preferences until the nightly run.
     */
    RECOMMENDER_PYTHON: z.string().optional(),
    /**
     * Access token of the Expo account, only needed when "enhanced push security" is turned on for the project in
     * Expo. Empty: pushes are sent without it, which Expo accepts by default.
     */
    EXPO_ACCESS_TOKEN: z.string().optional(),
    /** `train.py` of the recommender; defaults to ../recommender/train.py from where the API runs. */
    RECOMMENDER_SCRIPT: z.string().optional(),
    /**
     * Base URL of the recommender service (`recommender/service.py`), for a host with no Python beside the API
     * (Render). Set, it is asked to score the customer instead of running `train.py --customer`; it wins over
     * RECOMMENDER_PYTHON.
     */
    RECOMMENDER_URL: z.preprocess(
      (v) => (v === '' ? undefined : v),
      z.string().url().optional(),
    ),
    /** The shared secret the recommender service expects (its RECOMMENDER_TOKEN). Needed with RECOMMENDER_URL. */
    RECOMMENDER_TOKEN: z.string().optional(),
    /** Spend cap per hotel per calendar month, in US dollars (phase 5 Definition of Done). */
    AI_MONTHLY_BUDGET_USD: z.preprocess(
      (v) => (v === '' ? undefined : v),
      z.coerce.number().positive().default(5),
    ),
    /**
     * Spend cap of the assistant chat per customer per calendar month, in US dollars. Unset (the default) means no cap,
     * for demos; set it (e.g. 0.5, about 70 messages) once real customers use the chat.
     */
    AI_ASSISTANT_MONTHLY_BUDGET_USD: z.preprocess(
      (v) => (v === '' ? undefined : v),
      z.coerce.number().positive().optional(),
    ),
    /** SMTP for real emails. Leave SMTP_HOST empty to print emails to the console instead (dev, tests). */
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().positive().default(587),
    /** true for port 465 (implicit TLS); false for 587 (STARTTLS). */
    SMTP_SECURE: booleanString,
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    /** Sender shown to users, e.g. "StayReco <stayreco.noreply@gmail.com>". */
    MAIL_FROM: z.string().optional(),
    /** Where replies to the emails go (support inbox); the email footer then invites the reader to reply. Optional. */
    MAIL_REPLY_TO: z.preprocess(
      (v) => (v === '' ? undefined : v),
      z.email().optional(),
    ),
    /** Cloudinary for hotel images and verification documents. Leave empty to disable uploads (they answer 503). */
    CLOUDINARY_CLOUD_NAME: z.string().optional(),
    CLOUDINARY_API_KEY: z.string().optional(),
    CLOUDINARY_API_SECRET: z.string().optional(),
    /**
     * AES-256-GCM key for beneficiary account numbers (contract D12): 32 random bytes in base64. Never change it once
     * data exists, or stored numbers can no longer be read. Generate:
     * node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
     */
    BENEFICIARY_ENCRYPTION_KEY: z
      .string()
      .refine(
        (v) => Buffer.from(v, 'base64').length === 32,
        'must be 32 bytes encoded in base64',
      ),
    /**
     * Platform bank account linked to SePay, shown on the payment page with a VietQR image (qr.sepay.vn).
     * `SEPAY_BANK_CODE` is the bank short name SePay uses (e.g. MBBank, Vietcombank). Demo values until deploy.
     */
    SEPAY_BANK_CODE: z.string().min(1).default('MBBank'),
    SEPAY_BANK_NAME: z.string().min(1).default('MB Bank'),
    SEPAY_ACCOUNT_NUMBER: z.string().min(1).default('0000000000'),
    SEPAY_ACCOUNT_NAME: z.string().min(1).default('STAYRECO DEMO'),
    /**
     * Turns on `POST /dev/bookings/:id/simulate-payment`, which confirms a booking without a transfer. Off unless set
     * to "true", and always off when NODE_ENV=production, so a server started without NODE_ENV never exposes it.
     */
    PAYMENT_SIMULATOR: booleanString,
    /**
     * API key SePay sends with every webhook call (`Authorization: Apikey <key>`), the same value as in the SePay
     * dashboard. Required in production; without it the webhook refuses every call.
     */
    SEPAY_WEBHOOK_API_KEY: z.preprocess(
      (v) => (v === '' ? undefined : v),
      z.string().min(16).optional(),
    ),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && !env.SEPAY_WEBHOOK_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['SEPAY_WEBHOOK_API_KEY'],
        message: 'SEPAY_WEBHOOK_API_KEY is required in production',
      });
    }
    if (env.CLOUDINARY_CLOUD_NAME) {
      for (const key of [
        'CLOUDINARY_API_KEY',
        'CLOUDINARY_API_SECRET',
      ] as const) {
        if (!env[key]) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `${key} is required when CLOUDINARY_CLOUD_NAME is set`,
          });
        }
      }
    }
    if (!env.SMTP_HOST) return;
    for (const key of ['SMTP_USER', 'SMTP_PASS', 'MAIL_FROM'] as const) {
      if (!env[key]) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: `${key} is required when SMTP_HOST is set`,
        });
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(
      `Invalid environment variables:\n${z.prettifyError(result.error)}`,
    );
  }
  return result.data;
}
