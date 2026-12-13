# Customer wallet and preferences (phase 4)

The money a customer holds on StayReco, and the preferences they save. Decisions are in [phase-4-loyalty-promotions.md](../phases/phase-4-loyalty-promotions.md); the money model is [money-rules.md §5](../money-rules.md). Rules for every API: [../api-guide.md](../api-guide.md).

Status: `BE Done` — merged into `develop`, FE can integrate.

## Where the money comes from

A customer wallet is filled by **refunds**, by **top-ups for a booking** (W4) and by **free top-ups** (2026-12-09). When a hotel approves a cancellation refund, the money moves from the hotel wallet's pending balance to the customer wallet's available balance ([money-rules.md §7.2](../money-rules.md)) — it is not transferred back to a bank account.

A customer can top up in two ways:

- **to pay a booking** (W4, 2026-11-30): when the balance is short of a booking waiting for payment, the customer transfers the **shortfall** with the booking code, and the wallet then pays the whole booking. See [Topping up a short wallet](#topping-up-a-short-wallet);
- **any amount, any time** (2026-12-09), from the wallet screen, with the customer's own content `NAP…`. See [Topping up any amount](#topping-up-any-amount).

**The wallet is never withdrawn** to a bank account (decision 2026-12-09): the money pays bookings only.

The wallet is created on its first movement, so a customer who has never been refunded reads a balance of 0, not a 404.

## Paying with it is all or nothing

**Decision W1.** The balance either covers the **whole** booking, or the booking is paid by transfer. There is no part payment.

The reason is the SePay flow: a transfer is matched against the booking code **and exactly its amount** ([money-rules.md §4](../money-rules.md)). Part payment would make that amount depend on a balance held at booking time, which brings three failures that are easy to hit and hard to recover from — one balance paying two bookings opened in two tabs, a hold expiring without the held money being returned, and a transfer landing after the booking is already gone.

A wallet that is short is not split between two payments: it is **filled first** (W4), then pays the whole booking, so W1 still holds.

## Topping up a short wallet

**Decision W4 (2026-11-30).** For a customer whose balance is above 0 but below the booking, `Booking.payment.walletTopUp` shows the way out:

```jsonc
"payment": {
  "amount": 2000000,                       // the whole booking: transfer this, or…
  "transferContent": "SR-261130-0842",
  "qrImageUrl": "https://…amount=2000000…",
  "walletTopUp": {                         // …only the shortfall; null when the wallet is empty or already covers it
    "walletBalance": 500000,
    "amount": 1500000,                     // total − balance
    "qrImageUrl": "https://…amount=1500000…"   // same account, same content
  }
}
```

What happens when SePay reports a transfer with the booking code **below** the total:

1. The amount is credited to the customer's wallet as `TOPUP` (key `sepay:<transaction>`, so a resent notification credits it once).
2. If the booking is still `PENDING` and the wallet now covers the **whole** total, the wallet pays it in the same transaction, exactly like `pay-with-wallet`: `CONFIRMED`, invoice `PAID` with method `WALLET`, the confirmation email.
3. If the wallet is still short, the booking stays `PENDING` and the customer gets a notification (and an email) with the balance and what is still missing; another transfer of the rest finishes it.
4. If the booking is no longer waiting (the hold expired, it was cancelled), the money **stays in the wallet** for another booking, and the customer is told.

A transfer of exactly the total pays the booking as before; one **above** the total is still left for manual handling. The hotel never sees `walletTopUp` (always null on its side). For testing, `POST /dev/bookings/:id/simulate-payment?amount=1500000` simulates such a transfer.

**What the payment screen should say** (web and mobile): when `walletTopUp` is set, offer the two choices plainly — "Chuyển toàn bộ X" or "Dùng ví (Y) + nạp thêm Z" — and for the second, number the steps: 1. chuyển Z với nội dung `SR-…`; 2. hệ thống cộng Z vào ví; 3. ví đủ thì tự thanh toán trọn đơn. Poll the booking as for a transfer: it turns `CONFIRMED` by itself.

## Topping up any amount

**Decision 2026-12-09.** The wallet screen asks for an amount and shows where to transfer:

```jsonc
// POST /me/wallet/top-up   { "amount": 500000 }   whole dong, 10,000 – 50,000,000
// → WalletTopUp
{ "method": "SEPAY",
  "bankName": "…", "accountNumber": "…", "accountName": "…",
  "amount": 500000,                       // only fills the QR
  "transferContent": "NAP1A2B3C4D5E6F",   // NAP + 12 characters of the account: the same every time
  "qrImageUrl": "https://qr.sepay.vn/img?…amount=500000&des=NAP1A2B3C4D5E6F" }
```

- Nothing is stored and nothing expires: the content belongs to the customer, so the screen can show it again at any time.
- When SePay reports a transfer with that content (and no booking code), the wallet is credited **what actually arrived**, even if the customer changed the amount in the banking app (`TOPUP`, no booking, key `sepay:<transaction>`, so a resent notification credits it once).
- The customer gets a notification (type `PAYMENT`, link `/account/wallet`) and an email "Đã nạp X ₫ vào ví StayReco".
- A content that names no live customer (a typo, a deleted account) is kept for the team to refund by hand.
- `400 VALIDATION_ERROR`: `amount` missing, not a whole number, or outside 10,000–50,000,000. Only customers may call it.

**What the screen should say** (web and mobile), **before** the QR: "Tiền nạp vào ví chỉ dùng để thanh toán đơn đặt phòng trên StayReco và **không rút được** về tài khoản ngân hàng." Then the QR, the account and the content with a copy button ("Nhập đúng nội dung `NAP…` để tiền vào đúng ví"). There is no "I have paid" button: poll `GET /me/wallet` (or wait for the notification) until the balance grows.

For testing, `POST /dev/wallet/simulate-top-up` `{ "amount": 500000 }` credits the wallet as such a transfer would (only with `PAYMENT_SIMULATOR=true` outside production) and answers the wallet.

## What does *not* change

The hotel is credited **exactly as a transfer would credit it**: the full booking amount into its **pending** balance (BR-22). Commission at check-out, settlement after the holding period and refunds all work on a wallet-paid booking unchanged.

Only where the money came from differs, and the invoice records that as `paymentMethod: "WALLET"`.

## Endpoints

| Method | Path | Access | Body / Query | Response |
|---|---|---|---|---|
| GET | `/me/wallet` | customer | | `CustomerWallet` |
| GET | `/me/wallet/transactions` | customer | `?type=&from=&to=&page=&pageSize=` | `WalletTransaction[]` + `meta` |
| POST | `/me/wallet/top-up` | customer | `{ amount }` | `WalletTopUp` |
| POST | `/bookings/:id/pay-with-wallet` | the customer who booked | | 204 |
| GET | `/me/preferences` | customer | | `Preferences` |
| PUT | `/me/preferences` | customer | `updatePreferencesSchema` | `Preferences` |

The transaction list uses the same `WalletTransaction` shape and the same filters as the hotel wallet ([partner.md](./partner.md#wallet)): `type` may be repeated, `from` / `to` are Vietnam dates and both inclusive.

## Paying a booking

```
POST /bookings/:id/pay-with-wallet   →  204, nothing to read back
```

The booking is confirmed at once: no transfer, no 15-minute wait, and the confirmation email goes out as usual. The nights stop being held and become booked.

| Answer | When |
|---|---|
| `204` | Paid; reload the booking to show it confirmed |
| `409 WALLET_INSUFFICIENT` | The balance does not cover the booking; `details` carries `balance` and `total` so the screen can show the shortfall and offer a transfer |
| `409 BOOKING_STATUS_CONFLICT` | The booking is not waiting for payment any more (already paid, expired, cancelled) |
| `404 BOOKING_NOT_FOUND` | Not the caller's booking |

Nothing moves on a refusal: the balance and the booking are left exactly as they were.

Two payments racing cannot both spend the same money — the debit is conditional on the balance still covering the booking, inside the same transaction that confirms it.

```jsonc
// CustomerWallet
{ "balanceAvailable": 2000000,   // what a booking can be paid from
  "balancePending": 0,           // always 0 for a customer today
  "currency": "VND",
  "updatedAt": "…" }             // null for a wallet that has never moved
```

## Preferences

Free-form key-value pairs stored in `customer_preference`, for the screens that ask and for the recommender of [phase 5](../phases/phase-5-ai-marketing.md) to read. **The backend does not interpret the keys**: the FE and the recommender agree on their names, so a new preference needs no migration and no backend change.

```jsonc
// PUT /me/preferences
{ "preferences": { "city": "Đà Nẵng", "budget": "2000000", "beds": null } }

// → Preferences (the whole set afterwards)
{ "preferences": { "city": "Đà Nẵng", "budget": "2000000" } }
```

A `PUT` writes the keys it is given, **removes** the ones set to `null`, and **leaves the rest alone**, so a screen can save the one field it owns without reading the others first. At most 100 keys per call; a key is at most 100 characters and a value 2,000. An empty set is `400 VALIDATION_ERROR`.

**Travel preferences, all or none** (plan "Sở thích du lịch và gợi ý", Q1/Q3). A call that touches `preferredCities`, `favouriteCity`, `travelStyles`, `budgetPerNight` or `budgetMin` is checked as the set would be once saved: a destination (`preferredCities`, else `favouriteCity`), a travel style and `budgetPerNight` (top of the price range) must be all there or all absent, and `budgetMin` (its bottom) must sit below `budgetPerNight`. Otherwise `400 VALIDATION_ERROR` and nothing is saved, with `details[].field` `preferences.preferredCities`, `preferences.travelStyles`, `preferences.budgetPerNight` (`required with the other travel preferences`) or `preferences.budgetMin` (`must be below budgetPerNight`). Clearing all of them at once is allowed. Other keys are not checked, and an older account with only some of them keeps them until it touches one.

## Common error codes

| Code | Status | When |
|---|---|---|
| `WALLET_INSUFFICIENT` | 409 | The balance does not cover the whole booking |
| `BOOKING_STATUS_CONFLICT` | 409 | The booking is no longer waiting for payment |
| `BOOKING_NOT_FOUND` | 404 | The booking doesn't exist or belongs to someone else |

## No withdrawal

**Decision 2026-12-09.** The customer wallet is never paid out to a bank account: the balance can be spent on a stay but not taken out. Say so on the wallet screen and before every top-up.
