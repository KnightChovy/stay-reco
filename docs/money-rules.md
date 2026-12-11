# Money rules: prices, payment, cancellation and refunds

The rules every part of StayReco follows for **money**: room prices, holds, SePay payment, wallets, commission, cancellation and refunds. BE, FE and the report writers use this page as the single reference; the endpoints that apply these rules are in [api/customer.md](./api/customer.md) and [api/partner.md](./api/partner.md).

Sources: the SRS business rules (Report 3, section 5.1, BR-01 to BR-29), the presentation slide "08. Cancellation And Refund", and the team decisions of 2026-10-22. Where this page differs from the SRS, section 8 lists it so the report can be updated. When a rule changes, update this page in the same PR and add a row to the changelog at the end.

## 1. Summary

| Topic | Rule | Source |
|---|---|---|
| Displayed price | Final price, VAT and service fee included, paid in full when booking, never changed afterwards | BR-05, BR-09 |
| Rounding | Nightly prices, and so booking totals, in whole dong (rounded half up), because bank transfers carry no decimals; other amounts VND with at most 2 decimals, rounded half up once; every amount is computed by the backend | BR-29 |
| Availability | Counted per night: from the check-in date up to the night before check-out | BR-02 |
| Hold | 15 minutes to pay; then the rooms are released and the booking expires | BR-03 |
| Confirmation | Only when SePay reports a transfer matching the booking; no screen marks a booking as paid by hand | BR-04 |
| Cancellation policy | The policy in force when booking, fixed on the booking | BR-07 |
| Refund amount | Paid − cancellation fee − already refunded, never more than paid | BR-08 |
| Refund approver | The partner (hotel owner), after staff with the Refund permission check it | Slide 08 |
| Refund destination | The customer's StayReco wallet | Slide 08 |
| Disputes | The customer reports a hotel's fault (no room, wrong no-show, refused refund); the money is held, StayReco decides and refunds from the hotel wallet | Decision 2026-11-28 (§7.4) |
| No room for the guest | Locking a room moves its booked nights to free rooms of its type; free upgrade at check-in; otherwise the hotel cancels, refunds everything and still pays the commission | Decision 2026-12-06 (§7.5) |
| Commission | Rate at booking time, default 8%, admin can set 8–15%, VAT included; charged on stays, no-shows, the cancellation fee a hotel keeps and a cancellation by the hotel for no room; a platform discount (at most 8 % of the rooms) is paid out of it | BR-13, decisions 2026-11-22, 2026-12-02 and 2026-12-06 |
| Hotel share on payment | The **full** amount goes to the hotel wallet's pending balance; the commission is taken at check-out | BR-22, team decision |
| Platform revenue | Kept in the **platform wallet**; the sum of all wallets reconciles with the platform's bank account | Team decision |
| Late check-out fee | Set by each hotel (none by default); a percent of the last night's price; paid at the front desk, outside StayReco's wallets and commission | Team decision (L1–L8) |

## 2. Room prices

### 2.1 Final price

Final price of a booking = sum of the nightly prices (from the pricing rules) − promotion − voucher − value of loyalty points used (BR-05, BR-06), each taken off what the one before it left. It is never below 0, includes VAT and the service fee, is paid in full when booking and does not change afterwards.

Phase 2 has no promotions, vouchers or points (phase 4), so the final price = sum of the nightly prices × number of rooms, added up over the room types of the booking (a booking holds 1–5 room types of one hotel since 2026-11-09).
Promotions and vouchers are built (phase 4). **They stack** (decided 2026-12-03): the best promotion that applies by itself comes off the rooms (sum of the nightly prices × number of rooms); the voucher the customer typed comes off **what the promotion left**, and its `minBookingAmount` is checked against that; the points come last. At most one promotion (the one that saves most) and one voucher. A code-only campaign (`requires_code`, set when it issues personal codes) never applies to everyone. Each discount is capped by the voucher's `maxDiscount`, never exceeds what it is taken from (a stay may reach 0 but never below; a code with nothing left to take off is refused), and is rounded half up to whole dong. Bookings made before 2026-12-03 took one discount, the promotion **or** the voucher, whichever saved more, and keep it. Loyalty points are the third subtraction and are built too (BR-11): one platform-wide programme, points earned at check-out on what the stay was **actually paid**, and spent at the programme's point value. They stack on top of the discount, are capped at what the stay still owes, and points beyond that stay on the balance. A hotel may set its own rules on top (decisions L8–L11, 2026-11-16): an earning rate (the platform rate for now; up to 3× once M4 settles who pays for bonus points, §9), whether it takes points at all, and the most points may pay as a share (1–100 %) of the stay after the discount, rounded down to whole dong; the value of a point is the platform's everywhere. See [api/promotions.md](./api/promotions.md) and [api/loyalty.md](./api/loyalty.md).

