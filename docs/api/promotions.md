# Promotions, vouchers and discounts (phase 4)

How money comes off a stay before it is paid (BR-06). Decisions are in [phase-4-loyalty-promotions.md](../phases/phase-4-loyalty-promotions.md); the amounts themselves follow [money-rules.md §2.1](../money-rules.md). Rules for every API: [../api-guide.md](../api-guide.md).

Status: `BE Done` — merged into `develop`, FE can integrate.

## The two kinds of discount

| | **Promotion** (campaign) | **Voucher** (personal code) |
|---|---|---|
| Who gets it | Everyone booking that hotel | The one customer it was issued to |
| How it is used | Applies by itself, nothing typed | The customer types the code |
| Belongs to | One hotel, or the whole platform (`hotelId: null`) | A campaign, plus one customer |
| Limits | `minBookingAmount`, `maxUses`, `validFrom`/`validTo`, `isActive` | its campaign's limits, plus `maxDiscount` and `expiresAt` |

**They stack, in this order** (decided 2026-12-03, [money-rules.md §2.1](../money-rules.md)): the best promotion that applies by itself comes off the rooms, then the code the customer typed comes off **what the promotion left**, then the loyalty points. So the price a guest saw on the hotel page is the one a code then lowers. At most one promotion (the one that saves most) and one code. The code's `minBookingAmount` is checked against the rooms less the promotion, and a StayReco code's 8 % cap is taken of that too. Before 2026-12-03 a booking took one or the other, whichever saved more; those bookings keep what they were given.

**A code-only campaign never applies by itself** (`requiresCode: true`). Once a hotel hands out personal codes under a campaign it is addressing chosen customers; applying it to everyone as well would make those codes pointless. Issuing a voucher sets `requiresCode`, and the owner may set it when the campaign is created, so a campaign meant for codes is never automatic, not even before its first code goes out. Setting it back to `false` makes the campaign apply to everyone again; the codes already issued still work.

**A change is checked against the campaign it changes.** `PATCH` sends only the fields it changes, so `{ "discountValue": 500 }` on a `PERCENTAGE` campaign, or a `validTo` before the stored `validFrom`, is `400 VALIDATION_ERROR` even though each field is fine on its own.

**A voucher's `expiresAt` is its last day, inclusive, in Vietnam**, the same as a campaign's `validTo`. Sending `"2026-12-31"` stores `2026-12-31T16:59:59.999Z` (23:59:59.999 in Vietnam), so the code works all day on the 31st and a screen showing it in Vietnam time still shows the 31st.

Loyalty points are a third, separate subtraction and come with their own branch.

## Endpoints

| Method | Path | Access | Body / Query | Response |
|---|---|---|---|---|
| GET | `/hotels/:hotelId/promotions` | member | `?active=&page=&pageSize=` | `Promotion[]` + `meta` |
| POST | `/hotels/:hotelId/promotions` | owner | `createPromotionSchema` | `Promotion` (201) |
| PATCH | `/promotions/:id` | owner | `updatePromotionSchema` | `Promotion` |
| DELETE | `/promotions/:id` | owner | | `Promotion` |
| POST | `/promotions/:id/vouchers` | owner | `issueVouchersSchema` | `Voucher[]` (201) |
| GET | `/me/vouchers` | customer | `?active=&page=&pageSize=` | `Voucher[]` + `meta` |
| POST | `/bookings/discount-quote` | customer | `discountQuoteSchema` | `DiscountQuote` (200) |
| POST | `/bookings` | customer | `createBookingSchema` + `code` | `Booking` (201) |

`DELETE /promotions/:id` switches the campaign off (`isActive: false`). A campaign is **never deleted**: bookings point at it, and the discounts already given have to stay readable.

## Booking with a discount

1. The customer picks a stay. The FE calls `POST /bookings/discount-quote` with the stay **exactly as it will send it to `POST /bookings`**: `items` (room types of one hotel, within `GET /booking-limits`: by default 1–5 types, 8 rooms), or the older `roomTypeId` with `rooms`, never both. Add the `code` if one was typed. The quote prices every room of every room type, so its `expectedTotal` is the one the booking accepts.
2. The quote answers `subtotal`, the `promotion` and the `voucher` that apply (each null when there is none), the `points`, and `expectedTotal`. `discount` is kept for app builds made before stacking: one part as it is, or both as one line (both names, the voucher code, the sum). New screens read `promotion` and `voucher`.
3. The FE sends `POST /bookings` with that **`expectedTotal`** and the same `code`. The backend prices the stay again and refuses with `409 BOOKING_PRICE_CHANGED` if the result differs — the same check phase 2 already did, now over the discounted total.

