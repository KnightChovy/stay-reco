# First-login preferences and the welcome voucher

> Rules for every API: [api-guide.md](../api-guide.md). Design and decisions W1–W12: [design/onboarding-welcome-voucher.md](../design/onboarding-welcome-voucher.md). Money: [money-rules.md §2.1, §5.4](../money-rules.md).

When a customer signs in, the frontend asks `GET /me/onboarding`. On `NEW` it shows a screen to pick destinations, then who the customer usually travels with and a price range (these three are required, together), then the optional room amenities and views, and last the hotels that fit those answers. Finishing saves the picks as the customer's preferences and gives them a **welcome voucher** from the platform. A new customer cannot skip it (W12).

```
NEW ──────────────finish──────────────→ COMPLETED
SKIPPED (an account from before) ──finish──┘
```

`NEW` is a customer who has not answered and has no stay. `SKIPPED` is only an account that skipped before skipping was removed (2026-11-26), or a guest who stayed before onboarding existed; it is never reached from `NEW` any more.

## Endpoints

| Method | Path | Who | Body | Answer |
|---|---|---|---|---|
| GET | `/me/onboarding` | customer | | `Onboarding` |
| GET | `/me/onboarding/hotels` | customer | `?cities=&travelParty=&travelStyles=&roomAmenities=&viewIds=&budgetPerNight=` (`onboardingHotelsQuerySchema`, lists repeated) | `OnboardingHotelSuggestion[]` |
| POST | `/me/onboarding` | customer | `completeOnboardingSchema` | `Onboarding` (200) |
| POST | `/me/onboarding/skip` | customer | | always 403 `ONBOARDING_REQUIRED` (skipping was removed 2026-11-26) |

```jsonc
// GET /me/onboarding
{
  "status": "NEW",                       // NEW | SKIPPED | COMPLETED
  "options": {                           // null once COMPLETED
    "destinations": [ { "city": "Đà Nẵng", "hotels": 4, "imageUrl": "https://…" } ],
    "hotels": [ { "id": "…", "name": "An Nhiên Riverside", "city": "Đà Nẵng", "starRating": 4,
                  "imageUrl": "https://…", "rating": 4.6, "reviewCount": 12 } ],   // kept for older apps; the screen uses /hotels
    "views": [ { "id": "…", "name": "Hướng biển", "icon": "waves", "category": "Tầm nhìn" } ]
  },
  "voucher": null                        // the welcome code once issued, shaped as in GET /me/vouchers
}

// GET /me/onboarding/hotels?cities=Đà Nẵng&travelParty=couple&roomAmenities=pool&budgetPerNight=2000000
[ { "id": "…", "name": "Sơn Trà Resort & Spa", "city": "Đà Nẵng", "starRating": 4, "imageUrl": "https://…",
    "rating": 4.1, "reviewCount": 118,
    "matches": ["Hồ bơi"],   // what of the answers it fits, for the card
    "pricePerNightFrom": 2600000, "overBudget": false } ]   // up to 12, best fit first

// POST /me/onboarding  (cities, travelParty and budgetPerNight required; the rest optional)
{ "cities": ["Đà Nẵng"], "hotelIds": ["…"], "viewIds": ["…"],
  "travelParty": "couple", "roomAmenities": ["pool", "breakfast"],
  "budgetMin": 500000, "budgetPerNight": 2000000 }   // the price range; budgetMin left out when it starts at the cheapest
```

## What the frontend needs to know

