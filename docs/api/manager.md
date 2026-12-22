# API: Platform manager (`PLATFORM_MANAGER`)

> FE screens: `manager/*`. Manager accounts are invited by an admin ([auth.md](./auth.md)). Business decisions on verification: [phases/phase-1-hotel-onboarding.md](../phases/phase-1-hotel-onboarding.md); on withdrawals, platform figures and compliance: [phases/phase-6-reporting-admin.md](../phases/phase-6-reporting-admin.md) (decisions M1–M10). Flagged reviews and photos: [reviews.md](./reviews.md#the-managers-queue).

Every route on this page is for `PLATFORM_MANAGER` only; every other role gets `403 FORBIDDEN`, except where a row says otherwise.

## Main flow: verifying a hotel

1. `GET /verification-requests?status=PENDING` (the queue, oldest first).
2. `GET /verification-requests/:id` (full detail); view each document with `GET /verification-documents/:docId/file` → open `url`. Check `GET /verification-requests/:id/possible-duplicates` for hotels of other partners at the same place or with the same tax code or representative.
3. `POST .../approve`, or `.../reject` / `.../request-changes` with `{ reason }`. On `409 VERIFICATION_ALREADY_DECIDED`, reload the request.
4. An active hotel that needs to be verified again (for example an expired license): `POST /hotels/:id/reverification { reason }`.

## Verification requests

| Method | Path | Body / Query | Response |
|---|---|---|---|
| GET | `/verification-requests` | `?status=&search=&sort=&page=&pageSize=` (`verificationListQuerySchema`) | `VerificationRequestSummary[]` + `meta` |
| GET | `/verification-requests/:id` | | `VerificationRequest` (full, account and ID card numbers unmasked) |
| GET | `/verification-requests/:id/possible-duplicates` | | `PossibleDuplicate[]` (added 2026-12-16) |
| GET | `/verification-documents/:id/file` | | `VerificationFileLink` `{ url, expiresAt }` (signed link, 5 minutes; how to open it: [partner.md](./partner.md#verification-requests-partner-side)) |
| POST | `/verification-requests/:id/approve` | | `VerificationRequest` |
| POST | `/verification-requests/:id/reject` | `{ reason }` (`verificationDecisionSchema`) | `VerificationRequest` |
| POST | `/verification-requests/:id/request-changes` | `{ reason }` | `VerificationRequest` |
| POST | `/hotels/:hotelId/reverification` | `{ reason }` | `VerificationRequest` (201): type `RENEWAL`, status `NEEDS_REVISION` |

- **Queue**: oldest first by default (`sort` is one of `VERIFICATION_SORTS`: `submitted-asc`, `submitted-desc`); `search` matches the hotel name; filter by `status`. The FE computes the SLA from `submittedAt`. The queue has no beneficiary data.
- **Decisions** only apply to `PENDING` requests; when two managers decide at the same time, the second gets `VERIFICATION_ALREADY_DECIDED`. Reject and request-changes require a reason.
- **First request (`INITIAL`)**: approve → the hotel is `ACTIVE` but not on sale until its owner puts it on sale (2026-12-13, [partner.md](./partner.md#going-on-sale)), and the partner becomes `APPROVED` if it is their first hotel; reject / request-changes → the hotel goes back to `DRAFT`. It **cannot be approved** while the partner is suspended (`409 PARTNER_SUSPENDED`); reject and request-changes still work.
- **Possible duplicates** (2026-12-16): hotels of **other** partners, any status, that share the address and city of the hotel (case, accents and punctuation ignored), or this request's `legal.taxCode` or `legal.representativeIdNumber` in one of their submitted requests (drafts are not counted). `matchedOn` lists `ADDRESS`, `TAX_CODE`, `REPRESENTATIVE_ID`; the most matches first, then by name, at most 20; `[]` when nothing matches. A warning only: nothing is blocked, the manager decides (for example asks the partner for proof of ownership). Hotels of the same partner are left out (a company with several properties shares its tax code; its own duplicates are refused when created, `HOTEL_DUPLICATE`). Managers only: the owner gets `403`.
- **`UPDATE` / `RENEWAL` requests** never change the hotel status, whatever the result.
- **Re-verification**: only for `ACTIVE` hotels (otherwise `HOTEL_STATUS_CONFLICT`); a pending request or an earlier re-verification request returns `VERIFICATION_PENDING`. The hotel stays active while the partner prepares the `RENEWAL` request.
- Every decision and every re-verification request **emails** the partner with the reason (to the request's `legal.notificationEmail`; re-verification uses the latest request's email, or the partner's contact email if there is none), and is written to the audit log.
- Access: the queue, approve / reject / request-changes and re-verification are for `PLATFORM_MANAGER` only; every other role (hotel owner included) gets `403 FORBIDDEN`. The request detail and the file link are also open to the hotel owner; staff of that hotel get 403, outsiders get `VERIFICATION_NOT_FOUND`.

```jsonc
// VerificationRequestSummary (queue)
{ "id": "uuid", "hotelId": "uuid", "hotelName": "Mỹ Khê Boutique Hotel", "requestType": "INITIAL",
  "status": "PENDING", "submittedAt": "…", "reviewedAt": null }
```

```jsonc
// PossibleDuplicate
{ "hotelId": "uuid", "hotelName": "Bờ Sông", "address": "1, bach dang", "city": "Đà Nẵng",
  "status": "PENDING_VERIFICATION", "partnerName": "Công ty Bờ Sông", "matchedOn": ["ADDRESS", "TAX_CODE"] }
```

`VerificationRequest` (detail) and `VerificationFileLink`: see [partner.md](./partner.md#types).

## Disputes

Customers' complaints about a booking (money-rules §7.4), decided here. The customer and partner sides are in [customer.md](./customer.md) and [partner.md](./partner.md#disputes-money-rules-74).

| Method | Path | Body / Query | Response |
|---|---|---|---|
| GET | `/disputes` | `?status=&search=&page=&pageSize=` (`disputeListQuerySchema`; `OPEN` by default, oldest first; `search` matches the booking code, the guest name or a phone number) | `BookingDispute[]` + `meta` |
| GET | `/bookings/:id/dispute` | | `BookingDispute` |
| POST | `/disputes/:id/request-evidence` | `{ from: "CUSTOMER" \| "HOTEL", note }` (`requestDisputeEvidenceSchema`) | `BookingDispute`; that side is notified and has 48 hours; replaces an earlier request |
| GET | `/bookings/:id/dispute/evidence/:evidenceId` | | `EvidenceLink` (5 minutes), any file of the dispute |
| POST | `/disputes/:id/resolve` | `{ decision: "CUSTOMER", refundAmount, outcome?, note }` or `{ decision: "HOTEL", note }` (`resolveDisputeSchema`) | `BookingDispute` |

`BookingDispute`: `id`, `bookingId`, `bookingCode`, `hotelId`, `hotelName`, `customerName`, `bookingStatus`, `checkInDate`, `checkOutDate`, `paid`, `refundable` (paid minus refunded so far: the most a decision can give back), `reason`, `description`, `hotelResponse`, `hotelRespondedAt`, `status` (`OPEN`, `RESOLVED_FOR_CUSTOMER`, `RESOLVED_FOR_HOTEL`), `refundAmount` (`null` when nothing was refunded), `outcome` (`STAYED`, `TURNED_AWAY` or `null`), `resolutionNote`, `createdAt`, `resolvedAt`, and `facts` (managers only, `null` for the customer and the hotel).

**`facts`** (`DisputeFacts`): what the platform's own records say, so the decision rests on data and not only on two accounts. `lines[]` are `{ text, favours }` (Vietnamese text; `favours` `CUSTOMER`, `HOTEL` or `null`), and `suggestion` is the side more lines point to (`null` when even). The lines: for each room type the guest booked, rooms sold that first night against the rooms of that type the hotel can use, and how many StayReco still holds for this booking (a type sold out that turned a paid guest away points to overbooking; rooms free in other types are shown apart, since the hotel may have offered one); the front desk's lookups of the booking (`BOOKING_LOOKED_UP`, recorded on every `GET /hotels/:hotelId/bookings/lookup` since 2026-11-28: a guest looked up at the desk was there); check-in and who marked the no-show (staff, owner or the job); the cancellation against the fixed policy and the BR-20 reason of a refusal (a `DUPLICATE` on a booking never refunded points to the customer); a hotel silent for **48 hours** counts for the customer (whoever holds the records proves); the files each side sent (a hotel answer without a file points to the customer, except on a no-show); a side asked for more evidence and silent 48 hours counts for the other; and both sides' past disputes. Desk lookups count only before the no-show was marked (or before the complaint), and lookups within 15 minutes are one visit.

**`decideBy`**: 5 working days after the report; **`overdueDays`**: days past it while open (0 otherwise). `GET /platform/stats/overview` counts open and overdue disputes in `queue.disputes`. Deciding for the customer on a completed stay also takes back the same share of the StayMiles it earned (`LOYALTY_POINTS_REVOKED`).

**`evidence`** (`DisputeEvidence[]`): `{ id, side, contentType, sizeBytes, sha256, uploadedAt, attachedAt, supplement }` (`supplement`: sent on request, shown apart from what came with the report or the answer); the manager sees both sides, each side only its own. **`evidenceRequest`**: `{ from, note, requestedAt, dueAt }` while a request waits. **`customerAddendum`** / **`hotelAddendum`**: what each side added when asked, each entry stamped with its time. It is a hint: the manager decides.

**For the customer**: `refundAmount` (whole dong, 1 to `refundable`, else `400`) moves from the hotel wallet to the customer wallet's available balance as `REFUND` rows (keys `dispute:<id>:hotel:pending`, `dispute:<id>:hotel:available`, `dispute:<id>:customer`): first what the booking still holds in the hotel's pending balance, then the available balance, which may go below zero (the hotel then cannot withdraw until later stays cover it). The invoice becomes `REFUNDED` or `PARTIALLY_REFUNDED`; a booking still `CONFIRMED` (no room on arrival) is cancelled and its nights released, and what a partial refund left the hotel pays commission like any cancellation fee (money-rules §5.4). A commission already taken stays taken. A compliance case `BOOKING_DISPUTE` is opened on the partner (severity `HIGH` for `NO_ROOM`, `MEDIUM` for a wrong no-show or refused refund, `LOW` otherwise). **A booking marked `NO_SHOW`** decided for the customer on `WRONG_NO_SHOW` needs `outcome` (else `400` on `outcome`): `STAYED` (the guest was there; `refundAmount` may be left out) makes the booking `COMPLETED`, earns its points on what is still paid and records `BOOKING_STAY_RESTORED` (timeline `STAY_RESTORED`); `TURNED_AWAY` (with `refundAmount`) refunds, makes it `CANCELLED`, gives back the points and voucher it used and records `BOOKING_TURNED_AWAY` (timeline `TURNED_AWAY`). On `NO_ROOM` a no-show booking is `TURNED_AWAY` without asking. `outcome` on any other booking, or with `decision: "HOTEL"`: `400`. **For the hotel**: nothing moves. Either way the booking can be settled again, and both sides are notified with the note. Deciding twice: `409 DISPUTE_STATUS_CONFLICT`.

## Withdrawals

The withdrawal queue (UC74, SRS 3.15.5, BR-22, decisions M1–M3). Status: `BE Done`. The partner side and the `Payout` type are in [partner.md](./partner.md#withdrawals).

| Method | Path | Body / Query | Response |
|---|---|---|---|
| GET | `/payouts` | `?status=&hotelId=&search=&page=&pageSize=` (`managerPayoutListQuerySchema`) | `ManagerPayout[]` + `meta` |
| GET | `/payouts/:id` | | `ManagerPayout` with the full account number |
| POST | `/payouts/receipts` | multipart `file`: JPG, PNG or PDF, up to 10 MB | `{ fileId }` (201) |
| POST | `/payouts/:id/paid` | `{ bankReference, receipt? }` (`payoutPaidSchema`, reference 1–50 characters) | `ManagerPayout` |
| GET | `/payouts/:id/receipt` | | `{ url, expiresAt }` (`EvidenceLink`, 5 minutes) |
| POST | `/payouts/:id/reject` | `{ reason }` (`payoutRejectSchema`, 1–500 characters) | `ManagerPayout` |

- **Queue**: `PENDING` by default, **oldest first**, so the 2-working-day limit is met; `status` may be repeated; `search` matches the hotel or partner name; other statuses are listed newest first. Accounts are masked in the list.
- **Detail**: the full account number to transfer to; each opening is written to the audit log (`PAYOUT_ACCOUNT_VIEWED`, M3).
- **Paid**: transfer the money from the bank's app first, then send the reference of that transfer. The reserved amount leaves the hotel wallet.
- **Receipt (optional)**: upload a photo or PDF of the transfer with `POST /payouts/receipts`, then pass its `fileId` as `receipt` with the reference. Stored privately; only a file the same manager uploaded is accepted (`400 VALIDATION_ERROR` on `receipt` otherwise). The withdrawal then shows `hasReceipt: true`, the manager and the owner open it through `…/receipt`, and the email to the partner says it is there. No database change: the file id is kept in the `PAYOUT_PAID` audit event with the reference.
- **Reject**: a reason, sent to the partner; the amount goes back to the hotel's available balance.
- Only `PENDING` withdrawals can be decided: otherwise, or when another manager or the partner (cancel) acted first, `409 PAYOUT_STATUS_CONFLICT`; reload the withdrawal. Unknown id: `404 PAYOUT_NOT_FOUND`.
- The partner is notified in the app and by email; the decision is written to the audit log with the manager.

```jsonc
// ManagerPayout = Payout (partner.md) + the partner
{ …Payout, "partner": { "id": "uuid", "name": "Công ty An Nhiên", "status": "APPROVED" },
  "beneficiary": { "bankName": "Vietcombank", "accountNumber": "0071000123456", "accountHolder": "CONG TY AN NHIEN" },  // full in the detail only
  "decidedBy": { "id": "uuid", "fullName": "…" } }    // null while PENDING or when the partner cancelled
```

## Platform figures

Manager dashboard (UC69, 3.14.1), platform revenue (UC75, 3.15.1), revenue of one hotel (3.15.2), commissions (3.15.3), cash flow (3.15.4) and their export (UC76). Decisions M4–M7. Status: `BE Done`.

| Method | Path | Query | Response |
|---|---|---|---|
| GET | `/platform/stats/overview` | `?from=&to=` | `PlatformOverview` |
| GET | `/platform/stats/revenue` | `?from=&to=&granularity=` | `PlatformRevenue` |
| GET | `/platform/stats/revenue/hotels` | `?from=&to=&region=&search=&sort=&page=&pageSize=` | `HotelRevenueRow[]` + `meta` |
| GET | `/platform/hotels/:hotelId/revenue` | `?from=&to=` | `HotelRevenueDetail` |
| GET | `/platform/hotels/:hotelId/wallet/transactions` | as the partner's (`walletTransactionListQuerySchema`) | `WalletTransaction[]` + `meta` |
| GET | `/platform/commissions` | `?from=&to=&hotelId=&status=&search=&page=&pageSize=` | `CommissionRow[]` + `meta` |
| GET | `/platform/cashflow` | `?from=&to=` | `PlatformCashflow` |
| GET | `/platform/stats/export` | `?report=revenue\|commissions\|cashflow&from=&to=` | `.xlsx` file (api-guide §4) |

Common rules, as in the partner dashboard ([partner-dashboard.md §2](./partner-dashboard.md#2-common-rules)): `from`/`to` together or not at all, default the last 30 days up to today, 366 days at most; day boundaries in Asia/Ho_Chi_Minh; a comparison with the same number of days just before; figures as `Metric` (`value`, `previous`, `deltaPercent` or `deltaPoints`); every response has `generatedAt`.

**Definitions**

| Figure | Definition |
|---|---|
| GMV | Sum of `invoice.totalAmount` of the bookings **paid** in the period (`paidAt`), cancelled later included (M5) |
| Discounts, points | The promotion and voucher discounts and the value of the points used, of the same bookings (M4) |
| Refunds | Refunds approved in the period (`REFUND` movements credited to customer wallets) |
| Commission | Commission charged in the period: the platform wallet's `COMMISSION` credits (check-out, no-show or a cancellation fee, BR-13) |
| Platform revenue | Commission minus the platform wallet's debits in the period (money-rules §5.3) |
| Bookings | Bookings paid in the period |
| Cancellation rate | Of the bookings paid in the period, the share cancelled since (1 decimal) |
| Region | From the hotel's city (M7): `NORTH`, `CENTRAL`, `SOUTH`, `OTHER` |
| Expected commission | Of the bookings paid in the period (the GMV cohort): the commission charged, or the one check-out will charge while `CONFIRMED` / `CHECKED_IN` (money-rules §5.4); when cancelled, the commission on the fee kept, 0 when refunded in full (MO1) |
| Take rate | Expected commission / GMV × 100, 1 decimal: unlike commission / GMV, both sides are the same bookings, so it compares between periods |
| Platform discounts | The discounts of StayReco's own campaigns on the GMV cohort. StayReco pays them out of its commission, so platform revenue already counts them: never subtract them again |

**`PlatformOverview`** (dashboard): `partners` (active, new in the period), `hotels` (active, new), `customers` (total, new), `bookings`, `gmv`, `commission` as `Metric`s; and the **action queue** counts with the age of the oldest item, each block linking to its list:

```jsonc
{ "period": { "from": "2026-10-14", "to": "2026-11-12", "days": 30 }, "generatedAt": "…",
  "partners": { "active": 248, "new": { "value": 12, "previous": 9, "deltaPercent": 33.3 } },
  "hotels":   { "active": 301, "new": { … } },
  "customers": { "total": 18420, "new": { … } },
  "bookings": { … }, "gmv": { … }, "commission": { … },
  "queue": {
    "verifications":   { "pending": 12, "oldestSubmittedAt": "…" },
    "payouts":         { "pending": 5, "amount": 84000000, "overdue": 1, "oldestRequestedAt": "…" },
    "contentReports":  { "open": 7, "oldestCreatedAt": "…" },
    "complianceCases": { "open": 3, "critical": 1 },
    "suspensionRequests": { "pending": 1 } } }
```

Since 2026-12-01 (decisions MO1–MO9) it also tells how healthy the platform is. Fields were only added, none changed:

| Field | Content |
|---|---|
| `partners.approved` | Partners approved in the period: their first hotel verification was approved, which is when a partner becomes `APPROVED`. `partners.new` still counts registrations, approved or not (MO2) |
| `revenue` | `platformRevenue` and `refunds` as `PlatformRevenue`; on the GMV cohort: `platformDiscounts`, `expectedCommission`, `takeRate` and `cancellationRate` (`RateMetric`), `avgBookingValue` (GMV / bookings, whole dong) |
| `granularity`, `series`, `byRegion` | As `PlatformRevenue`, the granularity chosen from the period's length (`day` up to 31 days, `week` up to 92, otherwise `month`) |
| `bySource` | The GMV cohort by source (`AI_RECOMMENDATION` when the booking came from a recommendation, `PROMOTION` with a campaign or code, otherwise `DIRECT`): `bookings`, `gmv`, `sharePercent` of the bookings |
| `assistant` | `bookings`: of the GMV cohort, those the guest confirmed from an AI assistant proposal; `handoffs`: conversations handed to hotel staff in the period. Both `Metric`s |
| `onTheBooks` | Now, whatever the period: paid bookings `CONFIRMED` or `CHECKED_IN`, their GMV and expected commission |
| `liabilities` | Now: available + pending + reserved of every hotel wallet, every customer wallet, and the platform wallet |
| `queue.disputes.awaitingEvidence` | Open disputes waiting for one side's evidence |
| `queue.refundsPending` | Cancellations waiting for a hotel's refund decision on the whole platform, with the oldest request (MO5: no "overdue" threshold, a request made before check-in is approved automatically at check-in) |
| `queue.unmatched` | SePay transfers of the period that confirmed nothing or came late, as `PlatformCashflow.unmatched` (there is no "handled" state, so it is per period) |
| `queue.reconciliation.difference` | `PlatformCashflow.reconciliation.difference`: all time, now. Not 0 → the first thing to look into |
| `risks` | Four lists, each `{ count, items }` with the top 5 (MO7): `cancellationSpike` (cancellation rate ≥ 20 % and ≥ 10 points above the previous period, with ≥ 5 bookings; `rate`, `previousRate`, `bookings`), `disputes` (2 or more opened in the period), `lowRating` (average of the visible reviews below 3.5 with 3 or more), `dormant` (`ACTIVE` with no booking paid in the period; `previousBookings`). Each item has `hotel` (`id`, `name`, `city`, `region`) |

Not given (MO3): last period's number of active partners or hotels, since their status history is not kept; `partners.approved` and `hotels.new` show the trend.

**`PlatformRevenue`**: `totals` (`gmv`, `discounts`, `pointsUsed`, `refunds`, `commission`, `platformDebits`, `platformRevenue`, `bookings` as `Metric`s), `granularity`, `series` (continuous buckets of `day`, `week` or `month` with `periodStart`, `days`, `gmv`, `commission`, `bookings`; default granularity and bucket limits as the partner's `series`), `byRegion` (every region in the order `NORTH`, `CENTRAL`, `SOUTH`, `OTHER`, with `gmv`, `commission`, `bookings` as `Metric`s and `hotels`, the active hotels of the region now). Discounts are the `BOOKING_DISCOUNT_APPLIED` amount of each booking; points are the rest of the invoice's `discountAmount`.

**`HotelRevenueRow`** (drill-down table): every hotel past the draft stage: `hotel` (`id`, `name`, `city`, `region`), `partner` (`id`, `name`), `bookings`, `gmv`, `commission`, `refunds`, `cancellationRate` (`null` without bookings). `sort`: `gmv-desc` (default), `commission-desc`, `bookings-desc`, `cancellationRate-desc`, `name-asc`; ties by name. `search` ignores Vietnamese marks (`nhien` finds "An Nhiên").

**`HotelRevenueDetail`** (one hotel, drafts included; unknown id → `404 HOTEL_NOT_FOUND`): `hotel` (+ `status`), `partner` (`id`, `name`, `status`, `commissionRate`), `bookings`, `gmv`, `commission`, `refunds` as `Metric`s, `cancellationRate` as `RateMetric`, `wallet` (`available`, `pending`, `reserved` now, or `null`), `payouts` (`paidCount`, `paidAmount` in the period; `pendingCount`, `pendingAmount` now). The movements come from `…/wallet/transactions`, the same ledger the owner sees.

**`CommissionRow`**: one per booking that is or will be charged: `booking` (`id`, `code`), `hotel`, `checkOutDate` (planned), `recognizedOn`, `booking.status`, `total` (`invoice.totalAmount`), `refunded` (to the customer wallet so far), `rate` (fixed at booking), `amount` (charged, or expected = total × rate rounded half up; for a `CANCELLED` booking, the commission on the fee it kept, (total − refunded) × rate, money-rules §5.4), `status` (`CHARGED` at check-out, no-show or a cancellation that left the hotel a fee; `EXPECTED` for a confirmed or checked-in stay), `chargedAt`. `recognizedOn` is the day the commission counts, in Vietnam: the day it was charged once it is (also an early check-out, or a cancellation whose stay is still ahead), else the planned check-out date; the platform revenue counts it on the same day. The export adds the columns Ngày ghi nhận, Đã hoàn and "Đã thu (phí huỷ)". The period (any `from`–`to` up to 366 days, today alone included) is on `recognizedOn`, newest first; `status` and `hotelId` filters; `search` matches the booking code and is then not limited to the period, so a code is found wherever its commission falls. No refund adjustment (M6).

**`PlatformCashflow`** (reconciliation, 3.15.4):

```jsonc
{ "period": { … }, "generatedAt": "…",
  "received": { "sepay": 920000000, "transfers": 412, "wallet": 18000000,     // wallet = paid from customer wallets: no new money
    "topUps": 6500000, "topUpCount": 5 },  // wallet top-ups (below a booking total, W4, or free with NAP…): new money
  "split": {                       // where the SePay money of the bookings paid in the period is now
    "refunded": 41000000,          // to customer wallets
    "commission": 52000000,        // charged so far
    "hotelSettled": 610000000,     // settled to the hotels (part of it may be withdrawn since)
    "hotelPending": 217000000,     // still held (stays not over, or within the holding period)
    "difference": 0 },             // received.sepay − the four parts; not 0 → highlighted
  "unmatched": { "count": 2, "amount": 3500000 },  // SePay transfers that confirmed nothing or came late (to refund by hand)
  "payoutsPaid": { "count": 18, "amount": 1240000000 },
  "reconciliation": {              // now, all time (money-rules §5.3)
    "bankExpected": 2150000000,    // SePay received for bookings + top-ups − payouts paid
    "walletTotal": 2150000000,     // every wallet: available + pending + reserved
    "difference": 0 } }
```

**Export**: one workbook per `report` with the figures of the matching endpoint and its rows (hotels for `revenue`, bookings for `commissions`, the split and the unmatched transfers for `cashflow`), formatted like the partner export ([partner-dashboard.md §4.8](./partner-dashboard.md#48-get-hotelshotelidstatsexport)).

## Hotels

Partners list (UC71, 3.14.4): every hotel past the draft stage, one row per hotel (BR-21). Status: `BE Done`.

| Method | Path | Query | Response |
|---|---|---|---|
| GET | `/platform/hotels` | `?search=&status=&region=&partnerStatus=&from=&to=&sort=&page=&pageSize=` | `PlatformHotelRow[]` + `meta` |

```jsonc
// PlatformHotelRow
{ "id": "uuid", "name": "An Nhiên Riverside", "city": "Đà Nẵng", "region": "CENTRAL", "status": "ACTIVE",
  "partner": { "id": "uuid", "name": "Công ty An Nhiên", "status": "APPROVED" },
  "rooms": 86, "verifiedAt": "…",
  "bookings": 124, "cancellationRate": 6.5, "gmv": 412000000,       // in the period (default 30 days)
  "rating": { "average": 4.4, "count": 58 },                          // all visible reviews; null average without reviews
  "openCases": 0 }
```

- `search` matches the hotel or partner name, Vietnamese marks ignored; `status` (`PENDING_VERIFICATION`, `ACTIVE`, `SUSPENDED`, `INACTIVE`) and `partnerStatus` may be repeated; `region` as in the platform figures.
- `verifiedAt`: when the hotel's latest verification request was approved. `rooms`: physical rooms now. `openCases`: open or investigating compliance cases opened about this hotel.
- `sort`: `bookings-desc` (default), `cancellationRate-desc`, `rating-asc` (weakest first, hotels without reviews last), `gmv-desc`, `name-asc`; ties by name.
- Re-verification of an active hotel is the existing `POST /hotels/:hotelId/reverification`.

## Compliance cases

Policy violations and suspension requests (UC72, UC73, 3.14.5, BR-15, decision M8). Status: `BE Done`. A case is a `policy_violation` row; the hotel concerned, the evidence, the notes and the suspension requests are its audit events.

| Method | Path | Body / Query | Response |
|---|---|---|---|
| GET | `/policy-violations` | `?status=&severity=&partnerId=&page=&pageSize=` | `PolicyViolationSummary[]` + `meta` |
| POST | `/policy-violations` | `createViolationSchema` | `PolicyViolation` (201) |
| GET | `/policy-violations/:id` | | `PolicyViolation` |
| PATCH | `/policy-violations/:id` | `{ status?, severity?, note }` (`updateViolationSchema`) | `PolicyViolation` |
| POST | `/policy-violations/evidence` | `multipart/form-data`, field `file` | `{ fileId }` (201) |
| GET | `/policy-violations/:id/evidence/:fileIndex` | | `{ url, expiresAt }` (signed link, 5 minutes) |
| POST | `/policy-violations/:id/suspension-request` | `{ reason }` | `PolicyViolation` (201) |

- **Open a case**: `{ partnerId, hotelId?, type, severity, description, evidence? }`. `type` is one of `FRAUD`, `FAKE_LISTING`, `GUEST_SAFETY`, `LICENSE_EXPIRED`, `PAYMENT_ABUSE`, `REVIEW_MANIPULATION`, `OTHER`; `hotelId` must be a hotel of that partner; `evidence` is up to 5 `fileId`s uploaded first through `…/evidence` by the **same manager** (PDF, JPG, PNG, 10 MB, stored privately like verification documents); another id → `400 VALIDATION_ERROR` on `evidence.<i>`. Unknown partner → `404 PARTNER_NOT_FOUND`; a hotel of another partner → `404 HOTEL_NOT_FOUND`.
- **List**: `OPEN` and `INVESTIGATING` by default, the most severe first, then the oldest.
- **Update**: `status` follows `OPEN → INVESTIGATING → RESOLVED | DISMISSED` (`OPEN` may go straight to `RESOLVED` or `DISMISSED`); a closed case cannot change (`409 VIOLATION_STATUS_CONFLICT`). `note` is required and kept in the case's timeline.
- **Suspension request**: only for an `OPEN` or `INVESTIGATING` case (`409 VIOLATION_STATUS_CONFLICT` otherwise) of a partner that is not suspended (`409 PARTNER_SUSPENDED`), with a reason; one pending request per partner, whatever the case (`409 SUSPENSION_REQUEST_PENDING`). The admin decides ([admin.md](./admin.md#suspension-requests)); the manager cannot suspend (BR-15).
- Unknown case: `404 VIOLATION_NOT_FOUND`.

```jsonc
// PolicyViolation (detail; the summary has no timeline and no evidence)
{ "id": "uuid", "partner": { "id": "uuid", "name": "…", "status": "APPROVED" },
  "hotel": { "id": "uuid", "name": "…" },            // or null
  "type": "FAKE_LISTING", "severity": "HIGH", "status": "INVESTIGATING",
  "description": "…", "evidence": [ { "index": 0, "fileName": "anh-chup.png" } ],
  "openedBy": { "id": "uuid", "fullName": "…" }, "createdAt": "…", "resolvedAt": null,
  "suspensionRequest": { "id": "uuid", "status": "PENDING", "reason": "…", "requestedBy": { "id": "uuid", "fullName": "…" },
                         "requestedAt": "…", "decidedBy": null, "decidedAt": null, "decisionReason": null },   // the latest, or null
  "timeline": [ { "action": "VIOLATION_OPENED", "at": "…", "by": { "id": "uuid", "fullName": "…" },
                  "note": null, "status": null, "severity": null } ] }   // VIOLATION_UPDATED carries the note and what changed
```

## Common error codes

| Group | Codes |
|---|---|
| Verification | `VERIFICATION_NOT_FOUND`, `VERIFICATION_ALREADY_DECIDED`, `VERIFICATION_PENDING`, `HOTEL_NOT_FOUND`, `HOTEL_STATUS_CONFLICT`, `PARTNER_SUSPENDED` |
| Withdrawals | `PAYOUT_NOT_FOUND`, `PAYOUT_STATUS_CONFLICT` |
| Compliance | `VIOLATION_NOT_FOUND`, `VIOLATION_STATUS_CONFLICT`, `SUSPENSION_REQUEST_PENDING`, `PARTNER_NOT_FOUND`, `PARTNER_SUSPENDED` (409), `HOTEL_NOT_FOUND`, `UPLOAD_INVALID_FILE` |
| Every route | `VALIDATION_ERROR` (missing reason, bad period), `FORBIDDEN` |

Details: [api-guide.md §4.3](../api-guide.md#43-error-codes).
