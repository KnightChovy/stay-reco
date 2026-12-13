# API: Customer (`CUSTOMER`)

> FE screens: home page, `search`, `hotels/[id]`, `hotels/[id]/rooms/[roomId]`, `booking/*`, `account/bookings/*`.
> **Status: BE Done** (backend built and merged into `develop`; becomes `Integrated` once FE uses it). Business rules behind these endpoints (prices, holds, payment, cancellation, refunds): [money-rules.md](../money-rules.md) and [phases/phase-2-search-booking.md](../phases/phase-2-search-booking.md).

## Available now

- Sign-up, email verification (OTP), sign-in, forgot / change password, sessions: [auth.md](./auth.md).
- Public catalog `GET /amenities`, `GET /bed-types`: [partner.md](./partner.md#catalog-public-no-token) (for the search filters).
- Search `GET /hotels` and the hotel / room type pages `GET /hotels/:hotelId/listing`, `GET /room-types/:id/listing` (below).
- Booking with the 15-minute hold `POST /bookings` and the booking page `GET /bookings/:id` (below). My trips `GET /me/bookings` and the voucher `GET /bookings/:id/voucher` (below). Cancellation `GET /bookings/:id/cancellation-quote` and `POST /bookings/:id/cancel` (below); the hotel side of refunds comes next.

## Main flow: from search to voucher

1. `GET /hotels?destination=&checkIn=&checkOut=&guests=&rooms=` → result cards with the total price of the stay.
2. `GET /hotels/:hotelId/listing?checkIn=&checkOut=&guests=&rooms=` → hotel page with the room types still available and their prices.
3. `GET /room-types/:id/listing?…` → room type page (optional).
4. Customer signs in if needed, fills the booking form, then `POST /bookings` → the rooms are **held for 15 minutes** and the booking is `PENDING` with its payment details.
5. Payment page shows the VietQR code from `payment`; the customer transfers with a banking app. Poll `GET /bookings/:id` every 3–5 s until `status` leaves `PENDING`.
6. `CONFIRMED` → voucher page `GET /bookings/:id/voucher`. `EXPIRED` → show "hold expired" and offer to search again.

Stay parameters used by several endpoints (`stayQuerySchema`). The limits below are the defaults: the admin sets them (2026-12-13, [admin.md](admin.md#stay-limits-of-every-booking)), so pickers read them from `GET /booking-limits`. Past them → `400 VALIDATION_ERROR` on the field.

| Param | Rule |
|---|---|
| `checkIn`, `checkOut` | `YYYY-MM-DD`. `checkIn` from today (Asia/Ho_Chi_Minh) up to 365 days ahead; `checkOut` after `checkIn`; 1 to 30 nights (`maxNights`) |
| `guests` | 1 to 30 (`maxGuests`), at least one per room, and at most `rooms` × the room type's `maxOccupancy` |
| `rooms` | 1 to 8 (`maxRooms`), default 1, for one room type. A booking can hold 1–5 room types of one hotel (`maxItems`), 8 rooms in total (see "Create a booking") |

## Search and hotel pages (public, no token)

| Method | Path | Query | Response |
|---|---|---|---|
| GET | `/hotels` | stay params + `destination`, `priceMin`, `priceMax`, `starRating` (repeatable), `amenityIds` (repeatable), `freeCancellation`, `style`, `sort`, `page`, `pageSize` (`hotelSearchQuerySchema`) | `HotelSearchResult[]` + `meta` |
| GET | `/me/filter-suggestions` | the same query as `/hotels` (customer token) | `FilterSuggestion[]` |
| GET | `/hotels/:hotelId/listing` | stay params, all optional | `HotelListing` |
| GET | `/room-types/:id/listing` | stay params, all optional | `RoomTypeListing` |

- **Only bookable hotels appear**: `ACTIVE` hotels of partners that are not suspended (BR-01). Any other hotel returns `404 HOTEL_NOT_FOUND`, even if it exists.
- **Search** lists only hotels with at least one room type that fits the guests and has enough rooms free on **every night** (BR-02). `destination` (at most 100 characters) matches the city, hotel name or address, ignoring case and Vietnamese accents ("da nang" finds "Đà Nẵng"). `priceMin` / `priceMax` filter on the total of the stay; `amenityIds` takes at most 20 ids. `freeCancellation=true` keeps hotels whose policy has a free-cancellation period. `sort` is one of `HOTEL_SORTS`: `recommended` (default: personalized when signed in), `price-asc`, `price-desc`, `star-desc`. `rating` is the average overall rating of the hotel's visible reviews to one decimal (`null` while it has none) and `reviewCount` how many reviews that average covers, the same figures as the hotel page and the recommendations. `styles` lists the travel styles the hotel is (`resort`, `nature`, `foodie`, `business`, `family`, `chill`), read from its own text by the recommender's rule; empty when it says too little. `style` (one of `TRAVEL_STYLES`) keeps only hotels of that style, by the same rule.
- **Filter suggestions** (`GET /me/filter-suggestions`, customers only, added 2026-11-27) offer up to 4 filters above the results, after Airbnb's filter recommendation (arXiv 2602.23717, and SIFT, arXiv 2610.07810 for the personalised version). Each is scored by how likely this customer wants it (their travel styles and room amenities, what most of the stays they rated 4★ or more share, free cancellation when the stay starts 30 days or more ahead) times, squared, how much it concentrates the hotels the recommender ranks best for them against the unfiltered search; one that keeps a smaller share of them is left out. One already applied, one that would not narrow the search, or one that would leave fewer than 3 hotels is never offered. Each comes with `kind` (`style`, `amenity`, `star`, `freeCancellation`), the `value` to set, a `label`, a Vietnamese `reason` and the `count` of hotels left. Nothing is applied by the endpoint: the customer taps one and the search applies it as any filter.
- **Listing without dates** returns the hotel and its room types without prices (`offer: null`). With dates, each room type carries an `offer`: rooms still available, the price of each night and the total for the requested rooms, and the cancellation terms the booking would get. A room type that is full or too small for the guests comes back with `offer.available: 0` or `fitsGuests: false` (show "sold out"), not left out.
- Prices are final prices (VAT and service fee included, BR-05), computed by the backend from the partner's pricing rules.
- `checkIn` in the past or more than 365 days ahead (Vietnam time) answers `400 VALIDATION_ERROR` on `checkIn`.
- `amenityIds` keeps hotels that have **all** the given hotel amenities. `freeCancellation=false` (or omitted) does not filter. For a signed-in customer, `recommended` orders the hotels that pass the filters by the recommender's rank for them (which already ranks hotels well over their budget last) before pagination; hotels outside their list come after, by stars, price and name, as in the public order. Hotels they booked before are not hidden. Each hotel then carries `personal` (added 2026-12-13): its `rank` in the customer's own list, `topPick` when that rank is within the first `PERSONAL_TOP_PICKS` (10, what the recommendations page shows) and the `reason`, the same sentence as on the recommendations page; `null` for a hotel their list does not rank. `personal` is absent for another `sort`, a visitor, or a customer nobody has ranked yet, whose search is the public one. A request with an expired or revoked token answers `401` (refresh it); only a request with no token is served the public order.
- `freeCancellationUntil` is `null` when the policy has no free period **or** the deadline has already passed for this stay (e.g. check-in tomorrow with 3 free days): the booking would get no free cancellation. `freeCancellation` in search results follows the same rule for the cheapest offer.
- Room types without a base price are not sold and do not appear.

## Bookings

| Method | Path | Access | Body / Query | Response |
|---|---|---|---|---|
| POST | `/bookings` | CUSTOMER | `createBookingSchema` | `Booking` (201), `PENDING`, with `payment` |
| GET | `/bookings/:id` | the customer who booked; the hotel owner; staff with `BOOKING`, `REFUND` or `FRONT_DESK` | | `Booking` |
| GET | `/me/bookings` | CUSTOMER | `?tab=&search=&page=&pageSize=` (`myBookingsQuerySchema`) | `BookingSummary[]` + `meta` |
| GET | `/bookings/:id/cancellation-quote` | the customer who booked | | `CancellationQuote` |
| POST | `/bookings/:id/cancel` | the customer who booked | `{ reason, expectedRefund? }` (`cancelBookingSchema`) | `Booking` |
| GET | `/bookings/:id/voucher` | the customer who booked | | `BookingVoucher` |
| POST | `/disputes/evidence` | a customer | multipart `file` (JPG, PNG, PDF, 10 MB) | `DisputeEvidence` (201): send its `id` within a day |
| POST | `/bookings/:id/dispute` | the customer who booked | `{ reason, description, evidence? }` (`openDisputeSchema`; up to 5 ids) | `BookingDispute` (201) |
| GET | `/bookings/:id/dispute` | the customer who booked | | `BookingDispute` (`404 DISPUTE_NOT_FOUND` when none); `evidence` holds the customer's own files only |
| GET | `/bookings/:id/dispute/evidence/:evidenceId` | the customer who booked | | `EvidenceLink` (5 minutes), own files only |
| POST | `/bookings/:id/dispute/evidence` | the customer, when `evidenceRequest.from` is `CUSTOMER` | `{ note, evidence? }` (`supplementDisputeSchema`) | `BookingDispute`; `409 DISPUTE_STATUS_CONFLICT` when nothing was asked |

**Report a problem** ("Báo sự cố", money-rules §7.4): `reason` is `NO_ROOM`, `WRONG_NO_SHOW`, `REFUND_REFUSED` or `OTHER`, `description` 10–1000 characters. Allowed on a paid booking (`PAID` or `PARTIALLY_REFUNDED`) that is `CONFIRMED`, `CHECKED_IN`, `COMPLETED` or `NO_SHOW`, until 7 days after the check-out date; before the check-in date only after the hotel refused a refund (otherwise the customer cancels); not while a refund request waits. Otherwise `409 DISPUTE_NOT_ALLOWED`; a second one `409 DISPUTE_EXISTS`. The money of the booking is held until StayReco decides; the customer is notified of the decision, and a refund lands in the StayReco wallet.

**Create a booking** (`createBookingSchema`):

```jsonc
{
  "items": [                              // room types of one hotel, each once; by default 1–5 types, 8 rooms in total at most
    { "roomTypeId": "uuid", "rooms": 2 },
    { "roomTypeId": "uuid", "rooms": 1 }
  ],
  "checkIn": "2026-11-20", "checkOut": "2026-11-22", "guests": 5,
  "guestName": "Nguyễn Văn A",          // required, max 100; prefilled with the account name
  "contactPhone": "0905123456",          // required, same rule as hotel phones (max 20)
  "arrivalTime": "14:00",                // optional "HH:mm", start of the 1-hour arrival window
  "specialRequests": "Phòng tầng cao",   // optional, max 500
  "expectedTotal": 3600000               // the total the customer saw: sum of offer.total for each item's rooms
}
```

The older form `"roomTypeId": "uuid", "rooms": 1` (one room type) is still accepted instead of `items` while the apps switch; sending both answers `400 VALIDATION_ERROR` on `items`. Every item has the same dates; cancelling, check-in and check-out apply to the whole booking ([design/booking-items.md](../design/booking-items.md)).

- The backend checks availability again and prices the stay again (UC19). Not enough rooms of one item → `409 ROOM_SOLD_OUT` (MSG12) with `details: [{ "field": "items.1.rooms", … }]` naming the item (index in the request); nothing is held then. A total different from `expectedTotal` → `409 BOOKING_PRICE_CHANGED` with the new total in `details` (MSG13): `[{ "field": "expectedTotal", "message": "4000000" }]`, the `message` being the new total as a number string; show it and send the request again with the new `expectedTotal` once the customer agrees.
- `guests` above the sum of `rooms` × `maxOccupancy` over the items → `400 VALIDATION_ERROR` on `guests`. A room type twice, more room types than `maxItems` or more rooms in total than `maxRooms` (`GET /booking-limits`) → `400 VALIDATION_ERROR` on `items`. A room type that is not on sale (hotel not bookable, no base price), or room types of two hotels → `404 ROOM_TYPE_NOT_FOUND`. Only `CUSTOMER` accounts book (`403 FORBIDDEN` otherwise).
- On success the rooms are held for **15 minutes** (BR-03), the booking is `PENDING`, its invoice is `UNPAID`, and the booking code (`SR-YYMMDD-XXXX`) is the transfer content. The price, the cancellation terms and the commission rate are fixed on the booking from now on (BR-07, BR-09).
- Two customers booking the last room at the same time: one gets the hold, the other `ROOM_SOLD_OUT`.
- **At most 2 unpaid bookings** per customer (decision A1, 2026-12-09): a customer who already holds 2 bookings still waiting for payment (`PENDING`, hold not over) gets `409 UNPAID_BOOKINGS_LIMIT`, and nothing is held. `details` lists those bookings, `[{ "field": "bookings", "message": "SR-261209-0842" }, …]`, so the screen can link to them: pay one, cancel it, or wait for its hold to end. Without it, one account could hold a hotel's last rooms again and again for free.
- **Holds left to expire** (decision A2, 2026-12-09): a customer who let **5 holds expire unpaid within 24 hours** cannot book for **24 hours after the last of them**: `409 TOO_MANY_EXPIRED_HOLDS` with `details: [{ "field": "retryAt", "message": "2026-12-10T08:15:00.000Z" }]`; show the time (Vietnam time) and nothing else changes. A hold's end is its start plus 15 minutes. Paid, confirmed and cancelled bookings do not count; only holds that ended `EXPIRED`.
- A hold not paid in time: the booking becomes `EXPIRED`, its invoice `FAILED`, and the rooms are released (a job runs every minute).

**Testing without a transfer (development only).** `POST /dev/bookings/:id/simulate-payment` (the customer who booked) runs the same confirmation as a matching SePay transfer of exactly the total and returns the `CONFIRMED` booking; `?amount=` below the total simulates a wallet top-up instead (W4). It exists only when the backend runs with `PAYMENT_SIMULATOR=true` and `NODE_ENV` is not `production`, otherwise it answers `404`; it answers `409 BOOKING_STATUS_CONFLICT` when the booking is no longer `PENDING`.

**Payment (SePay).** While the booking is `PENDING`, `Booking.payment` holds what the payment page shows:

```jsonc
"payment": {
  "method": "SEPAY",
  "bankName": "MB Bank", "accountNumber": "…", "accountName": "STAYRECO",
  "amount": 3600000,
  "transferContent": "SR-261022-0842",   // must be copied exactly
  "qrImageUrl": "https://…",              // VietQR image with amount and content filled in
  "expiresAt": "2026-10-22T10:15:00.000Z",
  "walletTopUp": null                      // or { walletBalance, amount, qrImageUrl }: transfer only the shortfall (W4)
}
```

The booking becomes `CONFIRMED` only when SePay reports a transfer with this content and **exactly** this amount (BR-04), or a smaller transfer that lets the customer's wallet pay the whole booking (`walletTopUp`, [customer-wallet.md](./customer-wallet.md#topping-up-a-short-wallet)); there is no "I have paid" button. The confirmation email and the voucher follow. A transfer that matches no booking, or arrives after the hold expired, is logged for manual handling and refunded (see the rules document).

**My trips** (`GET /me/bookings`). `tab` is one of `upcoming` (default: `PENDING` and `CONFIRMED` not checked in yet), `staying` (`CHECKED_IN`), `completed` (`COMPLETED` and `NO_SHOW`), `cancelled` (`CANCELLED` and `EXPIRED`). `search` matches the booking code, ignoring case. Newest first.

**Cancel** (UC28, slide "08. Cancellation And Refund"):

1. `GET /bookings/:id/cancellation-quote` shows the free-cancellation deadline, the fee and the refund before the customer confirms (MSG11).
2. `POST /bookings/:id/cancel { reason }` (reason required, max 500):
   - refund 0 (past the deadline with a 100% fee) → the booking is `CANCELLED` at once and the rooms are released;
   - refund > 0 → a refund request: the invoice becomes `REFUND_PENDING`, the booking **stays** `CONFIRMED` and keeps its rooms until the hotel decides ([partner.md](./partner.md#refund-requests-phase-2)). Approved → `CANCELLED`, refund credited to the customer's wallet. Rejected → the booking stays, with the reason. A request made before the check-in time and still undecided at that time is approved automatically; one made after the check-in time waits for the hotel.
3. The fee and refund shown by the quote are fixed when the customer confirms: the hotel approves exactly that amount, even if the deadline passes while it waits. After the cancel, `Booking.cancelReason` holds the reason, `Booking.refund` the request (`{ status, amount }`, `status` being the invoice status), and `timeline` gains `CANCEL_REQUESTED` (and `CANCELLED` once cancelled).
4. Only a `CONFIRMED` booking without a pending refund can be cancelled. A `CHECKED_IN` booking returns `409 CANCELLATION_NOT_ALLOWED` (BR-09); any other status, or a refund already pending, returns `409 BOOKING_STATUS_CONFLICT`.
5. **Send `expectedRefund`**, the `refund` of the quote the customer is looking at (added 2026-11-29). The cancel is priced again at the moment it is sent; if that no longer gives back exactly `expectedRefund` (the free period ended while the dialog was open), it answers `409 CANCELLATION_QUOTE_CHANGED` with the refund now in `details[0].message` (field `expectedRefund`) and changes nothing. Show the new quote and let the customer confirm again. Left out, the cancel goes through at whatever the fee is now, as before.

Changing dates, room type or guests is not offered: cancel and book again (BR-09). Changing the guest name, phone, arrival time or special requests: see [Change requests](#change-requests-phase-3).

**Voucher** (`GET /bookings/:id/voucher`, UC23, for the customer who booked): booking code, hotel, room type, dates, guests, amount paid, and `qrToken`, a token signed by the server (not the bare booking code) that the FE renders as a QR code. It is the booking code followed by a signature (`SR-261022-0842.<signature>`) checked by the hotel at check-in, so an edited code is refused. Only for `CONFIRMED` / `CHECKED_IN` bookings; any other status, a cancelled booking included, returns `409 BOOKING_STATUS_CONFLICT` (show "no longer valid").

**During and after the stay** (phase 3). The hotel checks the guest in (`CHECKED_IN`, `Booking.assignedRooms` shows the room numbers), then out (`COMPLETED`). A guest who never arrives becomes `NO_SHOW`: the hotel keeps the payment (BR-20). Leaving early is not refunded (BR-09). The timeline gains `CHECKED_IN`, `COMPLETED` or `NO_SHOW`. Leaving after the check-out time may cost a late check-out fee under the hotel's policy (`HotelListing.hotel.lateCheckoutPolicy`, shown on the hotel page; `null`: no fee). It is paid at the front desk, not through StayReco, and `Booking.lateCheckout` shows it after check-out: `{ minutesLate, computedFee, fee, reason }`. On the morning of the check-out day (from 08:00 Vietnam time, or two hours before a check-out time earlier than 10:00) a guest still checked in gets one `BOOKING` notification, also pushed to the phone and never emailed: "Hôm nay trả phòng trước 12:00 – đơn SR-…", with the late check-out fee when the hotel has one (added 2026-12-13). None is sent once the check-out time has passed.

## Change requests (phase 3)

*(Draft)* UC25, decision O11 in [phase-3-operations.md](../phases/phase-3-operations.md). The hotel side is in [staff.md](./staff.md#change-requests-phase-3).

| Method | Path | Access | Body | Response |
|---|---|---|---|---|
| POST | `/bookings/:id/change-request` | the customer who booked | `changeRequestSchema` | `Booking` |

```jsonc
{ "guestName": "Trần Văn B",       // optional, max 100
  "contactPhone": "0905999888",    // optional, phone rule
  "arrivalTime": "20:00",          // optional "HH:mm"; null clears it
  "specialRequests": null }        // optional, max 500; null clears it
```

- At least one field. Fields equal to the booking are dropped from the request; when none is left the answer is `400 VALIDATION_ERROR` (`details`: each field sent, "same as the booking"). An empty `specialRequests` counts as none. Dates, room type and guests cannot change (BR-09): cancel and book again.
- Only a `CONFIRMED` booking (`409 BOOKING_STATUS_CONFLICT` otherwise), not while a refund request waits (`409 REFUND_DECISION_PENDING`), one waiting request at a time (`409 CHANGE_REQUEST_PENDING`).
- A request still waiting when the booking is cancelled, checked in or marked no-show is closed automatically: `changeRequest.status` becomes `REJECTED` with a fixed reason, and the timeline shows `CHANGE_REJECTED` just before the status change.
- The hotel (staff with `BOOKING`, the owner) is emailed and notified; it accepts (the booking takes the new values) or rejects with a reason. The customer is emailed and notified either way.
- `Booking.changeRequest` shows the latest request: `{ status: "PENDING" | "ACCEPTED" | "REJECTED", changes: { … }, requestedAt, decidedAt, reason }`. The timeline gains `CHANGE_REQUESTED`, then `CHANGE_ACCEPTED` or `CHANGE_REJECTED`.

## Notifications (phase 3)

*(Draft)* Every signed-in role (customers, partners, staff). Decision O12: each booking, refund or change-request email also creates an in-app notification.

| Method | Path | Access | Query | Response |
|---|---|---|---|---|
| GET | `/me/notifications` | signed in | `?unread=true&type=&page=&pageSize=` (`notificationListQuerySchema`) | `Notification[]` + `meta` |
| GET | `/me/notifications/unread-count` | signed in | | `{ count }` |
| POST | `/me/notifications/:id/read` | the recipient | | `Notification` |
| POST | `/me/notifications/read-all` | signed in | | `{ updated }` |
| PUT | `/me/push-token` | signed in | `{ token }` (`pushTokenSchema`, an Expo push token) | 204 |
| DELETE | `/me/push-token` | signed in | | 204 |

- Newest first. `unread=true` keeps only the unread ones; `unread=false` or no value lists all. `type` may be repeated and keeps those kinds (`BOOKING`, `PAYMENT`, `PROMOTION`, `REVIEW`, `ALERT`, `SYSTEM`): for the FE tabs, "Đặt phòng" = `type=BOOKING&type=PAYMENT`; promotions and system notifications come with later phases. An unknown type returns `400 VALIDATION_ERROR`. `link` is the app path to open (`/account/bookings/<id>`, `/staff/bookings/<id>`, `/partner/bookings`); `null` when there is nothing to open.
- Written for the same person as each booking email, at the same moment (after the change, in the background): `title` is the email subject, `message` its first paragraph. `type` is `PAYMENT` for refund requests and decisions, `BOOKING` for the rest (confirmation, cancellation, change requests). The customer's link opens the booking, a staff member's the staff booking page, the owner's the partner bookings list.
- Someone else's notification returns `404 NOTIFICATION_NOT_FOUND`. Marking a read notification again is fine (no error).

### Push notifications on the phone (added 2026-11-30)

Every in-app notification is also **pushed to the phones** the account is signed in on, through the Expo push service (which forwards to Apple and Google). Nothing else changes: the notification is written first, the push follows in the background.

- **Register the phone** after signing in, and whenever Expo gives a new token: `PUT /me/push-token { token }` with the value of `Notifications.getExpoPushTokenAsync({ projectId })` (`ExponentPushToken[…]`; anything else answers `400 VALIDATION_ERROR`). The token is kept on **this signed-in session** (`auth_session.push_token`).
- **Signing out stops the pushes** to that phone, as does the session being revoked from `/auth/sessions` or `/auth/logout-all`: no call needed. `DELETE /me/push-token` is for a "notifications off" switch in the app.
- **One phone, one account**: a token belongs to the session that registered it last, so a phone that signs in to another account stops getting the first one's pushes.
- **What arrives**: title = the notification's `title`, body = its `message` (cut at 180 characters), `data` = `{ notificationId, type, link }`. On a tap, open `link` (the same app paths as the in-app list) and mark the notification read with `POST /me/notifications/:id/read`.
- A phone Expo reports as no longer registered (the app was removed) is forgotten.
- Every role gets them: customers, and staff or partners who use the app.

**Mobile set-up (Expo).** `expo-notifications` (plugin in `app.json`), a development build (Expo Go on iOS cannot receive pushes), the EAS `projectId` for `getExpoPushTokenAsync`, and on iOS the push key uploaded to EAS (`eas credentials`). Ask for the permission at a moment that makes sense (after the first booking, for example), not at launch. The server needs no key; `EXPO_ACCESS_TOKEN` is only for projects with "enhanced push security" turned on.

## Types

```jsonc
// HotelSearchResult
{ "id": "uuid", "name": "Sơn Trà Bay Resort & Spa", "city": "Đà Nẵng", "address": "…",
  "starRating": 5, "coverImageUrl": "https://…", "latitude": 16.1, "longitude": 108.27,
  "rating": 4.3,                          // visible reviews only; null with none
  "reviewCount": 118,
  "nights": 2, "fromTotal": 5600000,      // cheapest total for the stay and the requested rooms
  "freeCancellation": true }

// HotelListing
{ "hotel": { "id": "uuid", "name": "…", "description": "…", "address": "…", "city": "…", "country": "Vietnam",
             "latitude": 16.1, "longitude": 108.27, "starRating": 5, "phone": "…", "website": null,
             "checkInTime": "14:00", "checkOutTime": "12:00",
             "amenities": [ … ], "images": [ … ], "policies": { "cancellation": "…" },
             "cancellationPolicy": { "freeCancellationDays": 3, "feePercent": 50 } },
  "roomTypes": [ RoomTypeListing ] }

// RoomTypeListing
{ "roomType": { "id": "uuid", "name": "Deluxe River View", "description": "…", "maxOccupancy": 2,
                "areaSqm": 32, "beds": [ … ], "amenities": [ … ], "images": [ … ] },
  "offer": {                               // null without dates
    "available": 3,                        // rooms of this type free on every night
    "fitsGuests": true,
    "nightlyPrices": [ { "date": "2026-11-20", "price": 1800000 }, { "date": "2026-11-21", "price": 1800000 } ],
    "perRoomTotal": 3600000, "total": 3600000,   // total = perRoomTotal × rooms
    "freeCancellationUntil": "2026-11-17T07:00:00.000Z",   // null = no free cancellation
    "cancellationFeePercent": 50 } }

// BookingSummary
{ "id": "uuid", "code": "SR-261022-0842", "status": "CONFIRMED", "paymentStatus": "PAID",
  "hotel": { "id": "uuid", "name": "…", "city": "…", "coverImageUrl": "https://…" },
  "items": [                              // in room type name order
    { "roomType": { "id": "uuid", "name": "Deluxe" }, "rooms": 1, "subtotal": 3600000,
      "nightlyPrices": [ { "date": "2026-11-20", "price": 1800000 } ] }   // one room, fixed at booking time
  ],
  "roomType": { "id": "uuid", "name": "…" },   // deprecated: the first item, until the apps read items
  "checkIn": "2026-11-20", "checkOut": "2026-11-22", "nights": 2, "rooms": 1, "guests": 2,   // rooms: over every item
  "guestName": "Trần Thị B", "contactPhone": "0905123456",   // who is staying
  "bookedBy": { "name": "Nguyễn Văn A", "phone": null },     // the account that booked; differs when booked for someone
  "totalAmount": 3600000, "createdAt": "…" }

// Booking = BookingSummary +
{ "arrivalTime": "14:00", "specialRequests": null,
  "invoice": {
    "number": "SR-261022-0842",           // same as code
    "paymentMethod": "SEPAY",             // WALLET once paid from the wallet
    "subtotal": 4000000,                  // rooms + prepaid add-ons
    "addOnsTotal": 0,                     // prepaid add-ons inside subtotal, never discounted
    "promotion": { "kind": "PROMOTION", "name": "Giảm 5% tháng 11", "code": null, "amount": 200000 },  // null: none; taken off the rooms
    "voucher": { "kind": "VOUCHER", "name": "Giảm 10%", "code": "SUMMER10", "amount": 380000 },      // null: none; taken off what the promotion left
    "discount": { "kind": "VOUCHER", "name": "Giảm 5% tháng 11 + Giảm 10%", "code": "SUMMER10", "amount": 580000 },   // deprecated, for older app builds: one part, or both as one line; all three still shown once a cancellation gave the code back
    "points": null,                       // { "used": 5000, "amount": 500000 } when points were spent
    "tax": 0,                             // always 0 for now: prices include tax
    "total": 3420000,                     // subtotal − promotion − voucher − points + tax
    "frontDeskDue": 0,                    // front-desk add-ons, collected at check-out, not in total
    "currency": "VND" },
  "addOns": [],                           // BookingAddOn[], see api/add-ons.md
  "nightlyPrices": [ { "date": "2026-11-20", "price": 1800000 } ],   // deprecated: the first item's
  "cancellation": { "freeUntil": "…", "feePercent": 50 },
  "holdExpiresAt": null,                  // set while PENDING
  "paidAt": "…",
  "payment": null,                        // set while PENDING, see above
  "refund": null,                         // { "status": "REFUND_PENDING" | "REFUNDED" | …, "amount": 1800000 }
  "refundRejection": null,                // { "reason": "…", "at": "…" } when the hotel rejected the latest request
  "cancelReason": null, "cancelledAt": null,
  "assignedRooms": [ { "id": "uuid", "roomNumber": "501", "roomTypeId": "uuid" } ],   // rooms of the stay; [] for the customer before check-in
  "changeRequest": null,                  // phase 3: { "status": "PENDING", "changes": { "arrivalTime": "20:00" },
                                          //   "requestedAt": "…", "decidedAt": null, "reason": null }
  "timeline": [ { "at": "…", "event": "CREATED" }, { "at": "…", "event": "PAID" } ] }
// timeline events: CREATED, PAID, EXPIRED, CANCEL_REQUESTED, REFUND_FORWARDED, REFUND_APPROVED, REFUND_REJECTED, CANCELLED,
//   CHECKED_IN, COMPLETED, AUTO_CHECKED_OUT (checked out by the system), NO_SHOW, CHANGE_REQUESTED, CHANGE_ACCEPTED,
//   CHANGE_REJECTED (phase 3)

// RoomOptions (phase 3, staff)
{ "held": [ { "id": "uuid", "roomNumber": "501", "status": "AVAILABLE" } ],
  "available": [ { "id": "uuid", "roomNumber": "502", "status": "AVAILABLE" } ] }

// Notification (phase 3)
{ "id": "uuid", "type": "BOOKING", "title": "Xác nhận đặt phòng SR-261022-0842",
  "message": "…", "link": "/account/bookings/uuid", "isRead": false, "createdAt": "…" }
// type: BOOKING · PAYMENT · REVIEW · PROMOTION · ALERT · SYSTEM

// CancellationQuote
{ "freeUntil": "…", "feePercent": 50, "paid": 3600000, "fee": 1800000, "refund": 1800000,
  "needsApproval": true }                 // false when refund = 0 (cancelled at once)

// BookingVoucher
{ "code": "SR-261022-0842", "hotelName": "…", "items": [ { "roomTypeName": "Deluxe", "rooms": 1 } ],
  "roomTypeName": "…",                    // deprecated: the first item
  "checkIn": "…", "checkOut": "…",
  "rooms": 1, "guests": 2, "guestName": "…", "amountPaid": 3600000, "qrToken": "…" }
```

`status`: `PENDING` (held, waiting for payment) · `CONFIRMED` · `CHECKED_IN` · `COMPLETED` · `CANCELLED` · `EXPIRED` · `NO_SHOW`. `paymentStatus` (the invoice): `UNPAID` · `PAID` · `REFUND_PENDING` · `PARTIALLY_REFUNDED` · `REFUNDED` · `FAILED`.

## Common error codes

`HOTEL_NOT_FOUND`, `ROOM_TYPE_NOT_FOUND`, `ROOM_SOLD_OUT`, `UNPAID_BOOKINGS_LIMIT`, `TOO_MANY_EXPIRED_HOLDS`, `BOOKING_PRICE_CHANGED`, `BOOKING_NOT_FOUND`, `BOOKING_STATUS_CONFLICT`, `CANCELLATION_NOT_ALLOWED`, `VALIDATION_ERROR` (dates, guests, rooms). Meanings: [api-guide.md §4.3](../api-guide.md#43-error-codes).