- **A new customer must finish it** (decided 2026-11-26): the recommendations of a customer with no stays start from these answers. `POST /me/onboarding/skip` answers `403 ONBOARDING_REQUIRED`; the web shows the screen on `NEW` with no "Để sau" and Escape does not close it, and the app sends a `NEW` customer to it before the tabs. `SKIPPED` remains only for accounts that skipped before and for guests from before onboarding: their account page still offers it, and that screen can be closed.
- **When to show it.** After sign-in, on `status: "NEW"` only. A customer with no answer saved who has already completed a stay (an account from before onboarding) reads `SKIPPED`, not `NEW`: the screen is for newcomers, and the account page still offers it. Offer it again from the account page on `SKIPPED`; finishing it then still earns the code. On `COMPLETED` the picks are edited on `/account/preferences` (`PUT /me/preferences`).
- **The order of the screen: destinations, then taste, then hotels.** Hotels come last so a customer cannot pick one that contradicts what they just said (a resort lover ticking three homestays, decision W11). The hotel step asks `GET /me/onboarding/hotels` with the answers given so far; when the customer goes back and changes one, drop the hotels they had ticked, since those were offered for the old answers.
- **Hotels that fit the answers** (`GET /me/onboarding/hotels`):
  - Only bookable hotels in the cities picked; every city when none was picked.
  - A hotel is of a style when it lists every amenity of that style, hotel or room amenities (changed 2026-12-08; the text of the listing is no longer read): `resort` = Hồ bơi + Spa & massage, `business` = Wi-Fi miễn phí + Bàn làm việc + Lễ tân 24/7, `family` = Khu vui chơi trẻ em. The rule is `HOTEL_STYLES` in `backend/src/modules/onboarding/onboarding-taste.ts` and `STYLE_AMENITIES` in `recommender/styles.py`: change both together.
  - The styles asked for are `wantedStyles(travelStyles, travelParty)`: `travelParty=family` asks for `family` hotels; `travelStyles` (still sent by the mobile app and kept from older answers) counts when it is one of the three styles. With a style asked for, only hotels of it are offered. With none, a room amenity or view picked decides; with nothing picked, every hotel is offered.
  - Ranked by fit: style, then each amenity and view picked that the hotel has, then rating, reviews and name. `matches` lists them in words for the card (amenities, never a style's name).
  - `travelParty` also decides the room: the price compared with the budget is that of the cheapest room type holding the party (solo 1 guest, couple 2, family and group 3 or more, `PARTY_ROOMS`), and a hotel with no such room comes last.
  - A hotel whose cheapest night is more than 20% over `budgetPerNight` comes last with `overBudget: true` (the recommender's `BUDGET_SLACK`).
  - At most 12. An empty list means nothing fits: say so and let the customer finish without a hotel.
- **Three required answers** (plan "Sở thích du lịch và gợi ý", Q1/Q3, 2026-12-03; replaced "any 3 picks"): at least one city, `travelParty` (`solo`, `couple`, `family`, `group`; replaced the travel-style question 2026-12-08, a client that still sends `travelStyles` passes with it instead) and `budgetPerNight` (the top of the price range). A missing one is `400 VALIDATION_ERROR` with `details[].field` `cities`, `travelParty` or `budgetPerNight` (`message: "required"`). `budgetMin` (the bottom of the range) is optional and must be below `budgetPerNight` (`field: "budgetMin"`). Room amenities, views and hotels stay optional. The rule is `requiredPreferenceAnswers` in `@stayreco/shared`, the one `PUT /me/preferences` applies too.
- **What is offered.** Destinations, hotels and views come from `options`: only bookable hotels and their cities, and the catalog amenities of the **Tầm nhìn** category. Sending anything else is `400 VALIDATION_ERROR`, with `details[].field` such as `cities.0`. Travel styles and room amenities are the frontend's own lists, the same ids `/account/preferences` uses (`resort`, `pool`, …); lowercase letters, digits and hyphens.
- **Where the picks go** (`customer_preference`, comma-separated lists as `/account/preferences` writes them):

  | Key | From | Note |
  |---|---|---|
  | `favouriteCity` | `cities[0]` | the single city `/account/preferences` shows |
  | `preferredCities` | `cities` | all of them |
  | `likedHotels` | `hotelIds` | |
  | `preferredViews` | `viewIds` | amenity ids |
  | `travelParty`, `travelStyles`, `roomAmenities` | as sent | same keys as `/account/preferences` |
  | `budgetPerNight` | `budgetPerNight` | top of the price range, whole dong |
  | `budgetMin` | `budgetMin` | bottom of the price range, whole dong; removed when left out |
  | `onboardingStatus`, `onboardingAt` | | `COMPLETED` / `SKIPPED`, and when |

  A list left out leaves its key as it was.
- **The welcome voucher** is in the answer of `POST /me/onboarding`, so the screen can show the code at once. It also appears in `GET /me/vouchers` and in an in-app notification linking to `/account/rewards`.
  - Defaults: **5 %** of the rooms, at most **200,000 ₫**, on a stay of at least **500,000 ₫**, valid **30 days**, at every hotel.
  - The customer types it at checkout like any code. `hotelId: null` on it means "any hotel".
  - **One per customer, ever.** A second `POST /me/onboarding` answers `409 ONBOARDING_ALREADY_COMPLETED`.
- **Who pays.** The platform pays, out of its commission (money-rules §2.1, §5.4): the hotel nets exactly what it would have without the code. Nothing changes for the hotel's screens.

## Errors

| Code | HTTP | When |
|---|---|---|
| `VALIDATION_ERROR` | 400 | Fewer than 3 picks; a city, hotel or view that was not offered; a list with duplicates or more than 20 items; on `/hotels`, a style or amenity id that is not lowercase letters, digits and hyphens, or a view id that is not a UUID |
| `ONBOARDING_ALREADY_COMPLETED` | 409 | Finishing or skipping after it was completed |
