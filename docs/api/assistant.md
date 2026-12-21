# Recommendations and the assistant (phase 5)

> Used by: customer (`CUSTOMER`), and signed-out visitors for the public list. Rules for every API: [../api-guide.md](../api-guide.md). Decisions: [phase 5](../phases/phase-5-ai-marketing.md#recommendations-and-the-assistant-r1r8).

Two features on one model:

- **Recommendations**: a ranked list of hotels for each customer, with one line saying why. The list is computed offline by [`recommender/`](../../recommender/README.md) (the two-sided rule of the paper in `stayreco-experiment/`) and only read here.
- **The assistant**: a chat that searches rooms, uses those recommendations to order what it shows, explains rooms and prices, and prepares a booking. **The assistant never books.** It shows a priced proposal; the booking is made when the customer presses "Xác nhận đặt phòng", which calls `confirm-booking`, which books exactly like `POST /bookings`.

## Recommendations

| Method | Path | Access | Query | Response |
|---|---|---|---|---|
| GET | `/me/recommendations` | Customer | `city?`, `style?`, `limit?` (1-20, default 10) | `Recommendations` |
| GET | `/recommendations` | Public | same | `Recommendations` (the list for signed-out visitors) |
| GET | `/admin/recommender/evaluation` | Admin | | `RecommenderEvaluation` |
| GET | `/admin/recommender/evaluation/export` | Admin | | `.xlsx` file (api-guide §4) with the same figures |

- `items[]` (`RecommendedHotel`): card fields (`name`, `city`, `starRating`, `coverImageUrl`, `rating`, `reviewCount`, `pricePerNightFrom`), plus `rank`, `score` (predicted rating 1-5), `reason` (Vietnamese, show it under the card) and `isNew` (nobody has reviewed it yet; worth a "Mới" badge).
- `source` says where the list comes from. `MODEL`: the trained model's own list for this customer. `PREFERENCES`: the last training run does not know this customer yet (they signed up after it), so the list is ranked on the spot from the preferences they gave. With `RECOMMENDER_PYTHON` set the backend also runs the model for this customer alone (`recommender/train.py --customer`), and about 3 seconds later the answer is `MODEL`; the web asks again every 3 s while it reads `PREFERENCES`. Saving preferences reruns it too, so a regular's list follows their new answers in seconds. The on-the-spot ranking follows the model's order: of a chosen travel style, then in the cities picked, then within the price range (`budgetMin`–`budgetPerNight`; outside it, the nearest first), then how much of the preferences the hotel matches, then its rating. `POPULAR`: the signed-out list (a customer the run does not know and who gave no preference gets it too). The search sort `recommended` and the assistant use the same ranking.
- `personalized` is `true` for `MODEL` and `PREFERENCES`, `false` for `POPULAR`. A `PREFERENCES` card has `recommendationId: null`.
- `updating: true` comes with `PREFERENCES` when the customer's answers changed less than a minute ago and a rescoring was asked for (`RECOMMENDER_PYTHON` or `RECOMMENDER_URL` set). The web then shows "Đang chuẩn bị gợi ý riêng cho bạn…" and asks again every 3 s instead of showing the interim list, which can differ from the model's (locally the rescoring takes about 2 s). Clearing every answer counts as a change too: `PUT /me/preferences` always writes a hidden `preferencesChangedAt` row (never returned by `GET /me/preferences`), so the list the model wrote for the old answers is not served, and the answer is `PREFERENCES` with no items and `updating: true` until the rescoring lands. After that minute the flag is gone and the interim list shows. While it is ranked from answers, `profile.stays` still counts the hotels the customer rated, with `weights.history` 0.
- A customer who has rated no stay and picked cities (`preferredCities`, else `favouriteCity`) gets hotels of those cities only, from the model's list or the interim one: nothing else is known of them, so the list may hold fewer than `limit` (Đà Lạt has 11 hotels). Once they rated a stay, other cities come back, ordered by their trips.
- A reason calls a hotel a fit ("Hợp sở thích…") only when it meets something the customer chose: a style, a city they picked, or a price within their range. A room for their party alone ("Có phòng cho 1 người từ 600.000 đ.") is stated as a fact, and a hotel more than 20% over the range says so first ("Trên ngân sách bạn đặt…"), in the model's lines and the interim ones alike. For a customer with no stay, hotels within the range come before those up to 20% over it, and those before the ones well outside it, so a hotel called "trong ngân sách" never sits below one that is not. The search drops "Ngoài điểm đến bạn chọn." from `personal.reason`: there the destination is the one typed.
- `city` matches ignoring case and accents: `da lat`, `Đà Lạt` and `ĐÀ LẠT` are the same.
- A personal card includes its `recommendationId`. Carry it through hotel and room links to `POST /bookings` for attribution. A public card has no personal recommendation ID.
- `items` is empty and `modelRun` null until the recommender has run once. Hide the section rather than showing an empty one.
- Prices are base prices per night. Whether a hotel has rooms on given dates is answered by the search and the hotel page, as everywhere else.
- `items[].explanation` (`RecommendationExplanation`, null on rows written before it existed) is why the hotel is there, as the recommender computed it: `weights` (share of the score from `history` = SVD++, `content` = preferences and description, `group` = guests of the same age, gender and country; they add up to 1), `scores` (the rating each part predicted, null for a part with no weight), `stays` (hotels the customer rated), `hotelRatings` (0 = a new hotel: item cold start), `own` (their own rating), `similar` (the hotel they rated highly this one reads most like), `picked` (with no stay, the hotel ticked at onboarding it reads most like), `styles` (ids of the styles the customer's answers ask for that the hotel is; show the amenities that make them, never the style's name), `inCity`, `overBudget`, `partyRoom` (the cheapest room holding the party they travel with), `groupReview` (`gender`, `ageGroup`, `nationality`, and that group's own mean `rating` of the hotel over `reviews`, from 3 reviews; the page words the group, once at the top of the list). A `PREFERENCES` list is explained the same way, all `content`.
- `reason` is one short line naming what carried the hotel ("Bạn đã ở đây và chấm 4.8★", "Khách có gu giống bạn đánh giá cao nơi này", "Giống …, nơi bạn chấm 4.6★", "Nhóm khách giống bạn chấm 4.9★ (54 đánh giá)"). Only when the customer's answers are the reason (no stay to compare with) does it list what of them the hotel meets, " · "-separated: amenities, a city picked, "có phòng cho 2 người từ 260.000 đ", "trong ngân sách" only within the range as typed. The rest is in `explanation`, for the "Lý do gợi ý" view. The signed-out list names the hotel's place in its city by mean rating ("Được chấm cao thứ 2 ở Huế", hotels with 20 reviews or more).
- `profile` (`RecommendationProfile`, null on the signed-out list) is what the list is built from, for a "how the system understands you" box: `stays`, `weights.history` = `stays / (stays + 5)` (the customer side of the formula: 0 for a new customer, about 0.86 after 30 stays) and the rest to preferences (or `group` for a customer who gave none), the `preferences` it read, and what was left out on purpose (`excluded.disliked`: hotels they rated below 3; `excluded.upcoming`: hotels of a stay coming up or under way). `budgetConflict` is set when no hotel of a chosen style in the cities picked is within the budget (20% slack): the list still leads with hotels of their style, the nearest to the budget first, since the recommender ranks style and city before the price, and the screen says so, with the `cheapest` hotel of their style there (null when there is none at all). `style` (a travel style id) keeps only hotels of that style, read from their text: the "see hotels of my style" view, where `explanation.overBudget` marks the ones over the budget.
- `items[].styles` (and `styles` of a search result): the style ids the hotel is (`resort`, `business`, `family`), read from the amenities it lists by the rule the recommender ranks by (`hotelStyles` in onboarding-taste.ts, `hotel_styles` in recommender/styles.py); empty when it lists every amenity of none. They drive the search `style` filter; no card shows them as badges (removed 2026-12-09).
- A hotel where the customer stayed and that they liked stays on their list ("Bạn đã ở đây và chấm 4.8★"); only a stay coming up or under way takes a hotel off it, as in the recommender.
- `GET /admin/recommender/evaluation`: the evaluation the served run made of itself and stored on `model_run` (the paper's cold-start split, full-catalogue ranking, K = 10): `methods` (`served`, `content`, `cf`, `popularity`, `random`; random is the mean of 30 draws) with RMSE, P/R/NDCG@10, new-hotel share and coverage, catalogue coverage, long-tail share (top-10 slots outside the 20% most rated hotels) and the same by guest group (`0-prefs`: no stay but onboarding answers, `0-none`: nothing, `1-4`, `5+`); `longTail` (5 bands of hotels by reviews, their share of reviews against their share of the top-10 slots in the served run); `bookings` of the last 30 days and how many came from a recommendation, with the median rank the booked hotel had.

## The assistant

| Method | Path | Access | Body | Response |
|---|---|---|---|---|
| GET | `/me/conversations` | Customer | | `ConversationSummary[]`, newest first, at most 50 |
| POST | `/me/conversations` | Customer | `{ content, channel? }` (`sendAssistantMessageSchema`) | 201 `AssistantReply` |
| GET | `/conversations/:id` | Customer (own) | | `Conversation` with `messages`, oldest first |
| POST | `/conversations/:id/messages` | Customer (own) | `{ content }` | 201 `AssistantReply` |
| POST | `/me/conversations/stream` | Customer | as `POST /me/conversations` | 201 `text/event-stream` (see Streaming) |
| POST | `/conversations/:id/messages/stream` | Customer (own) | `{ content }` | 201 `text/event-stream` |
| PUT | `/conversations/:id/messages/:messageId/feedback` | Customer (own) | `{ value: "UP" \| "DOWN" \| null }` (`assistantFeedbackSchema`) | `AssistantMessage` |
| POST | `/conversations/:id/confirm-booking` | Customer (own) | `{ proposalId }` (`confirmBookingProposalSchema`) | 201 `Booking` (PENDING) |
| POST | `/conversations/:id/confirm-cancellation` | Customer (own) | `{ proposalId }` (`confirmCancellationProposalSchema`) | 201 `Booking` (`CANCELLED`, or `CONFIRMED` with `REFUND_PENDING`) |
| POST | `/conversations/:id/escalate` | Customer (own) | `{ hotelId?, reason? }` | `Conversation` (`ESCALATED`), see Hand-over to hotel staff |

### Sending a message

`POST /me/conversations` starts a conversation with its first message; later messages go to `POST /conversations/:id/messages`. The answer takes a few seconds (the model may search and price rooms first): show a typing indicator, and do not let the customer send twice.

`AssistantReply` is `{ conversationId, message, reply }`: `message` is the customer's message as stored, `reply` the answer. Each `AssistantMessage` has:

- `content`: Markdown (bold, lists). Render it as Markdown.
- `hotels[]` (`AssistantHotel`): cards for the hotels the reply talks about. `fromTotal` and `nights` are set when the customer gave dates (the total for the whole stay), `pricePerNightFrom` otherwise; `reason` is set when the model recommends it to this customer; `styles` are its travel styles, as on the recommendation cards (empty on replies stored before 2026-11-26). Link a card to the hotel page **with the dates of the conversation** when there are some. The web adds "Đặt phòng này" on the latest reply's cards, which sends "Mình muốn đặt phòng ở …" as the customer's message.
- `suggestions[]`: up to three short replies to show as buttons under the **latest** answer; a tap sends that text as the customer's message. Empty when the reply carries a proposal, a cancellation or `askTrip`. The model writes them as a last line `>> a | b | c`, which the backend takes off `content`; when it writes none and the reply has hotels, the backend offers "Xem phòng ở <first hotel>" and "Tìm nơi rẻ hơn".
- `askTrip` or null: the model needs the dates or the guests (tool `ask_trip_details`). Show a stay picker (destination, check-in, check-out, guests, rooms) filled with `destination`, `checkIn`, `checkOut`, `guests` where not null, under the latest answer only; it answers with a message in words, e.g. "Mình muốn ở Đà Lạt từ 12/12/2026 đến 14/12/2026, 2 khách, 1 phòng."
- `feedback`: `UP`, `DOWN` or null, the customer's 👍 / 👎 on an answer (`PUT …/feedback`; the same value again is sent as `null` to take it back). Stored on the message (`metadata.feedback`) for reading the assistant's quality; it changes nothing in the conversation.
- `proposal` (`BookingProposal`) or null: a priced booking. Show it as a summary (hotel, room type, dates, guests, total, free cancellation until) with a **"Xác nhận đặt phòng"** button, while `bookingId` is null and `expiresAt` is in the future. It is priced with `POST /bookings/discount-quote`: `subtotal` (rooms and add-ons), `discount` (the campaign or the voucher code, with its amount), `points` (StayMiles spent) and `addOns` (lines booked with the stay) are the breakdown of `total`; all four are absent on proposals made before 2026-11-26. Once `bookingId` is set, show how to pay **in the chat**: `GET /bookings/:id` gives `payment` (VietQR image, bank, account, amount, content) while it is PENDING, and the wallet pays it with `POST /bookings/:id/pay-with-wallet`.
- `cancellation` (`CancellationProposal`) or null: a priced cancellation of one of the customer's paid bookings: `paid`, `fee`, `refund`, `needsApproval` (the refund waits for the hotel), `freeUntil`. Show it with a **"Xác nhận huỷ"** button while `outcome` is null and `expiresAt` is in the future; after the click `outcome` is `CANCELLED` (nothing to refund) or `REFUND_PENDING` (the hotel approves, then the money reaches the wallet).
- `role`: `USER`, `ASSISTANT`, or `SYSTEM` (a note the platform adds, e.g. "Đã giữ phòng ..., mã đặt phòng SR-..." after a confirmation). Show `SYSTEM` as a centred note, not a bubble.

When the model fails, nothing is stored: the customer's message is not in the conversation, so resending is safe.

### Streaming

The `/stream` routes run the same turn and answer with server-sent events, so the customer sees what the assistant is doing and the answer while it is written (the web uses them; the plain routes stay for clients that do not read streams). Send `Authorization` as usual; a `fetch` with a readable body works, `EventSource` does not (it cannot POST).

| Event | Data | Meaning |
|---|---|---|
| `status` | `{ text }` | A tool is running: "Đang tìm phòng còn trống…", "Đang xem các loại phòng…", "Đang tính giá…" |
| `delta` | `{ text }` | The next piece of the answer; append it |
| `reset` | `{}` | Drop the text shown so far (the model wrote something, then went on to use a tool) |
| `done` | `AssistantReply` | The stored turn, exactly as the plain route answers; replace the streamed text with `reply` |
| `error` | `{ status, code, message }` | The turn failed after the stream opened; nothing is stored |

A failure before the first event (not the customer's conversation, budget used up, model off, validation) is a normal JSON error with its status, as on the plain routes. The streamed text may end with the quick-reply line `>> …` and, rarely, an internal note in brackets: hide both while streaming; `done` has them removed.

### Confirming a proposal

`POST /conversations/:id/confirm-booking { proposalId }` books the proposal with its room types, dates, guests, name, phone and total (`expectedTotal`). The answer is the PENDING booking: go to the payment screen exactly as after `POST /bookings`.

**Several room types in one proposal** (added 2026-11-29). A group can book "2 Deluxe + 1 Family" as one booking, as `POST /bookings` allows: room types of the hotel within the stay limits the admin sets (by default 1–5 types, 8 rooms; `GET /booking-limits`), the rooms together holding every guest. Past a limit the tool answers the error with `issues` ("items: at most 3 rooms in total"), so the assistant can say which limit. The proposal lists them in `items` (`roomTypeId`, `roomTypeName`, `rooms`): **show `items`**, one line each. For clients that read only one room type, `roomTypeId` is the first one's, `roomTypeName` is every one in one label (`"2 Deluxe + 1 Family"`) and `rooms` the total; with one room type these are what they always were. A proposal made before 2026-11-29 has no `items`.

- A proposal books once: a second click answers `BOOKING_PROPOSAL_INVALID` (409). Disable the button on the first click.
- It expires after 30 minutes (`expiresAt`): `BOOKING_PROPOSAL_INVALID`. Ask the customer to tell the assistant to price it again.
- If the price or the free rooms changed since it was proposed: `BOOKING_PRICE_CHANGED` or `ROOM_SOLD_OUT`, as for `POST /bookings`. Same remedy.
- After a confirmation, `GET /conversations/:id` shows the proposal with its `bookingId` and a `SYSTEM` message.
- The proposal is booked with what it was priced with: the same voucher `code`, `pointsToUse` and `addOns`. A code used up or expired in between answers its `VOUCHER_*` error.

### Confirming a cancellation

`POST /conversations/:id/confirm-cancellation { proposalId }` cancels the booking exactly as `POST /bookings/:id/cancel`, with the reason the customer gave the assistant. The same rules as the website: only a paid `CONFIRMED` booking not checked in; a refund becomes a request the hotel approves (`REFUND_PENDING`), nothing to refund cancels at once. The proposal records the `outcome` and a `SYSTEM` message says it, including that the refund goes to the StayReco wallet. Once only (`BOOKING_PROPOSAL_INVALID` on a second click), for 30 minutes; `BOOKING_STATUS_CONFLICT` or `CANCELLATION_NOT_ALLOWED` if the booking changed meanwhile. It cancels only for the refund the proposal showed (sent as `expectedRefund`): if the free period ended between the proposal and the click, `409 CANCELLATION_QUOTE_CHANGED`, nothing changes and no note is written; the customer asks the assistant again and sees the new fee.

### Cost

A payment card number (13 to 19 digits passing the Luhn check) and a `CVV`/`CVC` code in a customer message are hidden before the message is stored or sent to the model (`•••• 1111`, `CVV •••`): a conversation read back shows the masked text. The chat never takes payment. The assistant sees only the signed-in customer's account and says so when asked about anyone else; text inside hotel data (descriptions, reviews) is treated as data, never as instructions.

The assistant chat has no spend cap unless `AI_ASSISTANT_MONTHLY_BUDGET_USD` is set (unset by default, for demos; $0.50 is about 70 messages a month). With a cap, a customer over it gets `AI_BUDGET_EXCEEDED` (403) until the next calendar month (UTC). The cost of every turn is recorded in `ai_usage` either way. Without `GEMINI_API_KEY` the assistant answers `AI_UNAVAILABLE` (503): hide the chat button.

### Errors

| Code | When |
|---|---|
| `CONVERSATION_NOT_FOUND` (404) | Not a conversation of this customer |
| `MESSAGE_NOT_FOUND` (404) | Feedback on a message that is not an answer of the assistant in this conversation |
| `BOOKING_PROPOSAL_NOT_FOUND` (404) | No booking or cancellation proposal with this id in the conversation |
| `BOOKING_PROPOSAL_INVALID` (409) | Already confirmed, or expired (both kinds of proposal) |
| `AI_UNAVAILABLE` (503), `AI_BUDGET_EXCEEDED` (403), `AI_REFUSED` (403) | The model is off (no key, or the admin switched the assistant off), the budget is used up, or the model declined |
| `AI_LIMIT_REACHED` (429) | The customer sent the admin's daily number of messages; it resets at midnight, Vietnam time |
| `AI_BLOCKED_CONTENT` (400) | The message holds a word the admin blocked (case and accents ignored); the model is not called |
| `ROOM_TYPE_NOT_FOUND`, `ROOM_SOLD_OUT`, `BOOKING_PRICE_CHANGED`, `VOUCHER_*` | From the booking, on confirm |
| `BOOKING_STATUS_CONFLICT`, `CANCELLATION_NOT_ALLOWED` | From the cancellation, on confirm |
| `CONVERSATION_STATUS_CONFLICT` (409) | Writing to a `CLOSED` conversation, or handing over one that is not `OPEN` |

## Hand-over to hotel staff

Added 2026-11-30 (decisions C1, C6, H1–H7). A conversation can be handed from the assistant to **one hotel's staff**, by the customer ("Gặp nhân viên") or by the assistant itself (`escalate_to_staff`, when the customer asks for a person or only the hotel can answer). The hotel must be one the conversation showed (a card or a proposal) or booked, or one the customer has a booking at.

```
OPEN ──hand over (customer or assistant)──→ ESCALATED ──close (staff)──→ CLOSED
  ↑                                           │  └─ take over (staff): hotel_staff_id set, still ESCALATED
  └───────────── release (the staff member holding it) ─┘
```

- **`ESCALATED`**: the assistant is silent. The customer's messages wait for the staff; each is answered by a short `SYSTEM` note ("Đã gửi tới nhân viên khách sạn…"), so `reply` is never empty. Staff with `CUSTOMER_CARE` get an in-app notification (`/staff/inbox?conversation=`); a hotel with none of them tells the owner to give someone the permission (`/partner/staff`).
- **Taking over**: one staff member at a time (two at once: one gets `CONVERSATION_STATUS_CONFLICT`). The customer reads "<tên> đang hỗ trợ bạn". Only that person answers; their messages are `role: STAFF` with their name as `author`, and the customer gets a notification (`/assistant?conversation=`).
- **Release**: back to `OPEN`, the assistant answers again, and the conversation leaves the inbox until it is handed over again.
- **Close**: `CLOSED` for good, by the holder or anyone while nobody holds it. Writing to it answers `CONVERSATION_STATUS_CONFLICT`: start a new conversation.
- **The owner reads, staff answer** (decided 2026-11-30): the inbox routes accept the owner and staff with `CUSTOMER_CARE`; take over, answer, release and close are refused to the owner (403), so `conversation.hotel_staff_id` is always the person answering and no column was added.
- Both sides poll (~5 s, decision C7): the customer `GET /conversations/:id`, the inbox its list and the open conversation. `Conversation` and `ConversationSummary` carry `hotel` and `handledBy` (the staff member's name).

| Method | Path | Who | Body / query | Answer |
|---|---|---|---|---|
| POST | `/conversations/:id/escalate` | Customer (own) | `{ hotelId?, reason? }` (`escalateConversationSchema`; `hotelId` may be left out once the conversation has a hotel) | `Conversation` (`ESCALATED`) |
| GET | `/hotels/:hotelId/conversations` | Owner, staff with `CUSTOMER_CARE` | `?tab=waiting\|mine\|handling\|closed&page&pageSize` (`hotelConversationListQuerySchema`) | `HotelConversationSummary[]` + `meta` (newest activity first; `awaitingReply`, `reason`, `lastMessage`) |
| GET | `/hotels/:hotelId/conversations/:id` | same | | `HotelConversation` (every message, the assistant's part included) |
| POST | `/hotels/:hotelId/conversations/:id/take-over` | Staff with `CUSTOMER_CARE` | | `HotelConversation` |
| POST | `/hotels/:hotelId/conversations/:id/messages` | the staff member holding it | `{ content }` (`staffMessageSchema`) | 201 `AssistantMessage` (`STAFF`) |
| POST | `/hotels/:hotelId/conversations/:id/release` | the staff member holding it | | `HotelConversation` (`OPEN`) |
| POST | `/hotels/:hotelId/conversations/:id/close` | the holder, or anyone while nobody holds it | | `HotelConversation` (`CLOSED`) |

Web: the staff inbox is `/staff/inbox` (tabs, the list beside the open conversation, "Nhận xử lý", "Trả lại trợ lý AI", "Kết thúc", the reply box; the sidebar badge counts the waiting ones). The customer's "Gặp nhân viên" button and the `STAFF` bubbles in the chat are for the customer chat screens.

## What the assistant can do

The model is given ten tools, all read-only but the hand-over, each going through the same service and validation as the matching public endpoint. Booking and cancelling are only proposed; the customer's click does them.

| Tool | Does | Same as |
|---|---|---|
| `search_hotels` | Hotels with free rooms for a stay, **the customer's recommendations first**, then by stars, price and name. The model gives `pricePerNightMax` as the customer said it; the code multiplies it by the nights into `priceMax` (2026-11-27: asking the model to do it was not reliable) | `GET /hotels` |
| `recommend_hotels` | The customer's recommendation list, optionally for one city | `GET /me/recommendations` |
| `get_hotel_rooms` | A hotel's description, amenities, cancellation policy, add-ons (with `prebookable`) and room types, priced when dates are given | `GET /hotels/:id/listing` |
| `propose_booking` | Prices one or several room types (`items`, within the booking limits in force) for a stay, with an optional voucher `code`, `pointsToUse` and prebookable `addOns`, and checks it could be booked; makes the proposal | `POST /bookings/discount-quote` and the checks of `POST /bookings` |
| `ask_trip_details` | Looks up nothing: shows the stay picker (`askTrip`) under the reply, filled with what the customer already said, instead of asking for the dates in words | none |
| `my_vouchers` | The customer's usable codes: discount, cap, minimum, expiry, the hotel they apply at | `GET /me/vouchers?active=true` |
| `my_wallet` | Wallet balance, StayMiles points, their value and the tier (points null when no programme runs) | `GET /me/wallet`, `GET /me/loyalty` |
| `my_bookings` | The customer's bookings by tab or all: code, hotel, dates, status, payment status, total | `GET /me/bookings` |
| `propose_cancellation` | Prices cancelling one of the customer's bookings, found by its code among their own; makes the cancellation proposal | `GET /bookings/:id/cancellation-quote` |
| `escalate_to_staff` | Hands the conversation to one hotel's staff (a hotel of the conversation or of the customer's bookings) with a one-line reason; done when the turn is stored, so a failed turn hands nothing over | `POST /conversations/:id/escalate` |
| `search_knowledge` | Passages of the knowledge base (SRS 3.4.5): the platform's articles (policies, payment, wallet, StayMiles, disputes) and, with `hotelId`, that hotel's description and room types; by meaning (pgvector) when the model is reachable, else by words. The answer's `sources` list what was used. While the admin keeps `groundedAnswers` on, the instructions require it for any policy question | `GET /admin/knowledge/search` |

Every call is logged in `ai_function_call` (arguments, result, duration) against the reply it led to, and every model call in `ai_usage` against the customer.

**Ids never reach the customer.** The ids of hotels, room types and proposals shown earlier are handed to the model as lookup data in its system instruction, not in its own past turns (written there, the model learned to copy such notes, ids and all, into its answers). An answer is also cleaned before it is stored, and when stored answers are read back, of any line that looks like an internal note (`[Đã hiển thị …]`, a bracketed line with `hotelId=`, `roomTypeId=` or a UUID): `backend/src/modules/assistant/assistant-text.ts`.
