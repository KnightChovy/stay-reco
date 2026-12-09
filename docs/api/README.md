# API reference by user role

Each endpoint is described **once**, on the page of the role that uses it most; other pages link to it. Rules for every API (envelope, error codes, pagination, tokens) are in [../api-guide.md](../api-guide.md); business decisions and change history are in [../phases/](../phases/).

| Page | Used by | Content |
|---|---|---|
| [auth.md](./auth.md) | Every role | Sign-up, sign-in, OTP, refresh, sessions, passwords, invitations |
| [partner.md](./partner.md) | Partner (`HOTEL_PARTNER`) | Catalog, hotels, images, room types, rooms, staff, verification requests, wallet, withdrawals |
| [staff.md](./staff.md) | Hotel staff (`HOTEL_STAFF`) | What staff can read, front desk (check-in, check-out, no-show, rooms), change requests; the 5 permission groups |
| [manager.md](./manager.md) | Platform manager (`PLATFORM_MANAGER`) | Verification queue, decisions, re-verification; withdrawal queue, platform figures, hotels, compliance cases (draft) |
| [admin.md](./admin.md) | Admin (`ADMIN`) | Dashboard, users, account suspension, partners' commission rate, suspension requests, system logs, transactions, payment settings (draft) |
| [customer.md](./customer.md) | Customer (`CUSTOMER`) | Search, booking, cancellation, change requests, notifications (every role) |
| [partner-dashboard.md](./partner-dashboard.md) | Partner, hotel staff | Dashboard: action items, today, KPIs, chart, occupancy forecast (draft) |
| [reviews.md](./reviews.md) | Customer, partner, hotel staff, public | Post-stay reviews: rating criteria, writing and editing a review, a hotel's reviews and rating figures, hiding a review |
| [promotions.md](./promotions.md) | Customer, partner, hotel staff | Discount campaigns, personal voucher codes, the discount quote and what a booking is charged |
| [loyalty.md](./loyalty.md) | Customer | Loyalty points: the balance and tier, earning at check-out, spending on a booking, the points history |
| [customer-wallet.md](./customer-wallet.md) | Customer | The customer wallet: balance, movements, paying a whole booking from it, and saved preferences |
| [onboarding.md](./onboarding.md) | Customer | First-login preferences (destinations, who they travel with, hotels, views, budget) and the platform's welcome voucher |
| [add-ons.md](./add-ons.md) | Partner, hotel staff, customer | Services sold on top of the room: the catalogue, booking them with the stay, front-desk add-ons collected at check-out |
| [marketing.md](./marketing.md) | Partner, hotel staff | AI marketing: the brand voice, drafts the owner approves, the posting calendar, publishing to Facebook and Instagram, and what it all cost |
| [assistant.md](./assistant.md) | Customer, public | Personal hotel recommendations from the trained model, and the chat assistant that searches, recommends and proposes bookings the customer confirms |

How to read each endpoint table:

- The **Response** column is the content of `data` in the envelope `{ success, message, data, meta? }`.
- **Access**: *owner* = the partner who owns the hotel; *member* = the owner or a staff member assigned to that hotel. Outsiders get the 404 of the resource itself (they cannot tell whether it exists); staff without the right get 403.
- Names in parentheses (for example `createHotelSchema`, `Hotel`) are zod schemas and TypeScript types from `@stayreco/shared`: use them instead of redefining them.

Adding an endpoint: write it on the matching role page (in the same PR as the code), add new error codes to [api-guide.md §4.3](../api-guide.md#43-error-codes), and add a row to the phase *Changelog*.
