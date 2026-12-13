# API: Partner dashboard *(Draft)*

> Status **BE Done**: proposed by FE (2026-10-22), revised by BE against the booking data model (2026-10-28), built; FE wired the first release (2026-11-03); §4.7 built 2026-11-12; §4.9–§4.10 (revenue statement) built 2026-12-01. Built **before** the hotel operations phase, ahead of the rest of [phase 6](../phases/phase-6-reporting-admin.md) (decision PD8). FE screen: `partner/dashboard` (later also `staff/dashboard`). Rules for every API (envelope, errors, dates, money): [api-guide.md](../api-guide.md). URL rules: [CONVENTIONS.md §1](../../backend/docs/CONVENTIONS.md#1-api-url-naming). Money rules behind the figures: [money-rules.md](../money-rules.md).
>
> Uses the booking data (`booking`, `room_calendars`, `invoice`, `wallet_transaction`, `audit_log`). Check-in / check-out figures come from the hotel operations phase; figures that need reviews (loyalty phase) are `0` until it exists; the response shapes do not change when they arrive.

## 1. What the screen must answer

The dashboard answers the partner's questions, in this order (the top of the screen loads with **one or two requests**):

| # | Partner's question | Widget | Endpoint | First release |
|---|---|---|---|---|
| 1 | What needs me right now? | "Việc cần làm" list | `GET /hotels/:hotelId/action-items` | ✅ |
| 2 | What happens today at the hotel? | Today cards + arrivals list | `GET /hotels/:hotelId/stats/today` | ✅ |
| 3 | How is the business doing in this period, compared with the previous one? | KPI cards with ▲▼ | `GET /hotels/:hotelId/stats/overview` | ✅ |
| 4 | How did it evolve? | Revenue + occupancy chart | `GET /hotels/:hotelId/stats/series` | ✅ |
| 5 | How full am I in the coming weeks (should I change prices)? | 30-day occupancy heatmap | `GET /hotels/:hotelId/stats/occupancy-forecast` | ✅ |
| 6 | Which room types / channels perform best? | Breakdown tables | `GET /hotels/:hotelId/stats/breakdown` | ✅ (2026-11-06) |
| 7 | (Several hotels) Which hotel needs attention? | Portfolio table | `GET /me/hotels/stats` | ✅ (2026-11-12, §4.7) |
| 8 | Can I keep the figures, or send them to my accountant? | "Xuất Excel" button | `GET /hotels/:hotelId/stats/export` | ✅ (2026-11-09) |

Layout (desktop; on mobile the sections stack in the same order):

```
┌ Hotel picker ─────────────── Period: [Hôm nay|7 ngày|30 ngày|Tháng này|Tuỳ chọn]  Cập nhật 10:42 ┐
│ ① Việc cần làm (max 5, "Xem tất cả")                                                           │
│ ② Hôm nay: Đến 12 · Đi 7 · Đang lưu trú 18 · Phòng: 20 sẵn sàng / 4 đang dọn / 2 khoá          │
│ ③ KPI: Doanh thu phòng ▲12% · Thực nhận · Công suất ▲3,1 điểm · ADR · RevPAR · Booking · Huỷ · ★ │
│ ④ Chart doanh thu (cột) + công suất (đường), theo ngày/tuần/tháng                              │
│ ⑤ Lịch công suất 30 ngày tới (heatmap)      │ ⑥ Theo loại phòng / theo nguồn                    │
│ ② Khách đến hôm nay (5 dòng)                │ Ví: khả dụng · đang chờ                           │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
```

UX rules this API is designed for:

- **Every number has a comparison** (same-length previous period), so a card can show ▲▼ without a second request.
- **Zero, not 404 or `null`**, when there is no data: a new hotel shows `0` everywhere. `null` only means "cannot be computed" (for example ADR with 0 nights sold, or a change against a previous value of 0); the FE shows "—".
- **The FE never computes figures.** It formats what it receives (api-guide §3). Every rate and average comes from the backend with its definition below, so the web, the mobile app and the platform manager's reports show the same values.
- **Freshness is visible.** Every response has `generatedAt`; the FE shows "Cập nhật lúc HH:mm" and a refresh button.
- **Action items are codes, not sentences.** The backend sends `type` + parameters; the FE owns the Vietnamese wording and the target screen (same principle as error codes).
- Charts receive **continuous buckets** (empty days have zeros) so the FE does not fill gaps.

## 2. Common rules

| Rule | Value |
|---|---|
| Time zone | All day boundaries ("today", `from`/`to`, buckets) are computed in **Asia/Ho_Chi_Minh**. Timestamps in responses are ISO UTC. `date` columns (`check_in_date`, `room_calendars.date`) are already local dates. |
| Period query | `from`, `to`: `YYYY-MM-DD`, both inclusive (api-guide §5), sent **together or not at all** (only one → `VALIDATION_ERROR`, field `to`). Default: from the 1st of the current month to today. `from > to` → `VALIDATION_ERROR` (field `to`). Future dates are allowed (bookings already on the books). |
| Maximum range | `overview`, `breakdown`, `export`: 366 days. `series`: depends on `granularity` (§4.4). Over the limit → `VALIDATION_ERROR` (field `to`). |
| Comparison period | The `n` days just before `from`, where `n` is the length of the period. Example: 2026-10-01..2026-10-21 is compared with 2026-09-10..2026-09-30. |
| Money | VND as JSON numbers. Revenue, earnings, commission and refunds are sums of whole-dong amounts (BR-29); ADR and RevPAR are rounded half up to 2 decimals. |
| Rates and averages | Percentages as numbers `0–100` with 1 decimal (`78.4`). The change of a rate is in **percentage points** (`deltaPoints` = value − previous, 1 decimal); the change of an amount, count or average is in **percent** (`deltaPercent` = (value − previous) / previous × 100, 1 decimal). Averages (stay length, lead time) have 1 decimal. |
| Access | *member* = the owner or a staff member of that hotel; *owner* = the partner who owns the hotel. Money and period KPIs are **owner only** (there is no accounting permission group for staff). Outsiders get `404 HOTEL_NOT_FOUND`; staff on an owner-only route get `403 FORBIDDEN`. |
| Suspended partner | All dashboard endpoints are reads, so they keep working while the partner is suspended. |
| Caching | None in the first release (PD4): figures are computed on each request, and `generatedAt` is that moment. A cache of up to 5 minutes per (hotel, query) may be added later if measurements require it, without changing the contract. |
| Performance target | p95 < 500 ms for `action-items`, `today`, `overview` on a hotel with 2 years of bookings. |

Shared shapes:

```jsonc
// Metric: a figure with its comparison
{ "value": 1254000000, "previous": 1119000000, "deltaPercent": 12.1 }    // amount, count or average
{ "value": 78.4, "previous": 75.3, "deltaPoints": 3.1 }                  // rate
// value / previous are null when they cannot be computed (e.g. ADR with no nights sold);
// deltaPercent is null when previous is 0 or null; deltaPoints is null when either side is null

// Period
{ "from": "2026-10-01", "to": "2026-10-21", "days": 21 }
```

## 3. Metric definitions (the contract BE implements)

A booking counts as **sold** when `status ∈ {CONFIRMED, CHECKED_IN, COMPLETED, NO_SHOW}` (PD2: no-show nights count, the room was held and the hotel keeps the money). `PENDING` (payment hold), `EXPIRED` and `CANCELLED` are not sold. A booking has 1–5 items (`booking_item`), one per room type: each holds `num_rooms` rooms and stores in `nightly_prices` the price of one room for each night, fixed at booking time. Room figures below are summed over the items.

| Metric | Field | Definition |
|---|---|---|
| Room nights sold | `roomNightsSold` | For sold bookings: each night (`checkInDate ≤ date < checkOutDate`) that falls in the period counts `num_rooms`. A stay across two months is split between them. |
| Room nights available | `roomNightsAvailable` | For each day of the period: rooms of the hotel that existed that day (Vietnam date of `room.createdAt` ≤ day) minus rooms with a `BLOCKED` `room_calendars` row that day. Summed over the days. Rooms in maintenance are **not** subtracted for past days (only the current room status is known, PD7). |
| Occupancy | `occupancyRate` | `roomNightsSold / roomNightsAvailable × 100`; `null` when available is 0. |
| Room revenue | `roomRevenue` | For sold bookings: the price of each night in the period from `nightly_prices`, × `num_rooms` (PD5). Prices already include VAT and service charge (BR-05); with no promotions yet this equals the amount paid. **Performance** revenue by stay date. |
| ADR | `adr` | `roomRevenue / roomNightsSold`, `null` when 0 nights. |
| RevPAR | `revpar` | `roomRevenue / roomNightsAvailable`, `null` when 0. |
| Bookings | `bookingsCreated` | Bookings whose Vietnam date of `createdAt` is in the period and whose status is neither `PENDING` nor `EXPIRED`, i.e. paid bookings, including those cancelled later (only paid bookings can be cancelled). Measures demand. |
| Cancellations | `cancellations`, `cancellationRate` | Bookings with `cancelledAt` in the period. Rate = `cancellations / bookingsCreated × 100` over the same period; `null` when `bookingsCreated` is 0. |
| Average stay | `avgLengthOfStay` | Average nights of the sold bookings whose `checkInDate` is in the period; `null` without such bookings. |
| Lead time | `avgLeadTimeDays` | Average `checkInDate − Vietnam date of createdAt` (days) of `bookingsCreated`; `null` when 0. |
| Rating | `avgRating`, `reviewCount` | `review.overallRating` of visible reviews created in the period; `avgRating` has 1 decimal, `null` without reviews. Reviews arrive with the loyalty phase: until then `null` / `0`. |
| Net received | `netEarnings` | **Cash basis**, from the hotel wallet ledger: the sum of the signed `amount` of the hotel wallet's `wallet_transaction` rows of type `BOOKING_PAYMENT`, `COMMISSION`, `REFUND`, `ADJUSTMENT` with `createdAt` in the period (payments are positive, refunds and commission negative). Excludes `PAYOUT` (money leaving the wallet is not a loss) and the `ADJUSTMENT` that gives back a rejected or cancelled withdrawal (key `payout:<id>:return`), since it only returns money already earned. |
| Commission | `commission` | Sum of the hotel's `COMMISSION` rows in the period, as a positive number. Commission is charged at check-out, so it is `0` until the hotel operations phase. |
| Refunds | `refunds` | Sum of the hotel's `REFUND` rows in the period, as a positive number. |

Two bases on purpose: **performance** figures (occupancy, room revenue, ADR) follow stay dates, which is how a hotel reads its month; **cash** figures (net earnings, commission, refunds, balances) follow the ledger, which is what reaches the partner and matches the revenue screen. The FE labels them differently ("Doanh thu phòng" vs "Thực nhận").

The commission is never recomputed from the partner's current rate: the rate is fixed on each booking (`booking.commission_rate`) and the amount is the `COMMISSION` ledger row written at check-out.

## 4. Endpoints

| Method | Path | Access | Query | Response |
|---|---|---|---|---|
| GET | `/hotels/:hotelId/action-items` | member (staff see only their types) | | `ActionItemList` |
| GET | `/hotels/:hotelId/stats/today` | member | `arrivalsLimit?` (default 5, 1–20) | `HotelTodayStats` |
| GET | `/hotels/:hotelId/stats/overview` | owner | `from?`, `to?` | `HotelStatsOverview` |
| GET | `/hotels/:hotelId/stats/series` | owner | `from?`, `to?`, `granularity?` | `HotelStatsSeries` |
| GET | `/hotels/:hotelId/stats/occupancy-forecast` | member | `days?` (default 30, 7–90) | `OccupancyForecast` |
| GET | `/hotels/:hotelId/stats/breakdown` | owner | `from?`, `to?` | `HotelStatsBreakdown` |
| GET | `/hotels/:hotelId/stats/export` | owner | `from?`, `to?` | `.xlsx` file (no envelope) |
| GET | `/hotels/:hotelId/revenue` | owner | `from?`, `to?`, `granularity?` | `HotelRevenue` |
| GET | `/hotels/:hotelId/revenue/bookings` | owner | `from?`, `to?`, `scope?`, `recognitionType?`, `settlement?`, `search?`, `sort?`, `page?`, `pageSize?` | `RevenueLine[]`, `meta.totals`: `RevenueTotals` |

Errors: `HOTEL_NOT_FOUND` (not the caller's hotel), `FORBIDDEN` (staff on an owner-only endpoint), `VALIDATION_ERROR` (bad dates, range too large, `granularity` / `days` / `arrivalsLimit` out of range). **No new error codes.**

### 4.1 `GET /hotels/:hotelId/action-items`

Things to act on, sorted by `severity` (CRITICAL → WARNING → INFO) and then by the order of the table. The list is short (no pagination): at most one item per type, with a `count`. Staff receive only the types of their permission groups (column *Staff*).

```jsonc
{
  "generatedAt": "2026-10-28T03:42:00.000Z",
  "items": [
    { "type": "VERIFICATION_NEEDS_REVISION", "severity": "CRITICAL", "count": 1, "params": { "requestId": "uuid" } },
    { "type": "REFUND_REQUESTS_PENDING", "severity": "WARNING", "count": 2, "params": { "oldestAt": "2026-10-27T08:15:00.000Z" } },
    { "type": "HIGH_DEMAND_DATES", "severity": "INFO", "count": 4, "params": { "firstDate": "2026-11-07", "threshold": 90 } }
  ]
}
```

| `type` | Severity | When | `params` | Staff | FE target |
|---|---|---|---|---|---|
| `VERIFICATION_NEEDS_REVISION` | CRITICAL | The hotel's latest verification request is `NEEDS_REVISION` or `REJECTED` (includes a manager's re-verification request) | `requestId` | — | `/partner/verification` |
| `OVERDUE_CHECKOUTS` | CRITICAL | `CHECKED_IN` bookings whose check-out date is before today, or today and past the hotel's check-out time (12:00 when not set) | `bookingIds` | FRONT_DESK | departures |
| `DEPARTURES_NEEDED_FOR_ARRIVALS` | WARNING, CRITICAL once one of the guests is past the check-out time | `CHECKED_IN` bookings whose check-out date is today or past, in a room type (of the room held on the last night) where today's `CONFIRMED` arrivals not yet checked in need more rooms than are `AVAILABLE` or `CLEANING`: remind the guest to check out on time (decision 2026-12-11). Upgrades for the arrivals are not counted | `bookingIds`, `roomTypeIds` | FRONT_DESK | departures |
| `BOOKINGS_SHORT_OF_ROOMS` | CRITICAL | `CONFIRMED` bookings left on a locked room on a night from today on when their room type has more stays and holds that night than rooms not locked (a room was locked with `force`, [partner.md](./partner.md)): upgrade at check-in or cancel for no room; gone once a room is free for them | `bookingIds`, `dates` (the nights short) | FRONT_DESK | bookings |
| `REFUND_REQUESTS_PENDING` | WARNING | Bookings whose invoice is `REFUND_PENDING` (waiting for the hotel's decision) | `oldestAt` (when the oldest request was made) | REFUND | `/partner/bookings` (refund filter) |
| `CHANGE_REQUESTS_PENDING` | WARNING | `CONFIRMED` bookings with a change request waiting for the hotel | `oldestAt` (when the oldest request was made) | BOOKING | `/staff/bookings?changeRequest=PENDING` |
| `SETUP_INCOMPLETE` | WARNING | Hotel `DRAFT` with missing steps (same steps as the FE onboarding checklist) | `missing`: subset of `["AMENITIES","POLICIES","IMAGES","ROOM_CONFIG","ROOMS"]` | — | `/partner/hotel` |
| `ROOMS_LOCKED_LONG` | WARNING | Rooms in `MAINTENANCE` for more than 7 days (from the audit log of the lock) | `roomIds`, `days` (7) | — | `/partner/rooms?status=MAINTENANCE` |
| `NO_AVAILABILITY_DATES` | WARNING | Days in the next 30 with no room left to sell **because of closures**: at least one `BLOCKED` room and booked + held + blocked ≥ sellable rooms | `dates` | — | availability |
| `STAFF_INVITES_PENDING` | INFO | Staff invitations still `INVITED` after 3 days | `staffIds` | — | `/partner/staff` |
| `VERIFICATION_PENDING` | INFO | A verification request is waiting for the platform manager | `submittedAt` | — | `/partner/verification` |
| `HIGH_DEMAND_DATES` | INFO | Days in the next 30 with forecast occupancy (§4.5) ≥ 90 % (hint: raise prices); `count` = number of days | `firstDate`, `threshold` (90) | — | pricing |

`OVERDUE_CHECKOUTS` and `CHANGE_REQUESTS_PENDING` come from the hotel operations phase ([phase-3-operations.md](../phases/phase-3-operations.md)); `NEW_REVIEWS` (staff `CUSTOMER_CARE`) comes with the loyalty phase. The draft's `ARRIVALS_WITHOUT_ROOM` is dropped: a booking holds concrete rooms from the moment it is made (phase 2 decision P1), so no booking is ever without a room; room changes at check-in belong to the hotel operations phase.

Adding a type later is not a breaking change: the FE ignores unknown types (and logs them).

### 4.2 `GET /hotels/:hotelId/stats/today`

The day in Asia/Ho_Chi_Minh, live. Read by owners and staff; contains **no money**.

```jsonc
{
  "generatedAt": "2026-10-28T03:42:00.000Z",
  "date": "2026-10-28",
  "arrivals":   { "expected": 12, "checkedIn": 0 },          // bookings with checkInDate = today: CONFIRMED + CHECKED_IN; checkedIn = CHECKED_IN
  "departures": { "expected": 7,  "checkedOut": 0 },         // bookings with checkOutDate = today: CONFIRMED + CHECKED_IN + COMPLETED; checkedOut = COMPLETED
  "inHouse":    { "bookings": 0, "guests": 0 },              // CHECKED_IN now; guests = sum of numGuests
  "tonight":    { "roomsSold": 26, "roomsAvailable": 34, "occupancyRate": 76.5 },
  "rooms":      { "total": 36, "AVAILABLE": 30, "OCCUPIED": 0, "CLEANING": 4, "MAINTENANCE": 2 },  // current room.status
  "holds":      { "active": 2, "nextExpiresAt": "2026-10-28T03:55:00.000Z" },                  // PENDING bookings not expired yet
  "upcomingArrivals": [
    {
      "bookingId": "uuid",
      "code": "SR-261020-0842",
      "guestName": "Nguyễn Thanh Hà",
      "roomTypeName": "Deluxe River View",
      "nights": 3,
      "rooms": 1,
      "numGuests": 2,
      "arrivalTime": "14:00",             // start of the arrival window, null when not given
      "roomNumbers": ["501"],             // rooms held for tonight; staff may assign others of the type at check-in (BR-10)
      "status": "CONFIRMED",
      "paymentStatus": "PAID",            // REFUND_PENDING: the guest asked to cancel, the hotel has not decided
      "specialRequests": "Tầng cao"
    }
  ]
}
```

- `tonight.roomsSold` = rooms of the hotel with a `BOOKED` row for tonight; `roomsAvailable` = rooms not in `MAINTENANCE` minus rooms `BLOCKED` tonight; `occupancyRate` = sold / available × 100, `null` when available is 0.
- `checkedIn`, `checkedOut` and `inHouse` count the bookings checked in and out at the front desk. An early check-out counts on the booking's check-out date, not on the day the guest left.
- `upcomingArrivals`: today's arrivals still `CONFIRMED` (`roomTypeName` lists the room types of the booking, `"Deluxe, Suite"`; `rooms` is over every type), sorted by `arrivalTime` (empty last) then booking time; at most `arrivalsLimit`. The full list is the bookings screen (`GET /hotels/:hotelId/bookings`).

### 4.3 `GET /hotels/:hotelId/stats/overview`

The KPI cards for the period, each with its comparison, plus the wallet balances (cash position right now, not tied to the period).

```jsonc
{
  "generatedAt": "2026-10-28T03:42:00.000Z",
  "period":   { "from": "2026-10-01", "to": "2026-10-21", "days": 21 },
  "previous": { "from": "2026-09-10", "to": "2026-09-30", "days": 21 },
  "performance": {
    "roomRevenue":         { "value": 1254000000, "previous": 1119000000, "deltaPercent": 12.1 },
    "roomNightsSold":      { "value": 512, "previous": 470, "deltaPercent": 8.9 },
    "roomNightsAvailable": { "value": 756, "previous": 756, "deltaPercent": 0 },
    "occupancyRate":       { "value": 67.7, "previous": 62.2, "deltaPoints": 5.5 },
    "adr":                 { "value": 2449218.75, "previous": 2380851.06, "deltaPercent": 2.9 },
    "revpar":              { "value": 1658730.16, "previous": 1480158.73, "deltaPercent": 12.1 },
    "bookingsCreated":     { "value": 188, "previous": 171, "deltaPercent": 9.9 },
    "cancellations":       { "value": 12, "previous": 14, "deltaPercent": -14.3 },
    "cancellationRate":    { "value": 6.4, "previous": 8.2, "deltaPoints": -1.8 },
    "avgLengthOfStay":     { "value": 2.7, "previous": 2.5, "deltaPercent": 8 },
    "avgLeadTimeDays":     { "value": 11.3, "previous": 9.8, "deltaPercent": 15.3 }
  },
  "cash": {
    "netEarnings": { "value": 982500000, "previous": 901000000, "deltaPercent": 9 },
    "commission":  { "value": 0, "previous": 0, "deltaPercent": null },
    "refunds":     { "value": 32000000,  "previous": 41000000,  "deltaPercent": -22 }
  },
  "reviews": {
    "avgRating":   { "value": null, "previous": null, "deltaPercent": null },
    "reviewCount": { "value": 0, "previous": 0, "deltaPercent": null }
  },
  "wallet": { "available": 0, "pending": 428000000, "reserved": 0 }   // hotel wallet now; null if the hotel has no wallet yet
}
```

The FE colours the change by meaning, not by sign: a negative `cancellations`, `cancellationRate` or `refunds` change is good (green). Each field's direction is fixed by this table, so the BE does not send a colour.

### 4.4 `GET /hotels/:hotelId/stats/series`

| Query | Values | Default |
|---|---|---|
| `granularity` | `day` (max 92 days), `week` (max 53 weeks; weeks start on **Monday**), `month` (max 24 months) | `day` if the range is ≤ 31 days, `week` if ≤ 92 days, otherwise `month` |

Every bucket between `from` and `to` is present, with zeros when empty. The first and last buckets may be partial (cut by `from`/`to`); `days` says how many days they cover. Each point follows the definitions of §3 over its own days.

```jsonc
{
  "generatedAt": "2026-10-28T03:42:00.000Z",
  "granularity": "day",
  "period": { "from": "2026-10-01", "to": "2026-10-21", "days": 21 },
  "points": [
    {
      "periodStart": "2026-10-01",
      "days": 1,
      "roomRevenue": 54000000,
      "roomNightsSold": 22,
      "roomNightsAvailable": 36,
      "occupancyRate": 61.1,
      "adr": 2454545.45,
      "bookingsCreated": 9,
      "cancellations": 1,
      "netEarnings": 47200000
    }
  ]
}
```

The chart shows `roomRevenue` (bars) and `occupancyRate` (line) by default; the other fields let the user switch metric without a new request.

### 4.5 `GET /hotels/:hotelId/stats/occupancy-forecast`

"On the books" for the next `days` days, starting today, from `room_calendars`. No money, so staff can read it.

```jsonc
{
  "generatedAt": "2026-10-28T03:42:00.000Z",
  "from": "2026-10-28",
  "days": [
    { "date": "2026-11-07", "roomsTotal": 34, "booked": 31, "held": 1, "blocked": 1, "free": 1, "occupancyRate": 93.9 }
  ]
}
```

- `roomsTotal` = rooms not in `MAINTENANCE` (the same rooms the availability calendar counts as sellable, PD7); `booked` = `BOOKED` rows; `held` = `HELD` rows not expired yet; `blocked` = `BLOCKED` rows; `free` = `roomsTotal − booked − held − blocked` (not below 0).
- `occupancyRate` = `booked / (roomsTotal − blocked) × 100`, `null` when the denominator is 0. The FE draws a heatmap with fixed thresholds: < 50 %, 50–79 %, 80–89 %, ≥ 90 %.
- Every day of the range is present.

### 4.6 `GET /hotels/:hotelId/stats/breakdown`

Which room types and channels perform best in the period (owner only, `from?`/`to?` as in `overview`, 366 days max). No comparison with the previous period: the KPI cards of `overview` carry it.

```jsonc
{
  "generatedAt": "2026-11-06T03:42:00.000Z",
  "period": { "from": "2026-10-01", "to": "2026-10-31", "days": 31 },
  "byRoomType": [
    { "roomTypeId": "uuid", "name": "Suite",  "rooms": 1, "roomNightsSold": 2, "roomNightsAvailable": 16, "occupancyRate": 12.5, "roomRevenue": 6000000, "adr": 3000000 },
    { "roomTypeId": "uuid", "name": "Deluxe", "rooms": 2, "roomNightsSold": 6, "roomNightsAvailable": 60, "occupancyRate": 10,   "roomRevenue": 5300000, "adr": 883333.33 },
    { "roomTypeId": "uuid", "name": "Family", "rooms": 0, "roomNightsSold": 0, "roomNightsAvailable": 0,  "occupancyRate": null, "roomRevenue": 0,       "adr": null }
  ],
  "totals": { "rooms": 3, "roomNightsSold": 8, "roomNightsAvailable": 76, "occupancyRate": 10.5, "roomRevenue": 11300000, "adr": 1412500, "bookingsCreated": 4 },
  "bySource": [
    { "source": "AI_RECOMMENDATION", "bookings": 0, "sharePercent": 0 },
    { "source": "PROMOTION",         "bookings": 1, "sharePercent": 25 },
    { "source": "DIRECT",            "bookings": 3, "sharePercent": 75 }
  ],
  "byStatus": [
    { "status": "CONFIRMED", "bookings": 1, "sharePercent": 25 },
    { "status": "CHECKED_IN", "bookings": 0, "sharePercent": 0 },
    { "status": "COMPLETED", "bookings": 1, "sharePercent": 25 },
    { "status": "NO_SHOW",   "bookings": 1, "sharePercent": 25 },
    { "status": "CANCELLED", "bookings": 1, "sharePercent": 25 }
  ],
  "byPaymentMethod": [
    { "method": "SEPAY",  "bookings": 3, "sharePercent": 75 },
    { "method": "WALLET", "bookings": 1, "sharePercent": 25 }
  ]
}
```

- `byRoomType`: **every** room type of the hotel, also without rooms or sales, sorted by `roomRevenue` (highest first) then name. Each figure follows §3 restricted to the type: nights sold and revenue by the booking's room type, nights available by the rooms of the type (a room counts under its current type). `rooms` = rooms of the type now, whatever their status.
- `totals`: the whole hotel; `roomNightsSold`, `roomNightsAvailable`, `occupancyRate`, `roomRevenue`, `adr` and `bookingsCreated` equal the same fields of `overview.performance` for the period (`rooms` is the sum of the types).
- `bySource`, `byStatus`, `byPaymentMethod` split the `bookingsCreated` of the period (§3: paid bookings created in the period, cancelled later included); each list adds up to `totals.bookingsCreated`. `sharePercent` = bookings / `bookingsCreated` × 100, 1 decimal, `null` when `bookingsCreated` is 0.
- `bySource`: `AI_RECOMMENDATION` (`booking.recommendationId` set) > `PROMOTION` (`promotionId` or `voucherId` set) > `DIRECT`; a booking counts once, under the first that applies. All three are always listed; only `DIRECT` has values until recommendations and promotions are built.
- `byStatus`: the **current** status of those bookings, all five listed (`CONFIRMED`, `CHECKED_IN`, `COMPLETED`, `NO_SHOW`, `CANCELLED`).
- `byPaymentMethod`: the invoice's payment method, **only the methods used**, most used first (only `SEPAY` is offered now; the enum also has `VNPAY`, `WALLET`, `CASH`, `MIXED`).

### 4.7 `GET /me/hotels/stats`

For partners with 2 or more hotels (BR-21: the dashboard is the only screen that shows all hotels together). `HOTEL_PARTNER` only, also while suspended; staff and other roles get `403 FORBIDDEN`. Same `from?`/`to?` as `overview`, with the same default and comparison period.

Every hotel the partner owns, drafts included (with zeros), sorted by name. Each hotel's figures are **exactly those of its own `overview`** for the period (`performance.roomRevenue`, `cash.netEarnings`, `performance.occupancyRate`, and `reviews.avgRating.value` as `avgRating`), and `actionItems` counts the hotel's current action items (one per type, as `GET /hotels/:hotelId/action-items` for the owner) that are `CRITICAL` and `WARNING`. `totals` adds up the hotels: revenue and net received are sums, and `occupancyRate` is computed from the summed room nights sold and available, **not** as an average of the hotels' rates. A partner without hotels gets an empty list and zero totals.

```jsonc
// PartnerPortfolio
{ "generatedAt": "…", "period": { "from": "2026-10-01", "to": "2026-10-31", "days": 31 }, "previous": { … },
  "hotels": [
    { "hotel": { "id": "uuid", "name": "Mỹ Khê", "city": "Đà Nẵng", "status": "ACTIVE" },
      "roomRevenue": { "value": 1000000, "previous": 0, "deltaPercent": null },
      "netEarnings": { … }, "occupancyRate": { "value": 3.2, "previous": 0, "deltaPoints": 3.2 },
      "avgRating": 4.5, "actionItems": { "critical": 0, "warning": 1 } } ],
  "totals": { "roomRevenue": { … }, "netEarnings": { … }, "occupancyRate": { … } } }
```

Each hotel costs the queries of its own overview and action items, run one hotel after another; fine for the handful of hotels a partner has.

### 4.8 `GET /hotels/:hotelId/stats/export`

The dashboard of the period as an Excel workbook, for the owner and the accountant the owner sends it to (staff have no access, like every money figure). Same `from?`/`to?` as `overview` (366 days max). The body is the file, not the envelope: `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`, `Content-Disposition: attachment; filename="StayReco_<hotel>_<from>_<to>.xlsx"` (hotel name without Vietnamese marks, other characters as `-`). Errors keep the JSON error format. The API exposes `Content-Disposition` to the web origins (CORS), so the web app can save the file under that name.

Every figure comes from `overview`, `series` and `breakdown` computed for the same moment, so the file matches the screen (the queries are not one database snapshot: a wallet movement written during the export may show in one sheet only). Money cells are numbers formatted `#,##0 ₫`, rates have 1 decimal, dates are `dd/mm/yyyy` and times are Vietnam time. Headers are in Vietnamese; list sheets freeze the header row and have filters.

| Sheet | Content |
|---|---|
| **Tổng quan** | Hotel, period, comparison period, export time; then one line per KPI of `overview` (performance, cash, reviews): Chỉ số · Đơn vị · Kỳ này · Kỳ trước · Thay đổi · Thay đổi tính theo (`%` for amounts, counts and averages; `điểm %` for rates); then the wallet balances at export time (available, pending, reserved). |
| **Theo thời gian** | One row per bucket of `series` with its default granularity: Từ ngày · Số ngày · Doanh thu phòng · Đêm đã bán · Đêm có thể bán · Công suất (%) · ADR · Số đơn · Số đơn huỷ · Thực nhận. |
| **Theo loại phòng** | `breakdown.byRoomType` with a total line (Loại phòng · Số phòng · Đêm đã bán · Đêm có thể bán · Công suất (%) · Doanh thu phòng · ADR), then three small tables Số đơn · Tỷ lệ (%) by source, current status and payment method. |
| **Danh sách đơn** | The bookings counted in `bookingsCreated` (paid, created in the period, cancelled later included), oldest first: Mã đơn · Ngày đặt · Tên khách · SĐT liên hệ · Loại phòng (`2× Deluxe, 1× Suite`) · Số phòng (over every type) · Nhận phòng · Trả phòng · Số đêm · Số khách · Trạng thái đơn · Trạng thái thanh toán · Phương thức · Nguồn · Tổng tiền · Hoa hồng · Hoàn tiền · Thực nhận của đơn · Ngày huỷ. Commission, refunds and net come from the hotel wallet rows of the booking (all dates), never recomputed. |
| **Giao dịch ví** | Every hotel wallet movement created in the period, oldest first (payouts and settlements included): Thời gian · Loại giao dịch · Mã đơn · Mô tả · Số tiền (±) · Số dư sau; then **Tổng thực nhận** = sum of the payment, commission, refund and adjustment rows, equal to `overview.cash.netEarnings`. |
| **Sao kê doanh thu** | `GET /revenue` of the period (§4.9): the steps from room revenue to the net with the previous period and the change, the effective commission rate; then small tables by recognition type, by where the money is, the upcoming bookings, the front-desk amounts, and the reconciliation with the ledger. |
| **Dòng sao kê** | Every statement line of the period (§4.10), oldest first: Mã đơn · Tên khách · Loại phòng · Nhận phòng · Trả phòng · Loại ghi nhận · Ngày ghi nhận · Hoa hồng (%) · Tiền phòng · Dịch vụ thêm · Doanh thu gộp · Giảm giá KS · Giảm giá StayReco · Điểm · Khách trả · Đã hoàn · Hoa hồng · Thực nhận · Trạng thái tiền · Phí trả muộn (tại quầy) · Dịch vụ tại quầy. |

Not in the figures: the late check-out fee and add-ons paid at the front desk (never through StayReco, money-rules §5.5; the statement sheets show them apart, for reference) and the hotel's own costs, so it is a report of the revenue through StayReco, not a profit and loss statement.

### 4.9 `GET /hotels/:hotelId/revenue`

The revenue statement, asked for by FE on 2026-11-30: from room revenue down to what the hotel nets, booking by booking, and which part can be withdrawn already. Owner only (`owner-view`, also while suspended), same `from?`/`to?` as `overview`, `granularity?` as `series`. The recognition rule is money-rules §5.6:

| Outcome | `recognitionType` | `recognizedOn` (Vietnam date) | Commission |
|---|---|---|---|
| Checked out | `STAY` | when the commission was charged at check-out | yes |
| No-show | `NO_SHOW` | when the commission was charged at the no-show | yes |
| Cancelled, the hotel keeps money | `CANCELLATION_FEE` | when the commission on the fee was charged: at the cancellation, or at the partner's approval of a partial refund (`cancelled_at` for a cancellation before 2026-12-02, which paid none) | yes, on what the hotel kept |
| Cancelled by the hotel for no room | `HOTEL_CANCELLED` | when the cancellation charged the commission | yes, as for a stay (net = −commission) |
| Cancelled, all refunded (by the customer) | not recognised | | |
| `CONFIRMED`, `CHECKED_IN` | `upcoming` | | expected |

The first outcome decides and is never reclassified (a no-show won in a dispute stays a `NO_SHOW`). A dispute refund decided **after** the recognition is an adjustment of the period of the decision; one decided before or at it (during the stay, or the "no room" refund that cancels the booking) is part of the booking's `refunded`. Past periods never change.

Money of a booking, all from what was fixed on it and the hotel wallet:

| Field | Definition | Source |
|---|---|---|
| `roomRevenue` | Nightly prices × rooms | `booking_item.subtotal` |
| `addOnRevenue` | Add-ons paid with the booking | `invoice.subtotal` − rooms |
| `grossRevenue` | rooms + add-ons | `invoice.subtotal` |
| `hotelDiscount` / `platformDiscount` | The booking's discounts: the platform's part is a StayReco voucher, the hotel's its promotion and its own vouchers (they stack since 2026-12-03). Before that, the one discount was the platform's when its campaign had no hotel, the hotel's otherwise | `BOOKING_DISCOUNT_APPLIED` amount and `platformAmount` |
| `pointsRedeemed` | The rest of `invoice.discount_amount` | |
| `amountPaid` | gross − discounts − points | `invoice.total_amount` |
| `refunded` | Refunds before or at the recognition | `REFUND` rows of the hotel wallet |
| `commission` | Charged | `COMMISSION` row of the hotel wallet |
| `netRevenue` | paid − refunded − commission | |

Response `HotelRevenue`:

- `statement`: each field of the table above summed over the period's lines, plus `adjustments` (negative) and `effectiveCommissionRate` (commission / (amountPaid − refunded) × 100: the rate on what the hotel kept, so a cancellation fee counts only its fee; `HOTEL_CANCELLED` lines are left out, they kept nothing), each a `Metric` / `RateMetric` against the previous period. `netRevenue` = `amountPaid` − `refunded` − `commission` + `adjustments`.
- `byRecognitionType`: `STAY`, `NO_SHOW`, `CANCELLATION_FEE`, `HOTEL_CANCELLED`, adding up to the statement without the adjustments.
- `upcoming`: paid bookings not recognised yet, whatever the period: `amountPaid`, `refunded` (a dispute during the stay), `expectedCommission` (the check-out formula, money-rules §5.4), `expectedNetRevenue`, and `refundPending` (cancellations waiting for the hotel, with the refund they ask for).
- `settlement`: the period's recognised bookings by where their money is: `settled` (the `SETTLEMENT` pair exists), `holding` (with `nextSettlementAt`, the earliest; the job runs every hour), `disputeHold` (an open dispute), `nothingToSettle` (the booking holds nothing in the hotel wallet any more: a dispute gave it back). Amounts are the lines' `netRevenue`.
- `reconciliation`: `statementNet`, `ledgerNet` (the same bookings and adjustments summed from the hotel wallet rows counted in `netEarnings`), `difference`. Not 0 → a bug, never rounded away.
- `frontDesk`: late check-out fees collected (after a reduction by staff) and add-ons paid at the desk: count of bookings and amount, for reference only.
- `granularity` and `series`: every bucket of the period with `bookings`, `grossRevenue`, `refunded`, `commission`, `adjustments`, `netRevenue`; they add up to the statement.
- `pricesIncludeVat: true`: every amount includes VAT (BR-05).

Name it apart from `overview.performance.roomRevenue` on the screen ("Doanh thu phòng" spreads nights over periods; "Doanh thu ghi nhận" here does not).

### 4.10 `GET /hotels/:hotelId/revenue/bookings`

The lines behind §4.9, for the owner to check them one by one. Owner only.

| Query | Values |
|---|---|
| `from`, `to` | as §4.9, on `recognizedOn` |
| `scope` | `RECOGNIZED` (default) or `UPCOMING` (ignores the period) |
| `recognitionType` | `STAY`, `NO_SHOW`, `CANCELLATION_FEE`, `HOTEL_CANCELLED`, `ADJUSTMENT`; may be repeated |
| `settlement` | `HOLDING`, `SETTLED`, `DISPUTE_HOLD`; may be repeated |
| `search` | the booking code or the guest name, Vietnamese marks ignored, or a phone number (contact or account phone, compared on digits from 4 digits) |
| `sort` | `recognizedOn-desc` (default; on `UPCOMING`, the soonest check-out first), `netRevenue-desc`, `amountPaid-desc` |
| `page`, `pageSize` | api-guide §5 |

`RevenueLine`: `booking` (`id`, `code`, `status`), `guestName`, `roomTypes`, `checkInDate`, `checkOutDate`, `recognitionType` and `recognizedOn` (null on `UPCOMING`), `commissionRate` (fixed at booking), the money fields of §4.9, `settlement` (`status`, `settledAt`, `expectedSettledAt` for `HOLDING`, `disputeId` for `DISPUTE_HOLD`; null on upcoming and adjustment lines and when nothing is left to settle), `adjusts` (an `ADJUSTMENT` line only: `recognitionType`, `recognizedOn`, `disputeId` of what it corrects) and `frontDesk` (`lateCheckoutFee`, `addOns`, for reference). An `ADJUSTMENT` line has 0 in every field but `refunded` (the refund) and `netRevenue` (its negative). On `UPCOMING`, `commission` and `netRevenue` are expected.

`meta.totals` (`RevenueTotals`) sums the money fields over **every** matching line, not only the page.

Example: 2 nights × 1,500,000 + breakfast 400,000 paid in advance; the hotel's 10 % off the rooms (−300,000) and 50,000 of points: the customer pays 3,050,000; rate 10 %: commission 305,000 (prepaid add-ons pay commission too); net 2,745,000.

## 5. Shared types (in `packages/shared`, before the backend code)

| File | Content |
|---|---|
| `src/schemas/stats.ts` | `statsRangeQuerySchema` (`from` + `to` together, 366-day limit), `statsSeriesQuerySchema` (+ `granularity`, bucket limit per granularity), `occupancyForecastQuerySchema` (`days` 7–90, default 30), `todayStatsQuerySchema` (`arrivalsLimit` 1–20, default 5), `STATS_GRANULARITIES`, `STATS_LIMITS`, and the helpers `defaultGranularity(from, to)` and `statsBucketCount(from, to, granularity)` |
| `src/responses/stats.ts` | `Metric`, `RateMetric`, `StatsPeriod`, `RoomTypeBreakdown`, `HotelStatsBreakdown` (+ `BOOKING_SOURCES`, `CREATED_BOOKING_STATUSES`), `ActionItem` (a union on `type`, so each type has typed `params`; + `ACTION_ITEM_TYPES`, `ACTION_ITEM_SEVERITIES`, `SETUP_STEPS`), `ActionItemList`, `TodayArrival`, `HotelTodayStats`, `HotelStatsOverview`, `StatsSeriesPoint`, `HotelStatsSeries`, `OccupancyForecastDay`, `OccupancyForecast`, `PortfolioHotel`, `PartnerPortfolio`, all registered in `responseSchemas` for Swagger |
| `src/schemas/revenue.ts` | `hotelRevenueQuerySchema` (= `statsSeriesQuerySchema`), `hotelRevenueLineQuerySchema`, `RECOGNITION_TYPES`, `REVENUE_LINE_TYPES`, `SETTLEMENT_STATUSES`, `REVENUE_SCOPES`, `REVENUE_LINE_SORTS` |
| `src/responses/revenue.ts` | `HotelRevenue`, `RevenueStatement`, `RevenueByType`, `RevenueSeriesPoint`, `RevenueLine`, `RevenueTotals` |

## 6. Backend notes

- **Module**: `modules/stats` (`StatsController`, `StatsService`, an action-items service), hotel access as in the other hotel routes: `member` for action items, today and forecast; `owner-view` (owner only, allowed while suspended) for overview, series, breakdown and export. The workbook is built with `exceljs` (MIT).
- **Queries**: aggregate in SQL (`$queryRaw` with `generate_series` for the days and buckets, `jsonb_array_elements` over `nightly_prices`), never by loading bookings into memory. Day boundaries of `timestamptz` columns use `AT TIME ZONE 'Asia/Ho_Chi_Minh'`.
- **Tenant** (PD3): `booking` has no `hotel_id`; hotel-scoped queries join through `room_type` (`room_type.hotel_id`), covered by the indexes below. Adding `booking.hotel_id` is reconsidered only if a measurement shows it is needed.
- **Indexes** (one migration with the module): `booking(room_type_id, check_in_date)`, `booking(room_type_id, created_at)`, `wallet_transaction(wallet_id, created_at)`; since the booking items, `booking(hotel_id, check_in_date)`, `booking(hotel_id, created_at)` and `booking_item(room_type_id)`. `room_calendars` needs none: its unique `(room_id, date)` already serves a hotel's rooms over a date range. Reviews get `review(hotel_id, created_at)` with the loyalty phase.
- **Tests** (e2e): a hotel with bookings across a month boundary, a multi-room booking, a cancellation with and without refund, an expired hold, a blocked room and a refund; every metric of §3 checked against hand-computed values; partner A gets `HOTEL_NOT_FOUND` for partner B's hotel; staff get `FORBIDDEN` on owner-only routes and only their action item types.
- **Demo seed**: older bookings spread over a few months so the chart and the KPIs have values for screenshots.

## 7. Decisions (2026-10-28)

| # | Question | Decision |
|---|---|---|
| PD1 | Scope of the first release | `action-items`, `today`, `overview`, `series`, `occupancy-forecast`; `breakdown` and `/me/hotels/stats` later |
| PD2 | Do `NO_SHOW` nights count in occupancy and room revenue? | Yes: the room was held and the hotel keeps the money |
| PD3 | Add `hotel_id` to `booking`? | No for now: join through `room_type` with indexes |
| PD4 | 5-minute cache? | No cache in the first release; `generatedAt` is still sent |
| PD5 | What is room revenue? | Nightly prices × rooms from `nightly_prices` (prices include VAT, BR-05); revisited when promotions arrive |
| PD6 | URL group | `/hotels/:hotelId/stats/...` (reusable for the platform manager's `/stats/...`) and `/hotels/:hotelId/action-items` |
| PD7 | Rooms in maintenance | Not subtracted for past days (only the current status is known); the forecast counts rooms not in `MAINTENANCE`, like the availability calendar |
| PD8 | When | Built before the hotel operations phase, ahead of the rest of phase 6 |

Changes from FE's draft (2026-10-22), because of the booking data model: bookings hold `num_rooms` rooms and store `nightly_prices`, so room nights and revenue use them instead of "one booking = one room" and an even split of the total; `bookingsCreated` is "paid, possibly cancelled later"; `REFUND_REQUESTS_PENDING` already works (refunds were built with bookings); `ARRIVALS_WITHOUT_ROOM` dropped; arrivals show `code`, `rooms`, `arrivalTime` and `roomNumbers` instead of `roomNumber`; `cancellations` added to `overview`; access `owner-view` so suspended partners keep their reports.

## Changelog

| Date | Who | Change |
|---|---|---|
| 2026-12-01 | BE | Revenue statement built from FE's request of 2026-11-30 (§4.9, §4.10, money-rules §5.6), with these changes: the recognition date of a stay and a no-show is when its commission was charged (there is no check-out column); dispute refunds are `REFUND` rows, so an adjustment is a dispute refund decided after the recognition, and the first outcome is never reclassified; discount and points split by the `BOOKING_DISCOUNT_APPLIED` amount; `settlement.nothingToSettle` added; `upcoming` holds every `CONFIRMED` / `CHECKED_IN` booking (overdue ones included); `pointsCompensation` waits for M4; two sheets added to `stats/export` |
| 2026-11-12 | BE | `GET /me/hotels/stats` built (§4.7): every hotel of the partner with the figures of its own overview and its action items by severity; totals with occupancy from the summed room nights; e2e checks each hotel against its overview |
| 2026-11-09 | BE | `stats/export` built (§4.8): five-sheet workbook with the figures of `overview`, `series` and `breakdown`, the bookings created in the period and the wallet movements; downloads are sent without the envelope (api-guide §4) |
| 2026-11-06 | BE | `stats/breakdown` built (§4.6): room types with the §3 figures adding up to `overview`, bookings created by source, current status and payment method with `sharePercent`; no new index (the dashboard indexes cover it) |
| 2026-10-30 | BE | `OVERDUE_CHECKOUTS` and `CHANGE_REQUESTS_PENDING` sent; today's `checkedIn`, `checkedOut` and `inHouse` now real (check-in / check-out built) |
| 2026-10-29 | BE | Action items `OVERDUE_CHECKOUTS` (staff `FRONT_DESK`) and `CHANGE_REQUESTS_PENDING` (staff `BOOKING`) added to the types, sent once check-out and change requests are built |
| 2026-10-28 | BE | First release built: the five endpoints, indexes `booking(room_type_id, check_in_date)`, `booking(room_type_id, created_at)`, `wallet_transaction(wallet_id, created_at)` (migration `dashboard_indexes`); e2e checks every figure against hand-computed values |
| 2026-10-28 | BE | Revised against the booking data model; decisions PD1–PD8; first release scoped to five endpoints |
| 2026-10-22 | FE | Draft proposal |
