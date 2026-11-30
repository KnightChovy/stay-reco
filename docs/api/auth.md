# API: Accounts and sign-in (every role)

> Client-side flow (storing tokens, refresh, cookies on web vs. body on mobile) is in [api-guide.md §2](../api-guide.md#2-authentication). This page lists the endpoints and data types.
> Body schemas are in `packages/shared/src/schemas/auth.ts`: emails are trimmed and lower-cased; unknown fields return `VALIDATION_ERROR`.

## Endpoints

| Method | Path | Access | Body (schema) | Response |
|---|---|---|---|---|
| POST | `/auth/register/customer` | public | `{ email, password, fullName }` (`registerCustomerSchema`) | `RegisterResult` = `{ account }` (201): account is `PENDING_VERIFICATION`, no tokens yet, a 6-digit OTP is emailed |
| POST | `/auth/register/partner` | public | `{ email, password, fullName, phone, companyName? }` (`registerPartnerSchema`) | `RegisterResult` (201), as above |
| POST | `/auth/verify-email` | public | `{ email, code }` (`verifyEmailSchema`) | `AuthResult` (200): activates the account and signs in |
| POST | `/auth/resend-verification` | public | `{ email }` (`emailBodySchema`) | 204 (always 204; a new code is sent only to accounts waiting for verification) |
| POST | `/auth/login` | public | `{ email, password }` (`loginSchema`) | `AuthResult` |
| POST | `/auth/google` | public | `{ idToken }` (`googleSignInSchema`) | `AuthResult`: the customer of that verified email, created on the first sign-in |
| POST | `/auth/apple` | public | `{ identityToken, fullName?, nonce? }` (`appleSignInSchema`) | `AuthResult`, as above |
| POST | `/auth/refresh` | public | web: `{}` (cookie) · mobile: `{ refreshToken }` (`refreshSchema`) | web: `{ accessToken, expiresIn }` · mobile: also `refreshToken` |
| POST | `/auth/logout` | signed in | | 204 |
| POST | `/auth/logout-all` | signed in | | 204 |
| GET | `/auth/me` | signed in | | `Account` |
| GET | `/auth/sessions` | signed in | | `SessionInfo[]` |
| DELETE | `/auth/sessions/:id` | signed in | | 204 |
| POST | `/auth/forgot-password` | public | `{ email }` (`emailBodySchema`) | 204 (always 204) |
| POST | `/auth/reset-password` | public | `{ token, newPassword }` (`resetPasswordSchema`) | 204 |
| POST | `/auth/change-password` | signed in | `{ currentPassword, newPassword }` (`changePasswordSchema`) | 204 |
| POST | `/auth/invitations/staff` | HOTEL_PARTNER | `{ email, fullName, hotelId, position }` (`inviteStaffSchema`; the hotel must belong to the partner) | `InvitationResult` = `{ id, email, status }` (201) |
| POST | `/auth/invitations/platform-manager` | ADMIN | `{ email, fullName }` (`inviteAccountSchema`) | `InvitationResult` (201) |
| POST | `/auth/invitations/accept` | public | `{ token, password }` (`acceptInvitationSchema`) | `AuthResult` (201): signs in |

## Flows

- **Sign-up**: register → an email with a 6-digit OTP (valid 10 minutes, at most 5 attempts) → code screen → `POST /auth/verify-email` → the account is `ACTIVE` and signed in. Signing in before verifying returns `403 AUTH_EMAIL_NOT_VERIFIED`: send the user to the code screen. Wrong code: `AUTH_OTP_INVALID`; expired or too many attempts: `AUTH_OTP_EXPIRED` (offer "Resend code").
- **Forgot password** uses a **link**, not an OTP: `POST /auth/forgot-password` → an email with `/reset-password?token=…` (valid 15 minutes) → new-password form → `POST /auth/reset-password`.
- **Invitations** (staff, platform managers): an email with `/accept-invitation?token=…` (valid 72 hours) → set-password form → `POST /auth/invitations/accept`. Partners can cancel an invitation that has not been accepted yet ([partner.md](./partner.md#staff)).
- **Google and Apple sign-in** (customers, added 2026-11-30): the app signs in with the provider's SDK and sends the token it gets back: Google's ID token to `POST /auth/google`, Apple's identity token to `POST /auth/apple`. The answer is the same `AuthResult` as `/auth/login` (send `X-Client-Type: web` from the web to get the refresh cookie instead of `refreshToken`). Details below.
- **Temporary lock**: 5 wrong passwords lock the account for 15 minutes (`AUTH_ACCOUNT_LOCKED`).
- **Blocked while signed in**: when a hotel deactivates a staff member or an account is suspended, the next request gets 401, the refresh fails (`AUTH_REFRESH_TOKEN_INVALID`), and signing in again returns `403 AUTH_ACCOUNT_DEACTIVATED` or `AUTH_ACCOUNT_SUSPENDED`.

### Google and Apple sign-in

The backend checks the token itself, against the provider's published keys: signed by Google (`accounts.google.com`) or Apple (`appleid.apple.com`), issued for one of our client ids (`GOOGLE_CLIENT_IDS`, `APPLE_CLIENT_IDS`), not expired, with a **verified email**. No Google or Apple API is called with the customer's data.

| Case | Result |
|---|---|
| No account with that email | A **customer** account is created: `ACTIVE`, email verified, no password, named from Google's `name` or Apple's `fullName` (else the part of the email before `@`). The first-login questionnaire follows as for any new customer |
| A customer with that email | Signed in. A customer who registered with a password keeps it; one still waiting for the email code is activated (the provider has just proved the email) |
| A hotel partner, staff, platform manager or admin email | `409 AUTH_SOCIAL_ACCOUNT_NOT_ALLOWED`: those accounts sign in with their password |
| A suspended customer | `403 AUTH_ACCOUNT_SUSPENDED` |
| A token not signed by the provider, for another app, expired, or without a verified email | `401 AUTH_SOCIAL_TOKEN_INVALID` |
| The client ids are not configured on the server | `503 AUTH_SOCIAL_DISABLED` |

- **The email is the link**: there is no table of linked identities. A customer whose Google or Apple email changes gets a new account at the next sign-in. Apple's "Hide My Email" gives a relay address (`…@privaterelay.appleid.com`) that stays the same for our app, so it is the account's email.
- **Apple gives the name only on the very first sign-in.** Send it then as `fullName`; later sign-ins carry none and the account keeps its name.
- **`nonce`** (Apple, optional): the raw value the app passed to Apple. The token must carry it, as is or as its SHA-256.
- Sign-ins, refusals and new accounts are in the audit log with `provider` (`GOOGLE` / `APPLE`).

**Mobile (Expo).** Google: `@react-native-google-signin/google-signin` (or `expo-auth-session`) with the iOS / Android client ids, then send `idToken`. Apple (iOS): `expo-apple-authentication` with the scopes `FULL_NAME` and `EMAIL`, then send `identityToken`, `fullName` (given + family name, first sign-in only) and the `nonce` used. Both need a development build (not Expo Go).

FE pages needed for the emails: the OTP screen (for example `/verify-email?email=`), `/reset-password?token=`, `/accept-invitation?token=` ([api-guide.md §2.5](../api-guide.md#25-fe-pages-for-emails)).

## My profile

*(Draft)* Every signed-in role edits its own profile (web `account/profile`, mobile `account/profile`, the partner and staff profile pages).

| Method | Path | Access | Body (schema) | Response |
|---|---|---|---|---|
| PATCH | `/me/profile` | signed in | `{ fullName?, phone?, companyName?, dateOfBirth?, gender?, nationality? }` (`updateProfileSchema`) | `Account` |
| POST | `/me/avatar` | signed in | multipart, field `file`: JPEG, PNG or WebP, at most 10 MB | `Account` (200) with the new `avatarUrl` |
| DELETE | `/me/avatar` | signed in | | 204 |

- `PATCH /me/profile`: send only the fields to change; `null` clears a field. At least one field is required.

  | Field | Roles | Rule |
  |---|---|---|
  | `fullName` | all | 1–100 characters, cannot be cleared |
  | `phone` | all | `0901234567` or `+84901234567` (9–15 digits). A partner cannot clear it: it is also the partner's contact phone, and both change together |
  | `companyName` | HOTEL_PARTNER | 1–200 characters, shown as `profile.partnerName` |
  | `dateOfBirth` | CUSTOMER | `YYYY-MM-DD`, from 1900-01-01 to today |
  | `gender` | CUSTOMER | `MALE` \| `FEMALE` \| `OTHER` |
  | `nationality` | CUSTOMER | 1–100 characters |

- A field that belongs to another role (for example `companyName` from a customer), or a partner sending `phone: null`, returns `400 VALIDATION_ERROR` with that field in `details`. Email, role and staff `position` are not changed here.
- Avatar: the type is read from the file itself (same rules as hotel images, [api-guide.md](../api-guide.md)); a wrong type or a file that is too large returns `400 UPLOAD_INVALID_FILE`, and storage being down returns `503 UPLOAD_UNAVAILABLE`. A new upload replaces the old avatar, and the old file is deleted. `DELETE /me/avatar` also answers 204 when there is no avatar.
- Each change is written to the audit log (`PROFILE_UPDATED`) with the names of the changed fields, not their values.

## Types

`AuthResult` = `{ account: Account, accessToken, expiresIn }` (mobile also gets `refreshToken`). The types `Account`, `RegisterResult`, `AuthResult`, `RefreshResult`, `SessionInfo`, `InvitationResult`, `PartnerProfile`, `StaffProfile`, `CustomerProfile` come from `@stayreco/shared`.

```jsonc
// Account
{
  "id": "uuid",
  "email": "a@b.com",
  "fullName": "Nguyễn Văn A",
  "phone": null,
  "avatarUrl": null,
  "role": "CUSTOMER",            // CUSTOMER | HOTEL_PARTNER | HOTEL_STAFF | PLATFORM_MANAGER | ADMIN (api-guide §2.6)
  "status": "ACTIVE",            // PENDING_VERIFICATION | ACTIVE | INVITED | SUSPENDED | DEACTIVATED | DELETED
  "emailVerified": true,
  "emailVerifiedAt": "2026-10-14T03:00:00.000Z",
  "lastLoginAt": "2026-10-14T03:00:00.000Z",
  "createdAt": "2026-10-14T03:00:00.000Z",
  // Role-specific, null for ADMIN / PLATFORM_MANAGER:
  //   HOTEL_PARTNER: { "partnerName": "Hotel Co", "status": "PENDING" }
  //   HOTEL_STAFF:   { "hotelId": "uuid", "position": "Lễ tân" }
  //   CUSTOMER:      { "dateOfBirth": "1995-04-30", "gender": "FEMALE", "nationality": "Việt Nam" } (each may be null)
  "profile": { "dateOfBirth": null, "gender": null, "nationality": null }
}
```

## Common error codes

`AUTH_INVALID_CREDENTIALS`, `AUTH_ACCOUNT_LOCKED`, `AUTH_ACCOUNT_SUSPENDED`, `AUTH_ACCOUNT_DEACTIVATED`, `AUTH_EMAIL_NOT_VERIFIED`, `AUTH_OTP_INVALID`, `AUTH_OTP_EXPIRED`, `AUTH_EMAIL_TAKEN`, `AUTH_WRONG_PASSWORD`, `AUTH_TOKEN_INVALID`, `AUTH_REFRESH_TOKEN_INVALID`, `AUTH_INVITATION_ACCEPTED`, `AUTH_SESSION_NOT_FOUND`, `AUTH_SOCIAL_TOKEN_INVALID`, `AUTH_SOCIAL_ACCOUNT_NOT_ALLOWED`, `AUTH_SOCIAL_DISABLED`; for the avatar `UPLOAD_INVALID_FILE`, `UPLOAD_UNAVAILABLE`. Meanings and handling: [api-guide.md §4.3](../api-guide.md#43-error-codes). Refresh the token only on `401` with `UNAUTHENTICATED`.
