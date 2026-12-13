# API: Admin (`ADMIN`)

Status: `BE Done`. FE screens: `admin/*`. Decisions M8–M10 in [phases/phase-6-reporting-admin.md](../phases/phase-6-reporting-admin.md). Inviting a platform manager is already built: `POST /auth/invitations/platform-manager` ([auth.md](./auth.md)). System AI settings (UC81) belong to the AI phase.

Every route on this page is for `ADMIN` only; every other role gets `403 FORBIDDEN`. Lists follow [api-guide.md §5](../api-guide.md#5-lists-pagination-filtering-sorting); periods follow the manager's figures ([manager.md](./manager.md#platform-figures)): `from`/`to` together or not at all, default the last 30 days.

## Dashboard

| Method | Path | Query | Response |
|---|---|---|---|
| GET | `/admin/stats` | `?from=&to=` | `AdminOverview` |

UC77, SRS 3.16.1. Each block links to its list.

```jsonc
{ "period": { "from": "…", "to": "…", "days": 30 }, "generatedAt": "…",
  "accounts": [ { "role": "CUSTOMER", "total": 18420, "active": 18200, "suspended": 3, "invited": 0,
                  "new": { "value": 812, "previous": 760, "deltaPercent": 6.8 } } ],   // one per role
  "suspensionRequests": { "pending": 1, "oldestRequestedAt": "…" },
  "payments": {
    "unmatchedTransfers": 2,       // SePay transfers that confirmed nothing, in the period
    "lateTransfers": 1,            // for a booking no longer waiting for payment
    "refundsPending": 4 },         // invoices REFUND_PENDING now
  "securityEvents": [ { "id": "uuid", "action": "ACCOUNT_LOCKED", "severity": "WARNING", "at": "…",
                        "actor": { "id": "uuid", "fullName": "…", "role": "CUSTOMER" }, "ip": "…" } ] }   // the 10 latest WARNING or CRITICAL
```

## Users

| Method | Path | Body / Query | Response |
|---|---|---|---|
| GET | `/admin/users` | `?search=&role=&status=&sort=&page=&pageSize=` (`adminUserListQuerySchema`) | `AdminUserSummary[]` + `meta` |
| GET | `/admin/users/:id` | | `AdminUser` |
| POST | `/admin/users/:id/suspend` | `{ reason }` | `AdminUser` |
| POST | `/admin/users/:id/activate` | `{ reason }` | `AdminUser` |

UC82, SRS 3.16.2–3.16.3, decision M9.

- **List**: `search` matches the name, the email or the phone (account phone or a partner's contact phone, compared on digits from 4 digits, `+84` = `0`); `role` and `status` may be repeated; `sort`: `created-desc` (default), `created-asc`, `name-asc`. `organization` is the partner's company for a partner, the hotel for a staff member, `null` otherwise.
- **Detail**: the summary, the role's details (partner: status, commission rate, hotels; staff: hotel, position, permissions), the number of signed-in devices, the 50 latest audit events done by or about the account, and for a partner its suspension requests.
- **Suspend** (lock the account): `ACTIVE` or `INVITED` → `SUSPENDED`, every session revoked at once; the person cannot sign in (`AUTH_ACCOUNT_SUSPENDED`) and is emailed with the reason. Not for an admin account, the admin's own included (`403 FORBIDDEN`).
- **Activate**: `SUSPENDED` → `ACTIVE` (an invited person who never set a password goes back to `INVITED`), emailed. Staff turned off by their hotel (`DEACTIVATED`) are the partner's to turn back on.
- Any other status: `409 ACCOUNT_STATUS_CONFLICT`. Unknown account: `404 USER_NOT_FOUND`. Both actions need a reason (1–500 characters) and are written to the audit log (`ACCOUNT_SUSPENDED`, `ACCOUNT_ACTIVATED`).

```jsonc
// AdminUserSummary
{ "id": "uuid", "fullName": "…", "email": "…", "role": "HOTEL_PARTNER", "status": "ACTIVE",
  "organization": "Công ty An Nhiên", "createdAt": "…", "lastSignInAt": "…" }    // null if never

// AdminUser = summary +
{ "phone": "…", "avatarUrl": null, "activeSessions": 2,
  "partner": { "status": "APPROVED", "commissionRate": 8, "hotels": [ { "id": "uuid", "name": "…", "status": "ACTIVE" } ] },
  "staff": null,                                       // { hotel, position, permissions } for staff
  "suspensionRequests": [ { "id": "uuid", "status": "PENDING", … } ],
  "timeline": [ { "id": "uuid", "action": "LOGIN_SUCCESS", "severity": "INFO", "at": "…",
                  "actor": { "id": "uuid", "fullName": "…", "role": "HOTEL_PARTNER" }, "entity": null,
                  "details": null, "ip": "…" } ] }   // AuditLogEntry, see System logs
```

## Partners

| Method | Path | Body | Response |
|---|---|---|---|
| PATCH | `/admin/partners/:partnerId/commission-rate` | `{ rate }` (8–15, at most 2 decimals) | `AdminUser` |
| POST | `/admin/partners/:partnerId/reinstate` | `{ reason }` | `AdminUser` |

- **Commission rate** (BR-13): applies to bookings made from now on; existing bookings keep the rate fixed when they were made. Written to the audit log with the old and new rates (`COMMISSION_RATE_CHANGED`).
- **Reinstate**: a suspended partner (`hotel_partner.status = SUSPENDED`) goes back to `APPROVED`; its active hotels are listed and bookable again; emailed with the reason (`PARTNER_REINSTATED`). A partner that is not suspended: `409 PARTNER_STATUS_CONFLICT`. Unknown: `404 PARTNER_NOT_FOUND`.

## Suspension requests

| Method | Path | Body / Query | Response |
|---|---|---|---|
| GET | `/admin/suspension-requests` | `?status=&page=&pageSize=` | `SuspensionRequest[]` + `meta` |
| POST | `/admin/suspension-requests/:id/approve` | `{ reason }` | `SuspensionRequest` |
| POST | `/admin/suspension-requests/:id/reject` | `{ reason }` | `SuspensionRequest` |

UC83, BR-15, decisions M8–M9. A request is sent by a platform manager from a compliance case ([manager.md](./manager.md#compliance-cases)).

- **List**: `PENDING` by default, oldest first; `status` may be repeated, and decided requests come newest first. A request is the `SUSPENSION_REQUESTED` event of a case, decided by the next `SUSPENSION_APPROVED` / `SUSPENSION_REJECTED` event of that case (no table, M8).
- Two admins deciding the same request at once: one succeeds, the other gets `409 SUSPENSION_STATUS_CONFLICT`.
- **Approve**: the partner becomes `SUSPENDED` (its hotels leave the search and take no new bookings; bookings already made are served; the owner can read but not change anything; pending withdrawals stay for the manager). The partner and the manager who asked are notified.
- **Reject**: the partner is not changed; the manager is notified with the reason.
- Only a `PENDING` request can be decided (`409 SUSPENSION_STATUS_CONFLICT`); unknown id: `404 SUSPENSION_REQUEST_NOT_FOUND`.

```jsonc
// SuspensionRequest
{ "id": "uuid", "status": "PENDING",                 // PENDING | APPROVED | REJECTED
  "partner": { "id": "uuid", "name": "…", "status": "APPROVED" },
  "case": { "id": "uuid", "type": "FAKE_LISTING", "severity": "HIGH" },
  "reason": "…", "requestedBy": { "id": "uuid", "fullName": "…" }, "requestedAt": "…",
  "decidedBy": null, "decidedAt": null, "decisionReason": null }
```

## System logs

| Method | Path | Query | Response |
|---|---|---|---|
| GET | `/admin/audit-logs` | `?from=&to=&actorId=&role=&action=&severity=&entityType=&entityId=&page=&pageSize=` | `AuditLogEntry[]` + `meta` |

UC80, SRS 3.16.7, 3.16.9. Read-only: nothing can be changed or deleted.

- Newest first. `action`, `severity` and `role` may be repeated. `from`/`to` default to the last 7 days, 92 days at most.
- **Severity** is derived from the action by the list `AUDIT_SEVERITY` in `@stayreco/shared`: `CRITICAL` for `REFRESH_TOKEN_REUSE`, `ACCOUNT_SUSPENDED`, `SUSPENSION_APPROVED`; `WARNING` for `LOGIN_FAILED`, `ACCOUNT_LOCKED`, `SEPAY_TRANSFER_UNMATCHED`, `SEPAY_TRANSFER_LATE`, `REFUND_REJECTED`, `PAYOUT_REJECTED`, `VERIFICATION_REJECTED`, `SUSPENSION_REQUESTED`, `PAYOUT_ACCOUNT_VIEWED`; `INFO` for every other action.
- `details` is the recorded data of the event; account numbers and ID card numbers in it are masked.
- New `LOGIN_FAILED` events include `email`, `code`, `reason` and `userAgent` (nullable). Reasons distinguish `EMAIL_NOT_FOUND`, `INCORRECT_PASSWORD`, `PASSWORD_NOT_SET`, `ACCOUNT_TEMPORARILY_LOCKED` (with `lockedUntil`), `ACCOUNT_SUSPENDED`, `ACCOUNT_DEACTIVATED`, `EMAIL_NOT_VERIFIED`, and `ACCOUNT_NOT_ACTIVE` (with `status`). `ACCOUNT_LOCKED` includes `FAILED_LOGIN_LIMIT_REACHED`, `failedLoginCount` and `lockedUntil`. These details are admin-only; public sign-in responses remain unchanged and never include these diagnostic reasons. Older rows are not backfilled because their original cause is unknown. Passwords, hashes and tokens are never recorded.

```jsonc
// AuditLogEntry
{ "id": "uuid", "at": "…", "action": "PAYOUT_PAID", "severity": "INFO",
  "actor": { "id": "uuid", "fullName": "…", "role": "PLATFORM_MANAGER" },   // null for the system (jobs, webhooks)
  "entity": { "type": "wallet_transaction", "id": "uuid" },                  // or null
  "details": { "bankReference": "FT2631600123" }, "ip": "…" }
```

## Transactions

| Method | Path | Query | Response |
|---|---|---|---|
| GET | `/admin/transactions` | `?from=&to=&status=&method=&search=&mismatch=&page=&pageSize=` | `AdminTransaction[]` + `meta` |
| GET | `/admin/transactions/:invoiceId` | | `AdminTransactionDetail` |
| GET | `/admin/transactions/unmatched` | `?from=&to=&page=&pageSize=` | `UnmatchedTransfer[]` + `meta` |
| GET | `/admin/transactions/export` | same query as the list | `.xlsx` file (api-guide §4) |

UC79, SRS 3.16.5–3.16.6. A transaction is the payment of a booking and its refunds: one invoice ([money-rules.md §5.1](../money-rules.md#51-model-lecturer-feedback)).

- **List**: period on the invoice's creation; `status` is the invoice's payment status (repeatable), `method` the payment method; `search` matches the booking code, the SePay transaction id or the customer's phone (the booking's contact phone or the account phone, compared on digits from 4 digits); `mismatch=true` keeps the invoices whose confirmed amount differs from the expected one. Newest first.
- **List**: period default the last 30 days, at most 366; `paidAt` is `null` while unpaid; `refunded` sums the refunds credited to the customer wallet.
- **Detail**: the booking (code, hotel, customer, status), the expected amount (`invoice.totalAmount`) and the amount the payment confirmation reported (from the `BOOKING_CONFIRMED` event: the SePay transfer, or the customer wallet), with `mismatch` when they differ; the event history of the booking (details masked like the logs); and every wallet movement of the booking in every wallet (hotel, customer, platform), oldest first. Unknown invoice: `404 NOT_FOUND`.
- Route order: `transactions/unmatched` and `transactions/export` are matched before `transactions/:invoiceId`.
- **Unmatched transfers**: the SePay transfers that confirmed nothing (no or unknown code, wrong amount, other account) or came for a booking no longer waiting, with amount, transfer content, SePay id and reason, to be refunded by hand.
- There is **no status check with SePay** (M10): the detail shows what the webhook reported.
- **Export**: the same filters, every row (at most 10,000), file `StayReco_giao-dich_<from>_<to>.xlsx`.
- **Payment settings**: `webhookUrl` is built from the address the API was called on (`X-Forwarded-Proto` honoured); `lastWebhookAt` is the latest SePay notification (a confirmed transfer, or one kept for manual handling), never a wallet payment. The self-test: `ACCOUNT_CONFIGURED` fails on the demo account `0000000000`, `WEBHOOK_KEY_SET` on a missing key, `WEBHOOK_RECEIVED` when nothing came in the last 7 days.

```jsonc
// AdminTransaction
{ "invoiceId": "uuid", "booking": { "id": "uuid", "code": "SR-261024-0081" },
  "hotel": { "id": "uuid", "name": "…" }, "method": "SEPAY", "status": "PAID",
  "expectedAmount": 12400000, "confirmedAmount": 12400000, "refunded": 0,
  "gatewayTransactionId": "…", "paidAt": "…", "createdAt": "…", "mismatch": false }
```

## Payment settings

| Method | Path | Response |
|---|---|---|
| GET | `/admin/payment-settings` | `PaymentSettings` |
| POST | `/admin/payment-settings/test` | `PaymentSettingsCheck` |

UC78, SRS 3.16.4, decision M10: **read-only**. The values are server environment settings; changing them means changing the environment and restarting the API.

```jsonc
// PaymentSettings
{ "provider": "SEPAY",
  "bank": { "code": "MBBank", "name": "MB Bank" }, "accountNumber": "****6789", "accountName": "STAYRECO",
  "webhookUrl": "https://api.…/api/v1/payments/sepay/webhook", "webhookKeySet": true,
  "lastWebhookAt": "…",                                   // null if none was ever received
  "paymentHoldMinutes": 15, "walletHoldDays": 1, "defaultCommissionRate": 8 }

// PaymentSettingsCheck: each check passes or says why not
{ "checks": [
    { "name": "ACCOUNT_CONFIGURED", "ok": true, "message": null },     // not the demo account
    { "name": "WEBHOOK_KEY_SET", "ok": true, "message": null },
    { "name": "WEBHOOK_RECEIVED", "ok": false, "message": "No webhook in the last 7 days" } ] }
```

## Stay limits of every booking

Added 2026-12-13 (review 3: the number of rooms was fixed in code). The most nights, rooms, room types and guests one booking may have. Until the admin saves any, the defaults of `BOOKING_LIMITS` decide (30 nights, 8 rooms over all room types, 5 room types, 30 guests). Saved limits are one `ai_config` row (`platform.bookingLimits`, JSON, no hotel); every server reads them again within 15 seconds.

| Method | Path | Body | Answer |
|---|---|---|---|
| GET | `/booking-limits` (public) | - | `BookingLimits`: `{ maxNights, maxRooms, maxItems, maxGuests }` in force, for the pickers of web, mobile and the assistant |
| GET | `/admin/booking-limits` | - | `AdminBookingLimits`: the limits in force, `defaults`, `ceilings`, `updatedAt` (null while the defaults are in force) |
| PUT | `/admin/booking-limits` | `{ maxNights, maxRooms, maxItems, maxGuests }`, all four | `AdminBookingLimits`; audited `BOOKING_LIMITS_UPDATED` with before and after |

- Each limit from 1 to its ceiling: nights 90, rooms 50, room types 10, guests 200 (`BOOKING_LIMIT_CEILINGS`); past it `400 VALIDATION_ERROR` on that field. `maxItems` above `maxRooms` → on `maxItems`, `maxRooms` above `maxGuests` → on `maxRooms` (a booking needs a room per room type and a guest per room).
- The request schemas only stop at the ceilings. The backend checks the limits in force in search (`GET /hotels` and its filter suggestions), the hotel and room type pages, `POST /bookings/discount-quote`, `POST /bookings` and the assistant's proposals, with the same `400 VALIDATION_ERROR` as before: `checkOut` "at most N nights", `rooms` "at most N rooms" (or `items` "at most N rooms in total"), `items` "at most N room types", `guests` "at most N guests".
- New searches, quotes and bookings only: bookings already made are kept as they are. The database allows up to 50 rooms of a room type in a booking (`booking_item_num_rooms_range`).

## System AI settings (UC81)

SRS 3.16.8. Until the admin saves anything the server environment decides (`GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_IMAGE_MODEL`, `AI_MONTHLY_BUDGET_USD`, `AI_ASSISTANT_MONTHLY_BUDGET_USD`). Saved settings are one `ai_config` row (`platform.ai`, JSON), the key another (`platform.apiKey`, AES-256-GCM with `BENEFICIARY_ENCRYPTION_KEY`); every server reads them again within 15 seconds.

| Method | Path | Body | Answer |
|---|---|---|---|
| GET | `/admin/ai-settings` | - | `AiSettings`: switches, models (`modelOptions` are the priced ones), the key (`configured`, `source` ADMIN or ENVIRONMENT, `masked`: last 4 only), limits, safety, this month's `usage` (cost, calls, tokens, average latency, assistant messages today, 👍 of answers), the `knowledge` index |
| PATCH | `/admin/ai-settings` | any subset of `updateAiSettingsSchema` | `AiSettings`; audited `AI_SETTINGS_UPDATED` with before and after |
| PUT | `/admin/ai-settings/api-key` | `{ apiKey }` | `AiSettings`; audited `AI_API_KEY_CHANGED` with the last 4 characters only |
| DELETE | `/admin/ai-settings/api-key` | - | Back to `GEMINI_API_KEY` |
| POST | `/admin/ai-settings/sandbox` | `{ prompt, useKnowledge }` | `AiSandboxResult`: the text, model, latency, cost, the knowledge given to the model, or `blockedTerm` when a banned word stopped it |

What each setting does:

| Setting | Effect |
|---|---|
| `assistantEnabled` / `marketingEnabled` | Off: `503 AI_UNAVAILABLE` for the assistant / the AI writer and pictures |
| `handoffEnabled` | Off: the assistant is not offered `escalate_to_staff`, and `POST /conversations/:id/escalate` answers `409 CONVERSATION_STATUS_CONFLICT` |
| `groundedAnswers` | On: the assistant must answer policy questions from `search_knowledge` only |
| `models.assistant`, `.marketing`, `.image` | The Gemini model of each function; a name with no known price is billed at the dearest rate |
| `limits.assistantMessagesPerDay` | Per customer, Vietnam day; over it `429 AI_LIMIT_REACHED` (MSG24) until midnight |
| `limits.assistantMonthlyUsd`, `limits.marketingMonthlyUsd` | Monthly caps per customer and per hotel; over them `403 AI_BUDGET_EXCEEDED` |
| `safety.level` | `STRICT`, `BALANCED`, `RELAXED`: Gemini's block threshold on harassment, hate, sexual and dangerous content |
| `safety.blockedTerms` | Words refused before the model (`400 AI_BLOCKED_CONTENT`), ignoring case and accents |

## Knowledge base (3.4.5)

Articles the assistant answers policy questions from; 8 are seeded by the migration (booking and payment, wallet, cancellation, refunds, StayMiles, vouchers, stays and no-shows, disputes and reviews).

| Method | Path | Body | Answer |
|---|---|---|---|
| GET | `/admin/knowledge-categories` | - | `KnowledgeCategory[]` |
| GET | `/admin/knowledge-articles` | - | `KnowledgeArticle[]` with `chunks`, `embeddedChunks`, `indexedAt` |
| POST | `/admin/knowledge-articles` | `{ categoryId, title, content, isPublished }` | Indexed at once |
| PATCH | `/admin/knowledge-articles/:id` | any subset | Chunks replaced; unpublishing removes them |
| DELETE | `/admin/knowledge-articles/:id` | - | 204; chunks go with it |
| GET | `/admin/knowledge/search?q=&hotelId=` | - | `KnowledgeHit[]`, what `search_knowledge` returns, with `method` VECTOR or KEYWORD |
| POST | `/admin/knowledge/reindex` | - | Everything stale indexed now |

The pipeline: a source (an article, an active hotel, a room type of an active hotel) is split into chunks of whole paragraphs (about 800 characters), each embedded by `gemini-embedding-001` at 768 dimensions and stored in `content_embedding` (pgvector, HNSW cosine index) with a link to its source and the source's `updated_at`. A minute job (`KnowledgeIndexJob`, 40 sources a run) indexes what changed since and removes what is no longer published or active; deleting a source cascades. Without a key chunks are stored without vectors and searched by words; the job adds vectors once a key is set.

## Common error codes

| Group | Codes |
|---|---|
| AI settings, knowledge | `KNOWLEDGE_ARTICLE_NOT_FOUND`, `AI_UNAVAILABLE`, `AI_REFUSED` |
| Users, partners | `USER_NOT_FOUND`, `ACCOUNT_STATUS_CONFLICT`, `PARTNER_NOT_FOUND`, `PARTNER_STATUS_CONFLICT` |
| Suspension requests | `SUSPENSION_REQUEST_NOT_FOUND`, `SUSPENSION_STATUS_CONFLICT` |
| Every route | `VALIDATION_ERROR` (missing reason, bad period, rate outside 8–15), `FORBIDDEN` |

Details: [api-guide.md §4.3](../api-guide.md#43-error-codes).
