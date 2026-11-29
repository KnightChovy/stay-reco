import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { enrichDocument } from './common/swagger/enrich-document';

export const SWAGGER_PATH = 'api/docs';

const TAGS: [name: string, description: string][] = [
  [
    'auth',
    'Sign-up, sign-in, tokens, sessions, passwords and invitations. Guide: docs/api/auth.md',
  ],
  ['catalog', 'Public lists used by forms and search filters'],
  [
    'hotels',
    'Hotels of a partner: details, amenities, policies, room config, images. Guide: docs/api/partner.md',
  ],
  [
    'rooms',
    'Room types, their images and physical rooms. Guide: docs/api/partner.md',
  ],
  [
    'pricing',
    'Pricing rules, the nightly price preview and the rooms on sale per day. Guide: docs/api/partner.md#pricing-rules-phase-2, rules: docs/money-rules.md',
  ],
  [
    'bookings',
    'Bookings with a 15-minute hold, payment details and the booking page. Guide: docs/api/customer.md#bookings',
  ],
  [
    'disputes',
    'Booking disputes: the customer reports a hotel fault, the hotel answers, a platform manager decides and may refund from the hotel wallet. Guide: docs/api/manager.md#disputes, rules: docs/money-rules.md (7.4)',
  ],
  [
    'front-desk',
    'Booking lookup, room assignment and check-in by the front desk. Guide: docs/api/staff.md#front-desk-phase-3',
  ],
  [
    'notifications',
    'In-app notifications of the signed-in account, next to the booking emails. Guide: docs/api/customer.md#notifications-phase-3',
  ],
  [
    'payments',
    'SePay webhook (called by SePay) and the development payment simulator. Rules: docs/money-rules.md',
  ],
  [
    'search',
    'Public hotel search and hotel / room type pages with prices for a stay. Guide: docs/api/customer.md',
  ],
  [
    'staff',
    'Staff of a hotel, managed by its owner. Guide: docs/api/partner.md#staff',
  ],
  [
    'verification',
    'Hotel verification: partner submissions and the platform manager review. Guides: docs/api/partner.md, docs/api/manager.md',
  ],
  [
    'dashboard',
    'Partner dashboard: action items, today, KPIs with the previous period, chart series, occupancy forecast. Guide: docs/api/partner-dashboard.md',
  ],
  [
    'reviews',
    'Post-stay reviews: the rating criteria, writing and editing a review, the rating figures of a hotel, photos, and reporting a review. Guide: docs/api/reviews.md',
  ],
  [
    'promotions',
    'Discount campaigns and personal voucher codes, and the quote that decides what a booking is charged. Guide: docs/api/promotions.md, rules: docs/money-rules.md',
  ],
  [
    'add-ons',
    'Services a hotel sells on top of the room: the catalogue, booking them with the stay, and front-desk add-ons collected at check-out. Guide: docs/api/add-ons.md',
  ],
  [
    'loyalty',
    'Loyalty points: the balance and tier, earning at check-out, spending on a booking, the history. Guide: docs/api/loyalty.md',
  ],
  [
    'wallet',
    'The customer wallet: balance, movements, and paying a whole booking from it. Guide: docs/api/customer-wallet.md, rules: docs/money-rules.md',
  ],
  [
    'preferences',
    'Saved customer preferences, free-form keys the backend does not interpret. Guide: docs/api/customer-wallet.md#preferences',
  ],
  [
    'recommendations',
    'Hotels picked for a customer by the trained recommender (recommender/, the two-sided rule of stayreco-experiment). Guide: docs/api/assistant.md#recommendations',
  ],
  [
    'assistant',
    'The customer chat assistant: searches, recommends and proposes bookings the customer confirms with one click. Guide: docs/api/assistant.md',
  ],
  [
    'inbox',
    "The hotel's Unified Inbox (SRS 3.8.1): the assistant chats about the hotel, customers asking for a person first; staff with CUSTOMER_CARE take one over, write, and hand it back. Guide: docs/api/assistant.md#staff-inbox",
  ],
  [
    'alerts',
    'Unusual bookings, repeated unpaid holds, low reviews and negative wallets raised by the detection job (SRS 3.8.4-3.8.5), taken and closed with a note by staff. Guide: docs/api/partner.md#alerts',
  ],
  [
    'onboarding',
    "First-login preferences (destinations, hotels, views, styles, budget) saved as the customer's preferences, and the platform's welcome voucher for finishing. Guide: docs/api/onboarding.md, rules: docs/money-rules.md",
  ],
  [
    'payouts',
    'Hotel withdrawals: a partner asks to be paid out of the available balance and a platform manager marks it paid or rejects it. Guide: docs/api/partner.md#withdrawals, docs/api/manager.md',
  ],
  [
    'platform',
    'Platform manager figures and lists: revenue, commissions, cash flow, the dashboard and the hotels. Guide: docs/api/manager.md#platform-figures',
  ],
  [
    'compliance',
    'Compliance cases a platform manager opens on a hotel, and the partner suspension requests sent to the admin. Guide: docs/api/manager.md#compliance-cases',
  ],
  [
    'admin',
    'Admin only: accounts, partner suspensions, commission rates, payments and settings, and the logs. Guide: docs/api/admin.md',
  ],
  [
    'marketing',
    'AI marketing: the brand voice, drafts the owner approves, the picture, connecting a page, the posting calendar and how a post did. Guide: docs/api/marketing.md, Facebook setup: docs/social-setup.md',
  ],
];

/** The OpenAPI document served by Swagger UI; also built by the Swagger e2e test. */
export function createSwaggerDocument(app: INestApplication) {
  const builder = new DocumentBuilder()
    .setTitle('StayReco API')
    .setDescription(
      [
        'Every route requires `Authorization: Bearer <accessToken>` unless its description says it is public. Click **Authorize** and paste the `accessToken` from `POST /auth/login`.',
        'Every success body is `{ success: true, message, data, meta? }`; every error body is `{ success: false, message, code, details? }`. Branch on `code`, never on `message`. Each operation lists the codes it can return under its error responses.',
        'Web clients send `X-Client-Type: web` on the routes that issue tokens to receive the refresh token as an httpOnly cookie; mobile receives it in the body.',
        'All routes are rate limited; strict limits on sign-in and email routes answer 429 `TOO_MANY_REQUESTS`.',
        'Flows and conventions: docs/api-guide.md. Endpoints by user role: docs/api/.',
      ].join('\n\n'),
    )
    .setVersion('1.0')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' })
    .addSecurityRequirements('bearer');
  for (const [name, description] of TAGS) builder.addTag(name, description);

  return enrichDocument(SwaggerModule.createDocument(app, builder.build()));
}

/** Swagger UI at /api/docs, raw spec at /api/docs-json. Not enabled in production. */
export function setupSwagger(app: INestApplication) {
  SwaggerModule.setup(SWAGGER_PATH, app, createSwaggerDocument(app), {
    swaggerOptions: { persistAuthorization: true },
    customSiteTitle: 'StayReco API',
  });
}