**Platform campaigns** (`hotel_id` null, decided 2026-11-22): a discount the platform gives, such as the welcome voucher a customer earns by finishing onboarding ([design/onboarding-welcome-voucher.md](./design/onboarding-welcome-voucher.md)), takes off **at most 8 % of the room subtotal** (less the hotel's promotion when one applied), the lowest commission rate (BR-13), whether it is a percentage or a fixed amount, and is always code-only. **The platform pays for it out of its commission** (§5.4), so the hotel nets exactly what it would have without it. The welcome voucher defaults to 5 %, at most 200,000 ₫, on a stay of at least 500,000 ₫, valid 30 days (environment settings, the percent at most 8).

### 2.2 Pricing rules

Each room type has exactly one **base price** and may have adjustment rules, modelled on how Booking.com and Traveloka price rooms (seasonal rates, early-booker and last-minute deals) and on SRS UC64.

| Rule type | Applies when | Example |
|---|---|---|
| **Base** (`BASE`) | Always; used when no other rule matches | 2,800,000 ₫ per night |
| **Season** (`SEASON`) | The night falls in a date range, optionally on given weekdays | Tết: set 4,500,000 ₫; Saturdays: +15% |
| **Early bird** (`EARLY_BIRD`) | The booking is made at least N days before check-in | Booked ≥ 30 days ahead: −10% |
| **Last minute** (`LAST_MINUTE`) | The booking is made at most N days before check-in | Booked ≤ 3 days ahead: −200,000 ₫ |

A rule's adjustment is one of: **set a new price** (a fixed amount per night), **add or subtract an amount** (± VND), or **add or subtract a percentage** (± %, of the base price). Each rule has a **priority** (integer, default 0) and can be switched on or off.

### 2.3 Price of one night

1. Take the room type's base price.
2. Find the active rules that match **that night** (date range, weekday) and the **days booked ahead** = days from today to the check-in date, counted in Asia/Ho_Chi_Minh.
3. Apply **one rule only**: the one with the highest priority; on a tie, the newest. Rules never stack (SRS 3.12.1).
4. Round half up to **whole dong** (BR-29, applied to whole dong because a bank transfer has no decimals and SePay must match the amount exactly). A base price with decimals is rounded the same way. A night is never free: a rule whose result would be 0 or less is refused when it is saved, and if the base price is lowered later so that a saved rule would give 0 or less, that rule is skipped for the night and the next matching rule (or the base price) applies.

Example. Base price 2,000,000 ₫. Rule A: Saturdays +15%, priority 1. Rule B: booked ≥ 30 days ahead −10%, priority 2. A customer books 40 days ahead for Friday and Saturday nights:

- Friday: only B matches → 2,000,000 − 10% = 1,800,000 ₫.
- Saturday: A and B match, B has the higher priority → 1,800,000 ₫ (A is not added).
- Total for one room: 3,600,000 ₫.

The partner's pricing screen has a **preview**: pick a room type and a date, and the system returns the final price and the rule it used.

### 2.4 Price changes while the customer books

When the customer clicks "Continue to payment", the backend prices the stay again. If the total differs from what the customer saw, it answers MSG13 and the customer confirms the new total. Once the rooms are held, the price is fixed on the booking and never changes, even if the partner edits the rules later (BR-09).

## 3. Availability and holds

- Availability is per night. A room type is available for a stay when enough physical rooms of the type are not held, booked or closed on **every night** of the stay (BR-02). Rooms locked for maintenance (`MAINTENANCE`) do not count until the partner unlocks them; `OCCUPIED` and `CLEANING` describe today only and do not reduce future dates (BR-27).
- The partner can close dates or reduce the rooms on sale per day (UC63), but never below the rooms already booked.
- When the customer confirms, the system holds enough rooms for every night for **15 minutes** (BR-03). Two customers cannot hold the same room for the same night (the database rejects it).
- A job runs **every minute** to release expired holds; unpaid bookings become **expired** (SRS 3.5.4).
- Staff assign the actual room at check-in; the rooms held at booking only guarantee capacity (BR-10).

## 4. Payment through SePay

- Every booking has a **booking code** `SR-YYMMDD-XXXX` (for example SR-261022-0842), which is also the transfer content.
- The payment page shows the VietQR code of the platform's bank account with the amount and the transfer content; the customer pays with a banking app.
- SePay calls the StayReco webhook for every incoming transfer. The backend checks the API key, then matches the **booking code in the content** and the **exact amount**:
  - match while the booking is still `PENDING` → the booking is confirmed, a confirmation email is sent, an e-voucher QR is created. A transfer that arrives just after the 15 minutes but before the expiry job has run (at most about a minute) still counts;
  - a repeated notification for the same transaction → ignored; a booking is never confirmed twice;
  - **less** than the total, with the booking code → a **wallet top-up** (decision W4, 2026-11-30): the amount is credited to the customer's wallet (`TOPUP`). If the booking is still `PENDING` and the wallet now covers the whole total, the wallet pays it in full in the same step, exactly as "pay from wallet" would (§5.2), and the booking is confirmed. Otherwise the customer is told the balance and the shortfall, and may transfer the rest with the same code. A top-up that arrives after the booking expired or was cancelled stays in the wallet for another booking, and the customer is told;
  - no booking code but the customer's **top-up content** `NAP` + 12 characters of the account (decision 2026-12-09) → a **free wallet top-up**: whatever arrived is credited to that customer's wallet (`TOPUP`, no booking), and the customer gets a notification and an email. A booking code in the same content wins;
  - no booking code and no top-up content, **more** than the total, no matching booking, or a top-up content that names no single live customer → not confirmed; logged for manual checking (SRS 3.5.5);
  - the full amount arriving after the booking expired → logged and refunded to the customer (SRS 3.5.4).
- The payment page of a customer whose wallet holds part of the total shows that choice: transfer the whole total, or transfer only the **shortfall** (total − balance) with the same booking code and let the wallet pay the whole booking (`payment.walletTopUp`). For a booking there is no separate top-up code.
- **Free top-up** (decision 2026-12-09): the wallet screen asks for an amount from 10,000 to 50,000,000 ₫ and shows the VietQR with the customer's own content `NAP…` (the same every time, derived from the account id, nothing stored). The amount only fills the QR: the wallet is credited what actually arrives. The money pays bookings (§5.2) and is **never withdrawn** to a bank account, which the screen says before the customer transfers.
- While waiting, the payment page shows MSG15; success shows MSG17 and opens the booking voucher; an expired hold shows the expired state.

## 5. Money flow and wallets

### 5.1 Model (lecturer feedback)

There is **no** payment-transaction table and no refund-request table.

- The **payment state** of a booking is its invoice's status: unpaid (`UNPAID`), paid (`PAID`), refund pending (`REFUND_PENDING`), partially refunded (`PARTIALLY_REFUNDED`), refunded (`REFUNDED`), failed (`FAILED`).
- **Every real money movement** is one wallet transaction (`wallet_transaction`): booking payment, commission, payout, refund, top-up, adjustment. Amounts are signed: positive credits the wallet, negative debits it. Each transaction has an idempotency key, so a retried webhook or refund writes one row only.
- A **wallet** belongs to a hotel, a customer, or **the platform** (exactly one platform wallet) and has a pending, an available and a reserved balance. Hotel and customer wallets are created on their first movement. Each transaction records the wallet's available plus pending balance after it (`balance_after`).
- The real money sits in the platform's bank account (received through SePay); wallets record each party's share.

### 5.2 Event by event

| Event | Booking | Invoice | Wallet transactions |
|---|---|---|---|
| Customer holds rooms | `PENDING` | `UNPAID` | none |
| SePay reports a matching transfer | `CONFIRMED` | `PAID`, with the SePay transaction id and payment time | booking payment into the hotel wallet's **pending** balance (BR-22) |
| Customer pays from their wallet (W1) | `CONFIRMED` | `PAID`, method `WALLET` | customer wallet available −total; booking payment into the hotel wallet's **pending** balance, as a transfer would |
| SePay reports a transfer with a customer's top-up content `NAP…` (free top-up) | none | none | customer wallet available +amount received (`TOPUP`, key `sepay:<transaction>`, no booking) |
| SePay reports a transfer **below** the total (W4) | stays `PENDING`; `CONFIRMED` once the wallet covers the total | `UNPAID`; then `PAID`, method `WALLET` | customer wallet available +amount (`TOPUP`, key `sepay:<transaction>`); once it covers the total, the row above in the same step |
| 15 minutes without payment | `EXPIRED` | `FAILED` | none (rooms released) |
| Customer cancels, nothing to refund | `CANCELLED` | stays `PAID` | commission on the fee as a pair, as at check-out (§5.4); rooms released; the hotel keeps the rest, settled after the holding period |
| Customer cancels, money to refund | stays `CONFIRMED` | `REFUND_PENDING` | none (waiting for the decision, section 7) |
| Partner approves the refund | `CANCELLED` | `REFUNDED` or `PARTIALLY_REFUNDED` | hotel wallet debited, customer wallet credited (rooms released); after a partial refund, commission on the fee kept (§5.4) |
| Partner rejects the refund | stays `CONFIRMED` | back to `PAID` | none |
| The hotel has no room for the guest and cancels (§7.5) | `CANCELLED` | `REFUNDED` | hotel wallet pending −payment, customer wallet available +payment (rooms released); commission as at check-out, from the hotel wallet's **available** balance |
| Staff check the guest in | `CHECKED_IN` | unchanged | none |
| Staff check the guest out (also early), or the system at 00:00 of the second day after the check-out date when nobody did | `COMPLETED` | unchanged | commission as a pair: hotel wallet **pending** −commission, **platform wallet available** +commission (BR-13); leaving early refunds nothing (BR-09); a late check-out fee is only recorded, paid at the front desk (§5.5) |
| Guest never arrives (staff from the day after check-in, or the job at the check-out time) | `NO_SHOW` | unchanged | the hotel keeps the payment (BR-20); commission as at check-out |
| Holding period over (`WALLET_HOLD_DAYS` after check-out / no-show, or after a cancellation that left the hotel a fee; default 1 day) | unchanged | unchanged | settlement as a pair on the hotel wallet: pending −net, available +net, net = payment − commission − refund (BR-22) |

### 5.3 Platform wallet

StayReco's own money is tracked like a party of its own, so revenue is managed precisely:

- On payment the hotel wallet gets the **full** amount in its pending balance. The platform takes nothing yet, so a refund before check-out only moves money between the hotel and the customer.
- At check-out, at a no-show, or at a cancellation that leaves the hotel a fee, the commission moves as a pair of transactions: hotel wallet pending −commission, platform wallet available +commission. A cancellation by the hotel for no room (§7.5) pays it from the hotel wallet's available balance, since nothing of the booking is left in pending.
- Costs or compensations the platform bears (goodwill credits to a customer, bank fees) are debited from the platform wallet. A platform-funded discount is not a debit: it is taken out of the commission of the booking that used it (§5.4), so the platform wallet simply receives less.
- Platform revenue for a period = the platform wallet's commission transactions minus its debits; its balance is always at hand.
- Reconciliation: money in the platform's bank account = money received through SePay for bookings + wallet top-ups (W4 and free top-ups) − withdrawals paid = sum of all wallet balances (hotels, customers, platform), each counted as **available + pending + reserved** (an amount waiting to be paid out is still in the bank). SePay transfers that confirmed nothing, or came late, are in the bank but in no wallet until they are refunded by hand, so they are shown apart.
- **Free top-ups** (2026-12-09) are customer money the platform holds and never pays back out: they stay in the bank and in the customers' wallets until spent on a booking, when they move to the hotel wallet like any wallet payment. They have no booking, so the cash-flow report counts them with the other top-ups by the day they arrived (`TOPUP` credits on customer wallets). A `NAP…` transfer that names no live customer (a deleted account, a typo) is in the bank but in no wallet: it is listed with the unmatched transfers (`UNKNOWN_TOP_UP_CONTENT`) and refunded by hand.

### 5.4 Commission and payouts

- The platform commission is charged on every **completed** booking, every **no-show** (the hotel keeps that money) and every **cancellation that leaves the hotel money** (decision 2026-12-02), at the partner's rate **at booking time** (fixed on the booking). Default 8%, the admin can set 8–15% (BR-13). The rate **includes VAT**: nothing is added on top, and the guest pays exactly the price the hotel set, minus discounts (BR-05). A cancellation refunded in full pays none.
- Commission = booking total × rate, rounded half up to whole dong, recorded once at check-out, no-show or cancellation (keys `commission:<bookingId>:hotel` and `commission:<bookingId>:platform`, so a booking pays commission once whatever ends it).
- **With a platform discount** (§2.1): commission = (booking total + platform discount) × rate, rounded half up, − platform discount. The rate applies to what the stay was worth before the platform's discount, and the discount comes off what the platform keeps, so the hotel nets the same as without it. The cap of 8 % of the rooms keeps this at 0 or more. Example: rooms 2,000,000 ₫, rate 10 %, welcome code 5 % (100,000 ₫): the guest pays 1,900,000 ₫, the commission is 200,000 − 100,000 = 100,000 ₫, and the hotel nets 1,800,000 ₫ as it would have from 2,000,000 ₫. With a hotel promotion as well, only the platform's own code counts as the platform discount: the hotel's promotion is the hotel's (§9, M4). Example: rooms 2,000,000 ₫, the hotel's 10 % (200,000 ₫), then the welcome 5 % of the 1,800,000 ₫ left (90,000 ₫): the guest pays 1,710,000 ₫, the commission is (1,710,000 + 90,000) × 8 % − 90,000 = 54,000 ₫, and the hotel nets 1,656,000 ₫, as from its promotion alone. The platform discount is the amount given, kept with the booking when it is made (since 2026-12-03); for an earlier booking it is worked out again from the room subtotal and the code's terms, both fixed at booking time. The commission the platform screens forecast for a stay not yet checked out uses the same formula.
- **On a cancellation fee**: commission = what the hotel kept (paid − refunded) × rate, rounded half up, charged in the same step as the cancellation: when the customer cancels with nothing to refund, when the partner (or the check-in job) approves a partial refund, or when a dispute's partial refund cancels a booking still `CONFIRMED`. With a platform discount, the platform pays its discount in the share the fee is of the room part (paid − prepaid add-ons), with the formula above, so the hotel nets what it would have kept without the code. Examples at 8 %: 5,000,000 ₫ paid, 30 % fee → 1,500,000 ₫ kept, commission 120,000 ₫, the hotel nets 1,380,000 ₫. Rooms 2,000,000 ₫ with a 5 % platform code (100,000 ₫), 100 % fee → 1,900,000 ₫ kept, commission 2,000,000 × 8 % − 100,000 = 60,000 ₫, the hotel nets 1,840,000 ₫ = 2,000,000 × 92 %. Cancellations before 2026-12-02 paid none and are not charged afterwards.
- **A cancellation by the hotel for no room** (decision 2026-12-06, §7.5) pays the commission of the stay (the formula above, on the booking total), although everything paid goes back to the customer: the hotel could not keep its booking, so the platform still earns what it would have. It is charged with the cancellation from the hotel wallet's **available** balance, which may go below zero like a dispute refund (§7.4); nothing is left to settle.
- A refund after a commission (a dispute decided for the customer) does not reduce it: the hotel at fault keeps paying it (§7.4). Should a commission ever be corrected, it is a new adjustment entry; the original entry is never edited (SRS 3.5.7).
- **Settlement** (BR-22): `WALLET_HOLD_DAYS` after the check-out or no-show (default 1 day, an env setting until the admin screen exists), a job moves the hotel's net amount (payment − commission) from pending to available as a pair of `SETTLEMENT` transactions (keys `settlement:<bookingId>:pending` and `settlement:<bookingId>:available`). The total balance does not change; only the available part grows.
- A **cancelled** booking that left the hotel money (the whole payment with nothing to refund, or the fee of a partial refund) is settled the same way, `WALLET_HOLD_DAYS` after the cancellation: net = payment − refund − commission. Example: 5,000,000 ₫ paid, 30% fee, refund 3,500,000 ₫ approved, 8 % commission on the 1,500,000 ₫ fee → 1,380,000 ₫ becomes available one day after the approval. A full refund leaves nothing to settle.
- **Withdrawals** (BR-22, decisions M1–M3 of the reporting and administration phase; built 2026-11-12): a partner withdraws at most the available balance, more than 0, in whole dong, only to the beneficiary account of the hotel's latest approved verification, with one pending request per hotel at a time; a suspended partner cannot request one. Platform managers process it within 2 working days (Monday–Friday). There is no withdrawal table: a request is a `PAYOUT` transaction on the hotel wallet (key `payout:<id>`), and its state comes from its audit events.

| Event | Hotel wallet | Wallet transaction |
|---|---|---|
| Partner requests X | available −X, reserved +X | `PAYOUT` −X |
| Manager pays (bank transfer made, reference recorded) | reserved −X | none: the money has left the platform's bank account |
| Manager rejects with a reason, or partner cancels | reserved −X, available +X | `ADJUSTMENT` +X (key `payout:<id>:return`) |

`balance_after` stays available + pending, so a `PAYOUT` row lowers it by X and its `ADJUSTMENT` brings it back.

### 5.5 Late check-out fee (collected at the hotel)

A guest who checks out after the hotel's check-out time may owe a **late check-out fee** (decisions L1–L8 in the hotel operations phase file):

- Each hotel sets its own policy, or none: **no policy = no fee** (the default). Settings: free minutes after the check-out time (`graceMinutes`, 0–240), a cutoff time on the check-out date (`cutoffTime`), and two whole percents of the night price, before and from the cutoff (`beforeCutoffPercent` ≤ `afterCutoffPercent`, 0–100).
- **Fee** = price of the booking's **last night** (fixed at booking) × **number of rooms** × percent, rounded half up to whole dong. The percent is that of the departure time: nothing within the grace period, `beforeCutoffPercent` until the cutoff, `afterCutoffPercent` from it. A guest who leaves on a later day pays `afterCutoffPercent` for **each day after the check-out date**, plus the percent of the departure time.
- The policy **in force at check-out** applies, not the one at booking time: unlike the cancellation policy (BR-07), the fee pays for a service used at the hotel.
- A stay nobody checked out is checked out by the system at **00:00 of the second day after its check-out date** (decision 2026-12-11; a check-out dated 10/12 closes at 00:00 on 12/12). It records **no** late check-out fee, since when the guest left is not known; the hotel collects one at the desk if it is due.
- Front-desk staff may **lower or waive** the fee, never raise it, and must give a reason. The computed fee, the fee charged and the reason are kept in the booking history.
- The fee is **paid at the front desk** (cash, card or a transfer to the hotel). It never goes through StayReco: **no wallet transaction, no commission**, and it is not part of the booking total, the hotel's revenue in StayReco or the platform revenue.

Example. Last night 1,200,000 ₫, one room, check-out time 12:00, 30 minutes free, cutoff 18:00, 50% / 100%.

- Leaves at 12:20: free.
- Leaves at 15:00: 600,000 ₫.
- Leaves at 19:00: 1,200,000 ₫.
- Leaves the next day at 10:00: 1,200,000 + 600,000 = 1,800,000 ₫.

### 5.6 Revenue statement: when a booking counts as the hotel's revenue

The partner's revenue statement ([partner-dashboard.md §4.9](api/partner-dashboard.md)) **recognises** each booking once, in full, on the day its outcome is known. This is a reporting rule: it moves no money and changes no balance.

| Outcome | Recognised as | On | Commission |
|---|---|---|---|
| Checked out (early check-out included) | `STAY` | when the commission was charged at check-out | yes |
| Marked no-show (by staff or the job) | `NO_SHOW` | when the commission was charged at the no-show | yes |
| Cancelled, the hotel keeps money (nothing refunded, or the fee of a partial refund) | `CANCELLATION_FEE` | when the commission on the fee was charged: at the cancellation when nothing is refunded, at the partner's approval otherwise (`cancelled_at` for a cancellation before 2026-12-02, which paid none) | yes, on the fee |
| Cancelled by the hotel for no room (§7.5) | `HOTEL_CANCELLED` | when the cancellation charged the commission | yes, as for a stay; net = −commission |
| Cancelled with everything refunded (by the customer) | not recognised | | |
| `CONFIRMED`, `CHECKED_IN` | not yet: shown as expected | | expected |

- The **first** outcome decides, and it is never reclassified. A no-show the customer wins in a dispute (§7.4) stays a `NO_SHOW`, recognised when its commission was charged, even when the booking becomes `COMPLETED` (stayed) or `CANCELLED` (turned away).
- **Past periods do not change.** A dispute refund decided **after** the recognition is an `ADJUSTMENT` of the period of the decision, never a change to the booking's line. A dispute refund decided before or at the recognition (during the stay, or the "no room" refund that cancels the booking) is part of it.
- Amounts come from what was fixed on the booking and invoice and from the hotel wallet: gross = rooms + prepaid add-ons (`invoice.subtotal`); the hotel's discounts (its promotion and its own vouchers), the platform's discounts (StayReco vouchers, §2.1, paid by the platform out of its commission) and the points (paid by the hotel for now, §9) come off it to give what the customer paid (`invoice.total_amount`); **net = paid − refunded − commission + adjustments**. Every booking's net equals the sum of its hotel wallet rows (payment, refunds, commission), which the statement checks and shows as a reconciliation.
- The **effective commission rate** = commission / (paid − refunded) over the period, leaving out `HOTEL_CANCELLED` lines: they kept nothing, so they would make the rate meaningless.
- Late check-out fees (§5.5) and add-ons paid at the desk are shown beside the statement for reference, never in it.
- This is not the dashboard's **room revenue**, which spreads each night over the period it falls in: a stay from 30/11 to 02/12 is 1 night of room revenue in November and 1 in December, but recognised in full on 02/12.

## 6. Cancellation policy

### 6.1 Set by the partner

Each hotel has one cancellation policy, displayed the way Booking.com and Traveloka do ("Free cancellation before …", "Non-refundable"):

- **Free-cancellation days** N (0–30): guests cancel for free until **the hotel's check-in time, N days before the check-in date**. N = 0 means free until the check-in time on the check-in date itself. Empty means no free-cancellation period.
- **Cancellation fee** (0–100%) on the amount paid, charged when cancelling after the deadline. "Non-refundable" = no free period and a 100% fee.
- **Default** until the partner sets a policy: free cancellation until the check-in time 1 day before check-in, then a 100% fee.
- The free-text policy stays for display.

### 6.2 Fixed on the booking

When the customer books, the booking stores the **free-cancellation deadline** (a precise date and time in Vietnam time, shown as "Free cancellation before 14:00 on 18/11"), the **fee percent** and the **commission rate**. Later changes to the policy do not affect existing bookings (BR-07). A booking made after the deadline has already passed (for example check-in tomorrow with 3 free days) gets no free-cancellation period.

### 6.3 When cancelling is allowed

- Only confirmed bookings can be cancelled, and the customer must give a reason.
- No cancellation after check-in (BR-09).
- To change dates, room type or guests, the customer cancels under the policy and books again at the current price (BR-09). Changing details that do not affect the price (guest name, phone, arrival time, special requests) comes in phase 3.

## 7. Refunds

### 7.1 Formula

**Cancellation fee** = 0 before the free-cancellation deadline; otherwise fee percent × (amount paid − prepaid add-ons). Prepaid add-ons are refunded in full ([api/add-ons.md](./api/add-ons.md)).

**Refund** = amount paid − cancellation fee − amount already refunded; never negative and never more than the amount paid (BR-08). Rounded half up to 2 decimals.

The fee and the refund are **fixed when the customer cancels**: the hotel later approves exactly that amount, even if the free-cancellation deadline passes while the request waits. The reason, fee and refund are recorded with the request (`audit_log`, no extra table).

The customer is only ever charged the fee they were shown. The website and the assistant send the refund of the quote the customer confirmed; if cancelling at that moment would give back a different amount (the free-cancellation deadline passed between the quote and the click), nothing is cancelled and the customer is shown the new quote to confirm again.

Example. Booking of 5,000,000 ₫, free cancellation until 14:00 on 15/11, fee 30%.

- Cancelled on 10/11: fee 0 → refund 5,000,000 ₫.
- Cancelled on 16/11: fee 1,500,000 ₫ → refund 3,500,000 ₫ (partial refund).
- With a 100% fee: refund 0 ₫ → cancelled at once, no approval needed.

### 7.2 Process (slide "08. Cancellation And Refund")

1. The **customer** opens the booking, clicks cancel and enters a reason. The screen first shows the free-cancellation deadline, the fee and the refund.
2. The **system** computes the refund from the fixed policy.
   1. Refund 0 ₫ → the booking is **cancelled** at once, the rooms are released, the customer is notified.
   2. Refund > 0 ₫ → a refund request (the invoice becomes **refund pending**). The booking **stays** and its rooms **stay held** until a decision.
3. **Staff** with the Refund permission are notified, check the request against the policy, add a note and forward it to the partner.
4. The **partner** (hotel owner) decides:
   1. **Approve** → the booking is cancelled, the rooms return to inventory, the refund (after the fee) is debited from the hotel wallet's **pending** balance and credited to the **customer wallet's available** balance, as two refund transactions; the customer is notified.
   2. **Reject** with a reason → the booking stays as it was; the customer sees the reason on the booking and by email. The customer may cancel again later, which creates a new request (the partner can reject it as a duplicate, section 7.3).
5. A request made **before the check-in time** and still undecided at that time → the system **approves automatically**, so the customer is never stuck. A request made after the check-in time waits for the partner.

A suspended partner can still approve a refund (the money goes back to the customer) but cannot reject one.

### 7.3 Allowed reasons to reject

Per BR-20, only when: the booking was already refunded or the request is a duplicate; the booking status no longer allows a refund (checked in or no-show); or fraud is suspected with evidence. The reason is logged and sent to the customer.

Since 2026-11-28 the owner picks the reason from a fixed list (`DUPLICATE`, `FRAUD_SUSPECTED`) and writes the details; free text is no longer accepted. "The status no longer allows it" is not offered: a request only waits on a `CONFIRMED` booking. A customer who thinks the rejection is wrong opens a dispute (§7.4).

### 7.4 Disputes (decision 2026-11-28)

Without this, a hotel that sold rooms it does not have could turn a guest away and mark a no-show the next day: it kept the payment, and the guest had no way to complain and could not even review the stay. A dispute is the customer's way to the platform, modelled on how Booking.com and Airbnb customer service step in.

- **Who and when**: the customer of a paid booking (`PAID` or `PARTIALLY_REFUNDED`) that is `CONFIRMED`, `CHECKED_IN`, `COMPLETED` or `NO_SHOW`, until **7 days after the check-out date**. Before the check-in date only after a refused refund (before the stay the customer cancels). Not while a refund request waits for the hotel. One per booking.
- **Reasons**: no room on arrival (`NO_ROOM`), marked as a no-show although the guest came (`WRONG_NO_SHOW`), a refund refused without a BR-20 reason (`REFUND_REFUSED`), other (`OTHER`), with the customer's account of what happened.
- **Money held**: while a dispute is open the booking is **not settled** (§5.4), so its net amount stays in the hotel's pending balance and cannot be withdrawn.
- **The hotel's side**: the owner or staff with the Refund permission answer once; the partner is notified in the app.
- **Facts from the records**: the manager sees what the platform's own data says, each fact marked with the side it supports: rooms sold that night of the room type the guest booked (not the whole hotel) and the room StayReco still holds for the booking, every front-desk lookup of the booking (recorded since 2026-11-28), check-in and who marked the no-show, the cancellation against the fixed policy, and both sides' past disputes. The rule is that **whoever holds the records proves**: the hotel keeps the desk and the rooms, so a hotel that has not answered within **48 hours** counts for the customer. The facts suggest a side; the manager decides.
- **Evidence files** (2026-11-29): both sides attach photos or PDFs (JPG, PNG, PDF, 10 MB each; 5 at a time, 10 per side) when the customer reports, when the hotel answers, and when StayReco asks for more. Files are private: each side sees only its own, the manager sees both, through 5-minute links; each keeps its upload time and SHA-256 so the file opened is the file sent. The screens list what helps for each reason (desk photos and messages for the customer; registration, shift log and lobby camera stills for the hotel), as card disputes ask for proof that matches the claim. A hotel answer without a file counts as words only and points to the customer, except on a no-show, where the desk's own record is the hotel's evidence.
- **Asking for more** (as Shopee and PayPal do): the manager asks one side, saying what is missing; that side is notified and has **48 hours** to send a note and files. Past that the facts count the silence for the other side.
- **Deadline** (2026-11-29): StayReco decides within **5 working days** of the report (Monday to Friday, Vietnam time), the way PayPal and Shopee publish theirs. Both sides read the date; past it the manager's queue marks the dispute overdue in red and the overview counts it. Nothing is decided automatically.
- **Points follow the money** (2026-11-29): a stay earns StayMiles on what it was paid minus what was refunded by check-out, and a dispute that refunds a completed stay takes back the same share of the points it earned (the balance never goes below zero; lifetime points and the tier follow). The history shows it as "Thu lại điểm do đơn được hoàn tiền".
- **Desk lookups** count only before the no-show was marked (or, without one, before the complaint), and lookups minutes apart are one visit: a lookup afterwards shows nothing about the guest being there in time.
- **Decision** by a platform manager, with a note both sides receive:
  - **For the customer**: a refund of up to what is still refundable (paid − refunded so far) moves from the hotel wallet to the customer wallet's available balance. It comes first out of what the booking still holds in the hotel's pending balance, then out of the available balance, which **may go below zero**: the hotel then cannot withdraw until later stays bring it back up, the way large platforms take it from the next payout. A booking still `CONFIRMED` (no room on arrival) is cancelled and its nights released. A commission already taken stays taken: the hotel at fault does not get it back. A compliance case `BOOKING_DISPUTE` is opened on the partner (severity HIGH for no room), so repeated faults lead to a suspension through the existing process.
  - **A no-show the customer wins** (2026-11-29): by the time StayReco decides, the stay is over, so the decision rewrites the record. For a wrong no-show the manager says what happened:
    - **The guest stayed** (`STAYED`: the desk never checked them in): nothing is refunded unless the manager adds an amount, because the guest had the room. The booking becomes `COMPLETED`, earns its points on what is still paid, can be reviewed, and no longer counts as a no-show. The commission taken at the no-show stays.
    - **The guest was turned away** (`TURNED_AWAY`: the room had been released or sold): refunded (the whole stay by default), the booking becomes `CANCELLED`, the points and voucher it used come back, and it no longer counts as a no-show. A "no room" dispute on a booking marked no-show is read this way without asking.
  - **For the hotel**: nothing moves.
  - Either way the booking is settled as usual afterwards.
- The reconciliation of §5.3 is unchanged: every movement is a pair of wallet transactions.

### 7.5 No room for the guest (decision 2026-12-06)

A room can break down after its nights were sold (a burst pipe, a broken air conditioner), or a hotel that also sells elsewhere can sell a room twice. The guest arrives with a paid booking and there is no room of the type they booked. Closing rooms for sale never causes this: it refuses to close below the nights sold (`AVAILABILITY_BELOW_BOOKED`). The steps, in the order they help the guest:

- **Locking a room** (the owner or staff with the Front desk permission) moves the nights booked or held on it from today on to other rooms of its type free that night, one room for the whole stay when possible; a room the hotel closed for sale that night is used first, so the number of rooms on sale stays what the hotel set. When some night has no other room, the lock is refused with the nights and booking codes (`ROOM_LOCK_SHORTAGE`); the hotel may lock anyway (`force`) for a real breakdown, and the audit log keeps the shortage it accepted. Those bookings appear on the hotel's to-do list (`BOOKINGS_SHORT_OF_ROOMS`).
- **A free upgrade at check-in**: the front desk may give a room of another type of the hotel whose base price and maximum occupancy are both not below the booked type's. The guest pays nothing more, the nights keep the booked price, and the commission is unchanged. The booking history says which type the guest was moved up from.
- **The hotel cancels for no room** when neither works (the owner, also while suspended, or staff with the Front desk permission, with a reason the guest reads): only a `CONFIRMED` booking with a `PAID` invoice. Everything paid goes back to the customer wallet, points and codes come back, the nights are released, and the commission is still charged (§5.4). No policy violation is recorded, since the room really failed; any compensation (moving the guest to another hotel, a gift) is agreed between the guest and the hotel, outside StayReco.
- A hotel that does none of this and turns the guest away is the dispute case `NO_ROOM` (§7.4): the customer reports it, a manager decides, and a compliance case is opened.

## 8. Differences from the SRS (to update the report)

- UC28, UC29, UC34, UC35, screens 3.6.4, 3.8.2, 3.8.3, BR-20: the partner approves (staff check and forward); the booking is only cancelled after approval; refunds go to the customer wallet instead of a bank transfer; a zero refund cancels at once; automatic approval at check-in time for requests made before it.
- New statuses: booking **expired** (`EXPIRED`), invoice **refund pending** (`REFUND_PENDING`).
- UC25 / screen 3.6.3 (changing booking details) moves to phase 3.
- BR-17: the password reset link expires after **15 minutes** (the SRS says 30).
- BR-29: nightly prices and booking totals are rounded to whole dong (the SRS says 2 decimals), so the transfer amount is exact.
- UC27 (phase 3): bookings are confirmed automatically on payment; staff do not confirm or reject them.
- BR-13 (phase 3): commission is also charged on no-shows, not only completed stays; since 2026-12-02 also on the cancellation fee a hotel keeps. The rate includes VAT.
- BR-22 (phase 3): holding period of 1 day after check-out (`WALLET_HOLD_DAYS`) until the admin setting exists; the cancellation fee a hotel keeps is settled 1 day after the cancellation.
- UC39 / BR-09 (phase 3): a late check-out fee set by each hotel, computed by StayReco and paid at the front desk (§5.5); staff may lower it with a reason.
- BR-10 (2026-12-06): check-in may give a free upgrade to another room type (§7.5); locking a room moves its booked nights to other rooms of its type, and staff with the Front desk permission may lock and unlock rooms. New: the hotel may cancel a booking it has no room for, refunding everything, with the commission still charged.
- BR-06 (2026-12-03): a promotion and a voucher **stack** (the SRS says "promotion **or** voucher"): the hotel's promotion first, the voucher on what it left, the points last (§2.1).

## 9. Not built yet, or still open

- Promotions, vouchers and loyalty points (BR-06, BR-11) are built; see §2.1.
- Paying a booking **from the customer wallet** is built (decision W1): all or nothing, the hotel still credited into pending exactly as a transfer would. A wallet that is short is topped up by transferring the shortfall with the booking code (W4, §4). See [api/customer-wallet.md](./api/customer-wallet.md).
- **Withdrawing** the customer wallet to a bank account: **not offered** (decision 2026-12-09). The wallet is filled by refunds and top-ups and spent on bookings only; the screens say so before a top-up. Partner withdrawals are unaffected.
- **Free wallet top-up**: built (decision 2026-12-09, §4, §5.2, §5.3), see [api/customer-wallet.md](./api/customer-wallet.md).
- Partner withdrawals (BR-22): built, §5.4. The holding period and the gateway settings stay environment settings, shown read-only to the admin (decision M10).
- **Who pays for discounts** (decision M4, 2026-11-12): a hotel's own promotions and vouchers are paid by the hotel (it is credited the total after the discount, as now). The platform's own campaigns are paid by the platform out of its commission (§2.1, §5.4, 2026-11-22). The platform-wide loyalty points are to be paid by the platform: the platform wallet will make up the value of the points to the hotel. Until that is built in the loyalty flow, the hotel is credited the total after points; a hotel's redemption conditions (L10: not taking points, or a share below 100 %) are how it limits that cost. Bonus points a hotel gives (L9) would be spent at other hotels, which would then pay for them: a hotel could run a cash-back on other hotels' money, or book itself and spend the points elsewhere at a profit. So the earning rate is held at the platform rate (since 2026-11-18) until the hotel that gives a bonus also pays for it, for example by charging it the value of the extra points at check-out; that is decided with M4.

## Changelog

| Date | Change |
|---|---|
| 2026-10-22 | First version: prices and pricing rules, holds, SePay, money flow on the invoice + wallet model, commission, cancellation policy, refund process from slide 08 |
| 2026-10-23 | Added to the repo as the reference page |
| 2026-10-23 | Availability: rooms locked for maintenance do not count; `OCCUPIED` / `CLEANING` (today's state) do not reduce future dates |
| 2026-10-23 | Refunds: automatic approval only for requests made before the check-in time; suspended partners can approve but not reject. Default cancellation policy: free until 1 day before, then 100% |
| 2026-10-23 | Prices: a saved rule that would make a night 0 or less after a base price change is skipped, never applied |
| 2026-10-23 | Cancellation: a booking made after its free-cancellation deadline has passed gets no free period |
| 2026-10-23 | Rounding: nightly prices, and so booking totals, are rounded half up to whole dong so the transfer amount is exact |
| 2026-10-24 | Refunds: the fee and refund are fixed when the customer cancels; the approval pays that amount |
| 2026-10-24 | Refunds: approval debits the hotel's pending balance and credits the customer's available balance; a rejected customer may cancel again (a new request) and sees the reason on the booking |
| 2026-10-23 | Wallets: the full amount goes to the hotel on payment (commission at check-out); a platform wallet holds StayReco's revenue; a transfer counts while the booking is still `PENDING` |
| 2026-10-29 | Hotel operations: commission at check-out and on no-shows (whole dong, a hotel / platform pair); the hotel keeps a no-show's payment; early check-out is not refunded; settlement of the net amount from pending to available `WALLET_HOLD_DAYS` (default 1 day) after check-out or no-show, as `SETTLEMENT` transactions |
| 2026-10-29 | Settlement also covers cancelled bookings: the money the hotel keeps as the fee becomes available `WALLET_HOLD_DAYS` after the cancellation, with no commission |
| 2026-10-31 | Late check-out fee (§5.5): hotel policy (grace, cutoff, two percents of the last night's price), the policy at check-out applies, staff may lower it with a reason, paid at the front desk outside the wallets and commission |
| 2026-11-09 | Promotions and vouchers (§2.1, BR-06): one discount per booking, a promotion or a voucher and never both, the larger of the two; a campaign that issued codes no longer applies automatically; capped by `maxDiscount`, never more than the stay, whole dong; the code is given back when a hold expires unpaid or the booking is cancelled |
| 2026-11-10 | Loyalty points (§2.1, BR-11): one platform-wide programme, earned at check-out on the amount actually paid, spent as the third subtraction after the discount, capped at what the stay owes, whole dong; points come back when a booking never becomes a stay |
| 2026-11-10 | Customer wallet (§5, decision W1): a booking may be paid entirely from the balance, never partly, because SePay matches an exact amount; the hotel is credited into pending exactly as a transfer would, so commission, settlement and refunds are unchanged. Withdrawing the customer wallet moves to phase 6 with partner payouts |
| 2026-11-12 | Withdrawals planned (§5.4, M1–M3): a `PAYOUT` row reserves the amount, paid takes it out, rejected or cancelled gives it back with an `ADJUSTMENT`; reconciliation counts reserved amounts and withdrawals paid, unmatched SePay transfers apart (§5.3); who pays for discounts and points (M4, §9); withdrawing the customer wallet stays open |
| 2026-11-16 | A hotel's own loyalty rules (§2.1, §9, L8–L11): earning rate 1–3× the platform rate, `acceptsPoints`, `maxRedeemPercent` of the stay after the discount (rounded down to whole dong); one balance and one point value unchanged. The stale duplicate line of §2.1 removed |
| 2026-11-18 | Hotel earning rate held at the platform rate (§2.1, §9, L9) until the hotel that gives bonus points also pays for them: otherwise the hotel where they are spent pays, which a hotel could turn into a cash-back on other hotels' money |
| 2026-11-22 | Platform campaigns (§2.1, §5.4, §9): at most 8 % of the room subtotal, always code-only, and paid by the platform out of its commission: commission = (total + platform discount) × rate − platform discount, so the hotel nets the same as without it. The welcome voucher for finishing onboarding (5 %, at most 200,000 ₫, from 500,000 ₫, 30 days). Code-only campaigns are marked by `requires_code` |
| 2026-11-29 | Refunds (§7.1): a cancel goes through only for the refund the customer was shown; if the free-cancellation deadline passed in between, nothing is cancelled and the new quote is shown (`CANCELLATION_QUOTE_CHANGED`) |
| 2026-11-30 | Wallet top-up (§4, §5.2, §5.3, decision W4): a transfer **below** the total with the booking code is credited to the customer's wallet (`TOPUP`); once the wallet covers the total and the booking is still `PENDING`, the wallet pays the whole booking in the same step (W1 unchanged: a booking is never paid in parts). A top-up after the booking expired stays in the wallet. Only a transfer **above** the total is still unmatched. Reconciliation counts top-ups as money received |
| 2026-11-29 | Disputes: a no-show the customer wins says whether the guest stayed (the booking becomes `COMPLETED` and earns its points, no refund) or was turned away (refunded, `CANCELLED`, no longer a no-show) (§7.4) |
| 2026-11-29 | Disputes: a 5-working-day deadline to decide, shown to both sides and on the manager overview; points earned only on money not refunded, taken back in proportion when a dispute refunds a completed stay (§7.4) |
| 2026-11-29 | Disputes take evidence files from both sides (private, SHA-256), a manager can ask one side for more within 48 hours, and desk lookups count only before the no-show, by visit (§7.4) |
| 2026-11-28 | Refund rejection reasons fixed to the BR-20 list (`DUPLICATE`, `FRAUD_SUSPECTED`) with details (§7.3). Disputes (§7.4): the customer reports a hotel's fault, the booking is not settled meanwhile, a platform manager decides; for the customer the refund comes from the hotel wallet (pending first, then available, possibly below zero) and a compliance case is opened |
| 2026-12-01 | Revenue statement (§5.6): each booking recognised once, in full, on its first outcome (commission at check-out or no-show, or the cancellation that left the hotel a fee); a dispute refund decided later is an adjustment of the period of the decision, past periods never change; net = paid − refunded − commission + adjustments, checked against the hotel wallet. A reporting rule: no money moves differently |
| 2026-12-02 | Commission on cancellation fees (§1, §4, §5.3, §5.4, §5.6): the money a hotel keeps from a cancellation (paid − refunded) pays commission at the booking's rate, charged with the cancellation; the platform pays its own discount in the share of the fee; settlement nets it; a full refund pays none; earlier cancellations are not charged. The commission rate includes VAT. The revenue statement's effective commission rate is now commission / (paid − refunded) |
| 2026-12-03 | Promotions and vouchers stack (§2.1, §5.4, §5.6, §8, BR-06): the best promotion off the rooms, then the voucher off what it left (its minimum checked against that, a StayReco code's 8 % cap of that), then the points; one promotion and one voucher at most. Commission still pays back only the platform's own code, read as given when the booking was made. A cancellation or an expired hold gives the code back and a use back to both campaigns. Bookings made before keep their one discount |
| 2026-12-06 | No room for the guest (§5.2, §5.3, §5.4, §5.6, §7.5, §8): locking a room moves its booked nights to free rooms of its type and refuses a lock that leaves guests without a room unless forced; free upgrades at check-in (base price and occupancy not below); the hotel may cancel a booking it has no room for: everything refunded, commission still charged from the available balance, no policy violation, compensation between the guest and the hotel. New recognition type `HOTEL_CANCELLED`, left out of the effective commission rate |
| 2026-12-09 | Free wallet top-up (§4, §5.2, §5.3, §9): a transfer with the customer's own content `NAP` + 12 characters of the account credits whatever arrived to the wallet (`TOPUP`, no booking); the QR asks 10,000–50,000,000 ₫. The customer wallet is never withdrawn to a bank account. A `NAP` content that names no live customer is unmatched and refunded by hand |
| 2026-12-11 | Automatic check-out (§5.2, §5.5): a stay still checked in at 00:00 of the second day after its check-out date is checked out by the system exactly as at the desk (commission charged, points credited, rooms to cleaning), without a late check-out fee; until then the front desk checks out with the real time and fee |