```jsonc
// POST /bookings/discount-quote
{ "items": [ { "roomTypeId": "…", "rooms": 1 } ],
  "checkIn": "2026-11-20", "checkOut": "2026-11-22",
  "code": "KHUYENMAI1" }                // code optional

// → DiscountQuote (the hotel runs 10 % by itself, the code is 30 %)
{ "subtotal": 2000000,
  "promotion": { "kind": "PROMOTION", "promotionId": "…", "voucherId": null,
                 "name": "Giảm 10% tháng 11", "code": null,
                 "amount": 200000 },     // 10 % of 2,000,000
  "voucher": { "kind": "VOUCHER", "promotionId": "…", "voucherId": "…",
               "name": "Giảm 30% cuối năm", "code": "KHUYENMAI1",
               "amount": 540000 },       // 30 % of the 1,800,000 left
  "discount": { "kind": "VOUCHER", "promotionId": "…", "voucherId": "…",
                "name": "Giảm 10% tháng 11 + Giảm 30% cuối năm",
                "code": "KHUYENMAI1", "amount": 740000 },  // deprecated: the sum
  "points": null,
  "addOnsTotal": 0,
  "expectedTotal": 1260000 }             // send this to POST /bookings
```

The quote **holds nothing and spends nothing**. The code is only spent when the booking is created.

A code that cannot be used answers an error rather than quietly leaving it out: a customer who typed a code should be told why it did not work instead of watching the total stay the same.

The booking keeps both: `booking.promotion_id` is the promotion (the voucher's campaign when no promotion applied), `voucher_id` the code, `invoice.discount_amount` the sum with the points, and the `BOOKING_DISCOUNT_APPLIED` audit row, written in the booking's transaction, what each part took and StayReco's share. The booking's `invoice` shows `promotion` and `voucher` apart, with the same deprecated `discount`.

## When a code comes back

A voucher is marked used when the booking is created, and `currentUses` goes up on its campaign and on the promotion that applied. The code is given back, and both counters lowered, wherever the stay never happens:

- the 15-minute hold expired unpaid (the booking became `EXPIRED`);
- the customer cancelled and there was nothing to refund;
- the hotel approved a refund and the booking became `CANCELLED`.

Releasing also clears `voucherId` and `promotionId` from that booking, because the voucher column is unique and a dead booking holding the code would stop the customer spending it again. What the booking was charged stays on its invoice (`subtotal`, `discountAmount`) and in the audit log, and the booking's `invoice` still shows both parts.

## Types

```jsonc
// Promotion
{ "id": "…", "hotelId": "…",             // null = a platform-wide campaign
  "name": "Giảm 10% tháng 11", "description": null,
  "discountType": "PERCENTAGE",          // or FIXED_AMOUNT
  "discountValue": 10,                   // percent, or dong
  "minBookingAmount": null,              // the stay total must reach this
  "maxUses": 100, "currentUses": 12,
  "validFrom": "2026-11-01", "validTo": "2026-11-30",
  "isActive": true,
  "usable": true,                        // computed: on, in date, uses left
  "createdAt": "…" }

// Voucher
{ "id": "…", "code": "KHUYENMAI1", "promotionId": "…",
  "promotionName": "Giảm 30% cuối năm", "hotelId": "…",
  "discountType": "PERCENTAGE", "discountValue": 30,
  "maxDiscount": 500000,                 // caps a percentage, in dong; null = uncapped
  "minBookingAmount": null,
  "usedAt": null, "expiresAt": "…",
  "usable": true,                        // not spent, not expired, campaign still running
  "createdAt": "…" }
```

Codes are 10 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` — no lowercase, and no `0`/`O` or `1`/`I`, so a code can be read out over the phone. Codes are matched case-insensitively.

## Amounts

Everything follows [money-rules.md](../money-rules.md): a promotion's percentage is taken of the rooms, a code's of the rooms less the promotion, and then capped by `maxDiscount`; a discount never exceeds what it is taken from, so a stay can reach 0 but never goes below it (a code with nothing left to take off answers `VOUCHER_NOT_APPLICABLE`); amounts are rounded half up to **whole dong** (BR-29) so SePay can match the transfer exactly. The backend computes all of it — the FE only displays what it is told.

A `PERCENTAGE` over 100 is refused when the campaign is saved (`400 VALIDATION_ERROR`).

## Common error codes

| Code | Status | When |
|---|---|---|
| `VOUCHER_NOT_FOUND` | 404 | Unknown code, or one belonging to another customer |
| `VOUCHER_ALREADY_USED` | 409 | Already spent on another booking |
| `VOUCHER_EXPIRED` | 409 | Past its expiry, or its campaign stopped running |
| `VOUCHER_NOT_APPLICABLE` | 409 | Another hotel, the stay less the promotion is below the code's minimum, or the promotion left nothing to take off |
| `PROMOTION_NOT_FOUND` | 404 | Unknown campaign, or one of another hotel |
| `PROMOTION_NOT_ACTIVE` | 409 | Issuing codes under a campaign that is off, out of date or out of uses |
| `BOOKING_PRICE_CHANGED` | 409 | `expectedTotal` no longer matches, including when a discount ran out between the quote and the booking |

Someone else's code answers `VOUCHER_NOT_FOUND`, not `FORBIDDEN`, so codes cannot be probed.

## Still open

- Platform-wide campaigns (`hotelId: null`) are read and applied, but no endpoint creates one yet; that belongs with the admin screens of [phase 6](../phases/phase-6-reporting-admin.md).
