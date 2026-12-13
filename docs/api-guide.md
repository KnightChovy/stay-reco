# StayReco API Guide (for the web and mobile clients)

> Describes the backend's current behavior. Items marked `TODO(meeting)` are proposals that will be decided in the team meeting; don't build against them until this document is updated.
> URL naming rules: see [CONVENTIONS.md](../backend/docs/CONVENTIONS.md#1-api-url-naming).

## 1. General

| | |
|---|---|
| Base URL (dev) | `http://localhost:3000/api/v1` |
| Base URL (staging) | `TODO(meeting)` |
| Health check | `GET /health` returns `{ "success": true, "message": "OK", "data": { "status": "ok" } }` when the database answers, otherwise 503 `SERVICE_UNAVAILABLE` |
| Format | JSON, `Content-Type: application/json` |
| CORS (dev) | Allows `http://localhost:3001` (`CORS_ORIGINS` variable), with credentials (cookies) |
| IDs | UUID strings |
| Field names | camelCase |

Web client: set `NEXT_PUBLIC_API_URL=http://localhost:3000/api/v1`.

## 2. Authentication

### 2.1 Tokens

- **Access token**: JWT, valid for **15 minutes** (`expiresIn` is in seconds). Send it with every request that requires sign-in:
  `Authorization: Bearer <accessToken>`
- **Refresh token**: random string, valid for 30 days, **rotated on every refresh**. Reusing an old refresh token revokes the whole session and the user must sign in again.
- After logout or account suspension, the access token is **rejected immediately**, without waiting for the 15 minutes to expire.

### 2.2 Web vs. mobile

| | Web (Next.js) | Mobile (Expo) |
|---|---|---|
| Required header | `X-Client-Type: web` on login, register, refresh and accept-invitation | Do not send this header |
| Receiving the refresh token | In the **httpOnly cookie** `refresh_token` (path `/api/v1/auth`). JavaScript cannot read it, which is intended. | In the **body** (`refreshToken`). Store it with `expo-secure-store`, not AsyncStorage. |
| Calling refresh | `POST /auth/refresh` with an empty body `{}`; axios needs `withCredentials: true` | `POST /auth/refresh` with body `{ "refreshToken": "..." }` |
| Storing the access token | In memory (Zustand), **not** in localStorage | In memory, or secure-store if needed |

### 2.3 Recommended client flow

**Sign-up (customer and partner):**

1. `POST /auth/register/customer` (or `/register/partner`) returns `{ account }` with `status: "PENDING_VERIFICATION"` and **no tokens**. The backend emails a 6-digit code (valid 10 minutes).
2. Show the **OTP screen** (6 inputs) for that email. "Resend code" calls `POST /auth/resend-verification`; the previous code stops working.
3. `POST /auth/verify-email { email, code }`:
   - correct: the account becomes `ACTIVE` and the response is an `AuthResult`, the same as login. Treat it as a successful login.
   - `AUTH_OTP_INVALID`: wrong code, let the user retry.
   - `AUTH_OTP_EXPIRED`: expired or 5 attempts used, ask the user to resend the code.
4. If a pending user tries to log in, login answers **403 `AUTH_EMAIL_NOT_VERIFIED`**: go to the OTP screen for that email.

**Signed-in requests:**

1. On successful login (or verify-email), keep `accessToken` and `account`; mobile also keeps `refreshToken`.
2. Call APIs with the `Authorization` header.
3. On **401 with `code: "UNAUTHENTICATED"`**: call `/auth/refresh` **once** (queue pending requests; never refresh in parallel), then retry the original request. Other 401 errors must not trigger a refresh (see section 4.3).
4. If refresh also returns 401: clear the signed-in state and redirect to `/login?next=...`.
5. An account deactivated by the hotel (staff) or suspended while signed in follows the same path: the next request is 401, the refresh fails with `AUTH_REFRESH_TOKEN_INVALID`, and signing in again returns **403 `AUTH_ACCOUNT_DEACTIVATED`** or **`AUTH_ACCOUNT_SUSPENDED`**. Show that message on the login page instead of a generic sign-in error.

### 2.4 Auth endpoints

The full endpoint table, flows (OTP, password reset, invitations, lockout) and the `Account` type are in [api/auth.md](./api/auth.md). Endpoints for each user role are listed in [api/](./api/README.md).

TypeScript types for auth responses come from `@stayreco/shared` (`Account`, `RegisterResult`, `AuthResult`, `RefreshResult`, `SessionInfo`, `InvitationResult`, `PartnerProfile`, `StaffProfile`, `CustomerProfile`). Import them instead of redefining them. The backend fails to compile if `Account` drifts from what it actually returns.

### 2.5 FE pages for emails

Email verification uses a **6-digit code**; password reset and invitations use a **link** `WEB_APP_URL/<path>?token=...`:

| FE page | API call |
|---|---|
| OTP screen after sign-up (e.g. `/verify-email?email=`) | User types the code, then `POST /auth/verify-email { email, code }` |
| `/reset-password?token=` | New-password form, then `POST /auth/reset-password` |
| `/accept-invitation?token=` | Set-password form, then `POST /auth/invitations/accept` |

The forgot-password flow is **link-based** (not OTP): `POST /auth/forgot-password { email }`, show "check your email", and the email link opens `/reset-password?token=`.

### 2.6 Roles

| Backend (`role`) | FE route prefix |
|---|---|
| `CUSTOMER` | `/account` |
| `HOTEL_PARTNER` | `/partner` |
| `HOTEL_STAFF` | `/staff` |
| `PLATFORM_MANAGER` | `/manager` |
| `ADMIN` | `/admin` |

Role checks in the FE only drive navigation. The backend always re-checks permissions.

## 3. Data rules

- **Password**: 8–128 characters, with at least one letter and one digit. The FE should apply the same rule to report errors early (MSG08).
- **Email**: the backend trims it and converts it to lowercase.
- **Unknown fields** in the body return **400**. Send only the fields listed above; for example, customer registration does **not** accept `phone`.
- **Dates and times**: the API accepts and returns ISO 8601 strings in UTC (`2026-10-14T03:00:00.000Z`). The FE displays them in `Asia/Ho_Chi_Minh` as `dd/mm/yyyy`. Dates without a time (check-in, check-out) use `YYYY-MM-DD`.
- **Money**: VND amounts as JSON numbers with at most 2 decimals (`2250000`, `185185.05`); the FE formats them as `2.250.000 ₫`. Percentages are JSON numbers (`15`, `12.5`). All prices, discounts, fees and refunds are calculated by the backend; the FE displays them and never recomputes them. Rules: [CONVENTIONS.md §4](../backend/docs/CONVENTIONS.md#4-money).

## 4. Response format (decided)

Based on the `APIResponse` type the FE drafted (`frontend/src/types/response.type.ts`), extended with `meta` for lists and `code`/`details` for errors. Every endpoint uses this format, except **204** responses (no body) and **file downloads** (the body is the file itself, e.g. `GET /hotels/:hotelId/stats/export` answers an `.xlsx` with `Content-Disposition: attachment; filename="..."`; its errors still use the error format of §4.2).

### 4.1 Success

```jsonc
// Single object
{ "success": true, "message": "OK", "data": { ... } }

// Paginated list
{
  "success": true,
  "message": "OK",
  "data": [ ... ],
  "meta": { "page": 1, "pageSize": 10, "total": 57, "totalPages": 6 }
}
```

The **Response** column of the endpoint tables (section 2.4) describes the content of `data`.

Suggested FE types:

```ts
export interface APIResponse<T> {
  success: true;
  message: string;
  data: T;
  meta?: { page: number; pageSize: number; total: number; totalPages: number };
}

export interface APIError {
  success: false;
  message: string;
  code: ErrorCode | string;
  details?: { field: string; message: string }[];
}
```

There is no `status` field in the body; the HTTP status is already available as `error.response.status`.

### 4.2 Errors

```jsonc
// Business error
{ "success": false, "message": "Invalid email or password", "code": "AUTH_INVALID_CREDENTIALS" }

// Validation error (400): details lists each field; nested fields are written as "a.b"
{
  "success": false,
  "message": "Validation failed",
  "code": "VALIDATION_ERROR",
  "details": [
    { "field": "email", "message": "Invalid email address" },
    { "field": "password", "message": "Too small: expected string to have >=8 characters" }
  ]
}
```

- **The FE decides behavior by `code`**, never by `message`. `message` is English text for developers and logs, and its wording may change at any time.
- A published `code` is never renamed. When a new code is needed, the backend adds it and updates the table below.
- Errors without a specific code get a generic code derived from the HTTP status.

### 4.3 Error codes

| `code` | HTTP | When | FE suggestion (SRS) |
|---|---|---|---|
| `VALIDATION_ERROR` | 400 | Invalid body or query, or unknown fields | Show `details` under each input (MSG02–MSG04, MSG08) |
| `BAD_REQUEST` | 400 | Other 400 errors | Generic message |
| `UNAUTHENTICATED` | 401 | Missing, invalid or expired access token, or revoked session | **Refresh** (section 2.3) |
| `FORBIDDEN` | 403 | Signed in but not allowed | MSG25 |
| `NOT_FOUND` | 404 | Resource or route not found | 404 page |
| `CONFLICT` | 409 | Other data conflicts | Generic message |
| `TOO_MANY_REQUESTS` | 429 | Rate limited (login 5/min, emails 3 per 15 min) | "Please try again later" |
| `INTERNAL_ERROR` | 500 | Server error | Generic message, no details |
| `SERVICE_UNAVAILABLE` | 503 | The database is down or not answering | "The service is temporarily unavailable, please try again" |
| `AUTH_INVALID_CREDENTIALS` | 401 | Wrong email or password (including unknown email) | MSG05. **Do not** refresh. |
| `AUTH_ACCOUNT_LOCKED` | 403 | 5 wrong passwords; locked for 15 minutes | "Too many failed attempts…" |
| `AUTH_ACCOUNT_SUSPENDED` | 403 | Account suspended | MSG06 |
| `AUTH_ACCOUNT_DEACTIVATED` | 403 | Login of a staff account turned off by the hotel partner (correct password) | "Your account was deactivated by the hotel" |
| `AUTH_ACCOUNT_INACTIVE` | 403 | Password reset for an inactive account | MSG06 |
| `AUTH_EMAIL_NOT_VERIFIED` | 403 | Login with the correct password before the email code was entered | Go to the OTP screen for that email |
| `AUTH_OTP_INVALID` | 400 | Wrong email code (also returned for unknown emails) | "Incorrect code", let the user retry |
| `AUTH_OTP_EXPIRED` | 400 | Email code expired, already used, or 5 attempts used | "The code has expired", offer "Resend code" |
| `AUTH_EMAIL_TAKEN` | 409 | Email already registered | MSG07 under the email input |
| `AUTH_WRONG_PASSWORD` | 401 | Wrong current password when changing password | Error under the current-password input. **Do not** refresh. |
| `AUTH_TOKEN_INVALID` | 400 | Password-reset or invitation link is invalid, expired or already used | "This link is invalid or has expired" |
| `AUTH_REFRESH_TOKEN_INVALID` | 401 | Refresh token missing, invalid, expired or reused | Clear the signed-in state and go to `/login` |
| `AUTH_INVITATION_ACCEPTED` | 409 | Invitation already accepted | Go to sign-in |
| `AUTH_SESSION_NOT_FOUND` | 404 | Revoking a session that doesn't exist | Reload the session list |
| `AUTH_SOCIAL_TOKEN_INVALID` | 401 | Google or Apple token not signed by the provider, for another app, expired, or without a verified email | Sign in with the provider again |
| `AUTH_SOCIAL_ACCOUNT_NOT_ALLOWED` | 409 | Google or Apple sign-in with the email of a hotel, staff, manager or admin account | Ask for the password sign-in |
| `AUTH_SOCIAL_DISABLED` | 503 | Google or Apple sign-in is not configured on the server | Hide the button; use email and password |
| `HOTEL_NOT_FOUND` | 404 | Hotel doesn't exist or doesn't belong to the caller (not distinguished) | "Hotel not found" |
| `PARTNER_SUSPENDED` | 403 / 409 | 403: the suspended partner tries to create or change anything (hotels stay readable). 409: a platform manager approves the first verification of a suspended partner's hotel | Show the suspension notice; hide edit actions |
| `ROOM_TYPE_NOT_FOUND` | 404 | Room type doesn't exist or belongs to another hotel | Reload the room type list |
| `ROOM_NOT_FOUND` | 404 | Room doesn't exist or belongs to another hotel | Reload the room list |
| `STAFF_NOT_FOUND` | 404 | Staff member doesn't exist or works at another hotel | Reload the staff list |
| `STAFF_STATUS_CONFLICT` | 409 | Deactivating a staff member who is not ACTIVE (pending invitation, suspended), activating one who is not DEACTIVATED, or cancelling an invitation that was already accepted | Reload the staff list |
| `ROOM_NUMBER_TAKEN` | 409 | Room number already used in this hotel | Error under the room number input |
| `ROOM_LIMIT_REACHED` | 409 | No room configuration yet, or more rooms than its declared total (also when lowering the total below existing rooms) | "Room limit reached", link to room configuration |
| `ROOM_TYPE_IN_USE` | 409 | Deleting a room type that still has rooms or bookings | "Remove its rooms first" |
| `ROOM_NOT_LOCKABLE` | 409 | Locking a room that has a guest (`OCCUPIED`), or unlocking a room that is not locked | "The room is occupied" / reload the room |
| `ROOM_LOCK_SHORTAGE` | 409 | Locking the room leaves booked guests of its type without a room on some night; `details` lists `<date>: <code>` | Show the bookings and ask to confirm; send `force: true` to lock anyway |
| `VERIFICATION_PENDING` | 409 | A verification request is already waiting for review | Show the pending request |
| `VERIFICATION_DOCUMENTS_MISSING` | 400 | A required document is missing (business license, fire safety, security certificate) | Highlight the missing documents |
| `VERIFICATION_ALREADY_DECIDED` | 409 | Reviewing a request that already has a decision | Reload the request |
| `VERIFICATION_NOT_FOUND` | 404 | Verification request or document doesn't exist or the caller cannot see it | Reload the list |
| `HOTEL_STATUS_CONFLICT` | 409 | The hotel's status does not allow the action (verifying a suspended hotel, re-verifying a hotel that is not active, putting on sale a hotel not verified or already on sale) | Reload the hotel |
| `HOTEL_NOT_READY_TO_PUBLISH` | 409 | Going on sale needs at least 3 hotel photos and a room type with a price and a room; `details` lists what is missing | Show `details`, link to photos / room types |
| `UPLOAD_INVALID_FILE` | 400 | File missing, of a type not allowed (images: JPG/PNG/WebP; documents: PDF/JPG/PNG) or larger than 10 MB, or a damaged file the storage refused | Error under the upload field |
| `UPLOAD_UNAVAILABLE` | 503 | File storage not configured or unreachable | "Upload is temporarily unavailable" |
| `IMAGE_NOT_FOUND` | 404 | Image doesn't exist or belongs to a hotel the caller doesn't manage | Reload the image list |
| `IMAGE_LIMIT_REACHED` | 409 | The hotel already has 30 images | "Delete an image before adding more" |
| `UNPAID_BOOKINGS_LIMIT` | 409 | The customer already holds 2 bookings waiting for payment (A1); `details` lists them as `{ field: "bookings", message: "<code>" }` | "Bạn đang có 2 đơn chưa thanh toán": link to them, pay or cancel one first |
| `TOO_MANY_EXPIRED_HOLDS` | 409 | The customer let 5 holds expire unpaid within 24 hours (A2) and cannot book until 24 hours after the last of them; `details: [{ field: "retryAt", message: "<ISO time>" }]` | "Bạn đã để nhiều đơn hết hạn không thanh toán. Bạn có thể đặt phòng lại sau <retryAt>" |
| `ROOM_SOLD_OUT` | 409 | Not enough rooms of a room type left for every night of the stay; `details[0].field` names the booking item (`items.1.rooms`) | MSG12, go back to the hotel page |
| `BOOKING_PRICE_CHANGED` | 409 | The total differs from `expectedTotal`; `details` holds the new total | MSG13, ask the customer to confirm the new total |
| `BOOKING_NOT_FOUND` | 404 | Booking doesn't exist or the caller cannot see it | Reload the list |
| `BOOKING_STATUS_CONFLICT` | 409 | The booking's status does not allow the action (cancel twice, voucher of a cancelled booking…) | Reload the booking |
| `ADD_ON_NOT_FOUND` | 404 | Add-on doesn't exist, belongs to another hotel, is off sale or cannot be booked in advance | Reload the hotel's add-ons |
| `CANCELLATION_NOT_ALLOWED` | 409 | Cancelling after check-in (BR-09) | "This booking can no longer be cancelled" |
| `CANCELLATION_QUOTE_CHANGED` | 409 | The refund sent as `expectedRefund` is no longer what cancelling now gives back (the free period ended); nothing changed | "The cancellation fee has changed; please check the new amount" |
| `REFUND_STATUS_CONFLICT` | 409 | Deciding a refund that is not pending | Reload the booking |
| `INVALID_API_KEY` | 401 | SePay webhook called with a missing or wrong API key | Not for clients: check `SEPAY_WEBHOOK_API_KEY` and the key in the SePay dashboard |
| `PRICING_RULE_NOT_FOUND` | 404 | Pricing rule doesn't exist or belongs to another hotel | Reload the rules |
| `AVAILABILITY_BELOW_BOOKED` | 409 | More rooms asked on sale than are left after bookings and holds on some day | Show the days in `details` with the rooms left |
| `VOUCHER_INVALID` | 400 | The voucher QR token was edited or is not a StayReco voucher | MSG20, ask for the booking code |
| `CHECK_IN_NOT_OPEN` | 409 | Check-in before the check-in date, or on / after the check-out date | "Check-in is open from <check-in date>" |
| `REFUND_DECISION_PENDING` | 409 | Check-in or no-show while a refund request waits for the hotel | "Decide the refund request first" |
| `ROOM_NOT_ASSIGNABLE` | 409 | A chosen room is of a room type neither booked nor an upgrade of one, not `AVAILABLE`, or taken on a remaining night, or a booked room type does not get its number of rooms | Reload the room options |
| `NO_SHOW_NOT_ALLOWED` | 409 | Marking a no-show before the day after the check-in date | "Possible from <day after check-in>" |
| `ROOM_STATUS_CONFLICT` | 409 | Marking a room cleaned when it is not `CLEANING` | Reload the room |
| `CHANGE_REQUEST_PENDING` | 409 | The booking already has a change request waiting | Show the waiting request |
| `CHANGE_REQUEST_STATUS_CONFLICT` | 409 | Accepting or rejecting when no change request is waiting | Reload the booking |
| `NOTIFICATION_NOT_FOUND` | 404 | Notification doesn't exist or belongs to someone else | Reload the list |
| `AI_UNAVAILABLE` | 503 | The AI writer is off, or answered unusably | Hide the generate button, or retry once |
| `AI_BUDGET_EXCEEDED` | 403 | The hotel, or the customer's assistant chat, used its AI budget this month | Show the spend and when it resets |
| `AI_REFUSED` | 403 | The model declined to write this | Ask the user to rephrase the brief |
| `CONVERSATION_NOT_FOUND` | 404 | The assistant conversation doesn't exist or belongs to someone else | Reload the conversation list |
| `CONVERSATION_STATUS_CONFLICT` | 409 | The conversation is not in the state the action needs: already with the hotel staff, closed, taken by someone else, or not taken by the caller | Reload the conversation; a closed one: start a new conversation |
| `BOOKING_PROPOSAL_NOT_FOUND` | 404 | No booking proposal with this id in the conversation | Reload the conversation |
| `BOOKING_PROPOSAL_INVALID` | 409 | The proposal was already confirmed, or expired | Ask the assistant to price it again |
| `CONTENT_NOT_FOUND` | 404 | The content doesn't exist or belongs to another hotel | Reload the list |
| `CONTENT_STATUS_CONFLICT` | 409 | That action does not fit the content's status | Reload the piece |
| `CONTENT_NOT_APPROVED` | 409 | Scheduling content the owner has not approved | Send it for approval first |
| `SOCIAL_ACCOUNT_NOT_FOUND` | 404 | The page doesn't exist or belongs to another hotel | Reload the connected pages |
| `SCHEDULE_NOT_FOUND` | 404 | The scheduled post doesn't exist or belongs to another hotel | Reload the calendar |
| `SCHEDULE_STATUS_CONFLICT` | 409 | Cancelling a post that went out, or reading figures for one that did not | Reload the calendar |
| `SOCIAL_PUBLISH_FAILED` | 502 | The platform refused or could not be reached | Show `message`: it carries the platform's own words |
| `SOCIAL_PLATFORM_UNSUPPORTED` | 501 | TikTok, or Instagram without a photo | Show `message`; for Instagram, ask for a photo |
| `SOCIAL_OAUTH_DISABLED` | 503 | No Meta app is configured, so the owner cannot be sent to Facebook | Hide the connect button; a token can still be pasted |
| `SOCIAL_OAUTH_INVALID` | 400 | The `state` or `connectionToken` is not ours, is for another hotel, or has expired | Start the connect flow again |
| `SOCIAL_OAUTH_FAILED` | 502 | Facebook refused the exchange, or granted no page | Show `message`: it carries Facebook's own words |
| `REVIEW_NOT_FOUND` | 404 | Review doesn't exist or belongs to another customer | Reload the booking |
| `REVIEW_NOT_ALLOWED` | 409 | The stay is not completed, so it cannot be reviewed yet | Hide the review button |
| `REVIEW_ALREADY_EXISTS` | 409 | The booking already has a review; one review per stay | Open the existing review |
| `REVIEW_WINDOW_CLOSED` | 409 | The review window closed (`REVIEW_WINDOW_DAYS` after check-out) | "Reviews close <n> days after check-out" |
| `RATING_CRITERION_NOT_FOUND` | 404 | A sub-rating names a criterion that does not exist | Reload the criteria |
| `WALLET_INSUFFICIENT` | 409 | The balance does not cover the whole booking | Show the balance and the shortfall; offer a transfer |
| `PAYOUT_NOT_FOUND` | 404 | The withdrawal doesn't exist, or belongs to another hotel | Reload the list |
| `PAYOUT_PENDING` | 409 | The hotel already has a withdrawal waiting for a platform manager | Show the pending withdrawal; offer to cancel it |
| `PAYOUT_EXCEEDS_BALANCE` | 409 | More than the available balance; `details[0].message` holds the available balance | MSG30, show the available balance |
| `BENEFICIARY_MISSING` | 409 | The hotel has no approved verification with a beneficiary account | Link to the verification request |
| `PAYOUT_STATUS_CONFLICT` | 409 | The withdrawal is no longer pending (paid, rejected or cancelled in the meantime) | Reload the withdrawal |
| `VIOLATION_NOT_FOUND` | 404 | The compliance case doesn't exist | Reload the list |
| `VIOLATION_STATUS_CONFLICT` | 409 | The case is closed, or the status change does not follow OPEN → INVESTIGATING → RESOLVED / DISMISSED | Reload the case |
| `SUSPENSION_REQUEST_PENDING` | 409 | The partner already has a suspension request waiting for the admin | Show the waiting request |
| `PARTNER_NOT_FOUND` | 404 | The hotel partner doesn't exist | Reload the list |
| `PARTNER_STATUS_CONFLICT` | 409 | Reinstating a partner that is not suspended | Reload the account |
| `SUSPENSION_REQUEST_NOT_FOUND` | 404 | The suspension request doesn't exist | Reload the list |
| `SUSPENSION_STATUS_CONFLICT` | 409 | The suspension request was already decided | Reload the request |
| `USER_NOT_FOUND` | 404 | The account doesn't exist | Reload the list |
| `ACCOUNT_STATUS_CONFLICT` | 409 | The account's status does not allow it (locking a locked account, unlocking an active one) | Reload the account |
| `LOYALTY_PROGRAM_NOT_FOUND` | 404 | No loyalty programme is running | Hide the points section |
| `LOYALTY_POINTS_INSUFFICIENT` | 409 | More points than the customer holds | Show the balance and re-quote |
| `LOYALTY_POINTS_NOT_ACCEPTED` | 409 | The hotel of the stay does not take loyalty points | Hide the points field for this hotel and re-quote without `pointsToUse` |
| `VOUCHER_NOT_FOUND` | 404 | The discount code doesn't exist or belongs to another customer | "Mã không hợp lệ" |
| `REVIEW_IMAGE_NOT_FOUND` | 404 | The photo doesn't exist or belongs to another review | Reload the review |
| `REPORT_ALREADY_RAISED` | 409 | You already flagged this review or photo | "Bạn đã báo cáo nội dung này" |
| `REPORT_NOT_FOUND` | 404 | The report doesn't exist | Reload the queue |
| `REPORT_STATUS_CONFLICT` | 409 | The report is already resolved or dismissed | Reload the report |
| `VOUCHER_ALREADY_USED` | 409 | The voucher was already used on another booking | "Mã đã được sử dụng" |
| `VOUCHER_EXPIRED` | 409 | The voucher, or the campaign behind it, is past its end date | "Mã đã hết hạn" |
| `VOUCHER_NOT_APPLICABLE` | 409 | Below the campaign's minimum amount, or another hotel | Show the minimum, or which hotel it is for |
| `PROMOTION_NOT_FOUND` | 404 | The promotion doesn't exist or belongs to another hotel | Reload the list |
| `PROMOTION_NOT_ACTIVE` | 409 | Switched off, outside its dates, or out of uses | Reload the promotion |

Important: **refresh only when `status === 401` and `code === 'UNAUTHENTICATED'`.** Refreshing on the other 401 errors (`AUTH_INVALID_CREDENTIALS`, `AUTH_WRONG_PASSWORD`, `AUTH_REFRESH_TOKEN_INVALID`) causes infinite loops or unexpected sign-outs.

## 5. Lists: pagination, filtering, sorting

Decided to match what the FE already uses (`TablePagination`, `Pagination`, `AppFilter`, the sort select on the search page):

| Parameter | Example | Rule |
|---|---|---|
| `page` | `?page=2` | 1-based. Default 1. |
| `pageSize` | `?pageSize=20` | Default 10 (SRS 5.2), max 100. |
| `sort` | `?sort=price-asc` | One named option per request: `<field>-asc` / `<field>-desc`, or a special option such as `relevant` or `rating`. Each list endpoint documents the options it accepts (Swagger); unknown values return `VALIDATION_ERROR`. |
| `search` | `?search=riverside` | Free-text search box (`SearchFilter`). |
| filters | `?status=pending` | Named after the filter `key` in `AppFilter` (`status`, `type`, ...), camelCase. |
| multi-select filter | `?status=pending&status=paid` | Repeat the key. With axios, set `paramsSerializer: { indexes: null }`; the default `status[]=` form is not accepted. |
| date-range filter | `?from=2026-10-01&to=2026-10-31` | `YYYY-MM-DD`, both inclusive. If an endpoint has several date ranges, prefix them: `checkInFrom`, `checkInTo`. |

The response `meta` (`page`, `pageSize`, `total`, `totalPages`) maps directly to the props of `TablePagination` / `Pagination`.

## 6. Generated API docs (Swagger)

- Swagger UI: `http://localhost:3000/api/docs`. OpenAPI spec as JSON: `http://localhost:3000/api/docs-json` (import into Postman or generate FE types from it).
- **162 operations across 19 tagged groups**, every group carrying a one-line description and a link to its page in [api/](./api/README.md). 18 routes are public and show no lock; the other 144 need a bearer token.
- Enabled only when `NODE_ENV !== 'production'`.
- To try authenticated endpoints: call `/auth/login`, copy `accessToken`, click **Authorize** and paste it. Swagger keeps the token across page reloads.
- Swagger is the primary source for endpoints and DTOs. This file keeps only the overall flows and shared rules.
- Every operation shows who may call it (**Access**), the success body (the envelope with the `data` schema, plus `meta` for lists) and every error code it can return, grouped by HTTP status with an example per code. Public routes have no lock.
- Response schemas (`Hotel`, `Account`…) are generated from the zod schemas in `packages/shared/src/responses`, the same ones the TypeScript types come from.
