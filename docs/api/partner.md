# API: Hotel partner (`HOTEL_PARTNER`)

> FE screens: `partner/*`. Business decisions (D1–D13) and history: [phases/phase-1-hotel-onboarding.md](../phases/phase-1-hotel-onboarding.md). Rules for every API: [api-guide.md](../api-guide.md).
> Every hotel-scoped route checks access per hotel (`HotelAccessGuard`): *owner* = the owning partner, *member* = the owner or an assigned staff member. A partner can have **several hotels**.
> **Suspended partners** (`partner_status = SUSPENDED`) can still read their hotels, but every create or update returns `403 PARTNER_SUSPENDED`.

## Main flow: listing a hotel

1. `GET /me/hotels` to show the hotel list; if empty, offer to create one.
2. `POST /hotels` → the hotel is `DRAFT`.
3. `GET /amenities`, `GET /bed-types` to build the pickers; `PUT /hotels/:id/amenities`, `PUT /hotels/:id/policies`.
4. `POST /hotels/:id/images` (the first image becomes the cover; change it with `PATCH /hotel-images/:id { isCover: true }`).
5. `PUT /hotels/:id/room-config` (**required before creating rooms**).
6. `POST /hotels/:id/room-types`, room type images with `POST /room-types/:id/images`, then the rooms: `POST /hotels/:id/rooms/bulk` for a range of one room type ("101-120"), or `POST /hotels/:id/rooms` one by one.
7. Verification wizard: for **each** document call `POST /uploads/verification-documents` → get a `fileId`; step 4 sends `POST /hotels/:id/verification-requests` with those `fileId`s → the hotel is `PENDING_VERIFICATION`.
8. Follow the result: `GET /hotels/:id/verification-requests` (history, reasons). When rejected or asked for changes the hotel goes back to `DRAFT`: edit it and submit again (a new request). Every result is also emailed.
9. Approved: the hotel is `ACTIVE` (verified) but **not on sale yet** (since 2026-12-13). The owner puts it on sale now or schedules it ([Going on sale](#going-on-sale)).

**Shortcut: steps 2–6 from one Excel file** (see [Import from Excel](#import-from-excel)): the partner fills the onboarding workbook and uploads it; the hotel is created `DRAFT` with its rooms, and the verification information is kept as a draft that prefills steps 1–3 of the wizard. Documents are then added to the draft, several files at a time, and the draft is submitted for review; images are added in the UI.

**File uploads**: `multipart/form-data`, the file field is named `file`; text fields sent with it are strings (`isCover: "true"`).

```ts
const form = new FormData();
form.append('file', file);            // File from <input type="file">
form.append('isCover', 'true');
const { data } = await api.post(`/hotels/${hotelId}/images`, form);
```

## Catalog (public, no token)

| Method | Path | Response |
|---|---|---|
| GET | `/amenities` | `Amenity[]`: name and group (`category`) in Vietnamese, `icon` is a `lucide-react` icon name (for example `wifi`, `waves`) |
| GET | `/bed-types` | `BedType[]` |

## Hotels

| Method | Path | Access | Body | Response |
|---|---|---|---|---|
| GET | `/me/hotels` | partner (owned hotels), staff (assigned hotel) | | `HotelSummary[]` (`myRole`: `OWNER` / `STAFF`) |
| POST | `/hotels` | HOTEL_PARTNER | `createHotelSchema` | `Hotel` (201), `DRAFT` |
| GET | `/hotels/:hotelId` | member | | `Hotel` |
| PATCH | `/hotels/:hotelId` | owner | `updateHotelSchema` | `Hotel` |
| PUT | `/hotels/:hotelId/amenities` | owner | `{ amenityIds: string[] }` (`hotelAmenitiesSchema`) | `Hotel` |
| PUT | `/hotels/:hotelId/policies` | owner | `{ policies: Record<string, string> }` (`hotelPoliciesSchema`) | `Hotel` |
| PUT | `/hotels/:hotelId/room-config` | owner | `{ totalRooms, basePrice }` (`roomConfigSchema`) | `Hotel` |
| POST | `/hotels/:hotelId/images` | owner | multipart `file`, `caption?`, `isCover?` (`uploadHotelImageSchema`) | `HotelImage` (201) |
| PATCH | `/hotel-images/:id` | owner | `{ caption?, isCover?: true, sortOrder? }` (`updateHotelImageSchema`) | `HotelImage` |
| DELETE | `/hotel-images/:id` | owner | | 204 |

- **No duplicates** (added 2026-12-15): a partner cannot have two hotels with the same name, address and city; case, accents (`đ` = `d`), punctuation and spacing are ignored, and hotels of every status count (an `INACTIVE` one is reopened, not created again). `POST /hotels`, a `PATCH` that changes the name, address or city, and the Excel import (dry run included) return `409 HOTEL_DUPLICATE` with the existing hotel id in `details[0].message` (`{ field: "hotelId" }`). Hotels of other partners are not compared, so whoever registers first cannot block the real owner.
- `PATCH /hotels/:hotelId`: only the fields sent change; send `null` to clear an optional field (`description`, `latitude`, `longitude`, `starRating`, `phone`, `website`, `checkInTime`, `checkOutTime`). Phone numbers are at most 20 characters; websites must be `http(s)`; `latitude` and `longitude` go together. Check-in / check-out times are `"HH:mm"`.
- `PUT .../amenities` and `PUT .../policies` **replace the whole list** (keys not sent are removed). Policy keys are snake_case (`cancellation`, `children`). Unknown amenity ids return `VALIDATION_ERROR` (field `amenityIds`).
- `PUT .../room-config`: one config per hotel; a `totalRooms` below the current room count returns `ROOM_LIMIT_REACHED`.
- **Images** (rules in `UPLOAD_RULES`): JPG/PNG/WebP, at most 10 MB, at most 30 images per hotel (`IMAGE_LIMIT_REACHED`). The file type is read from the content, not the file name. There is always exactly one cover: the first image becomes the cover, `isCover: true` moves the cover to that image, and deleting the cover promotes the next image (by `sortOrder`). An image that does not exist or is not in one of the caller's hotels returns `IMAGE_NOT_FOUND`. Without a Cloudinary config uploads return `503 UPLOAD_UNAVAILABLE`.

## Import from Excel

Decisions I1–I6 (02/12/2026): information first, documents later. The workbook replaces typing steps 2–6 by hand; it never submits the verification request: the partner adds the documents to the draft and submits it.

| Method | Path | Access | Query / body | Response |
|---|---|---|---|---|
| GET | `/hotels/import/template` | HOTEL_PARTNER | `example=true` fills it with a sample hotel | `.xlsx` file |
| POST | `/hotels/import` | HOTEL_PARTNER | multipart `file` (.xlsx, at most 2 MB); `?dryRun=true` only checks | `HotelImportResult` (201) |
| POST | `/hotels/:hotelId/import` | owner | same | `HotelImportResult` (201) |
| GET | `/hotels/:hotelId/verification-draft` | owner | | `VerificationDraft` |
| POST | `/hotels/:hotelId/verification-draft/documents` | owner | multipart `files` (repeated, 1–10 files) | `DraftDocumentUpload` (201) |
| PATCH | `/hotels/:hotelId/verification-draft/documents/:documentId` | owner | `{ documentType }` (`updateDraftDocumentSchema`) | `DraftDocuments` |
| DELETE | `/hotels/:hotelId/verification-draft/documents/:documentId` | owner | | `DraftDocuments` |
| POST | `/hotels/:hotelId/verification-draft/submit` | owner | `{ commitment: true }` (`submitVerificationDraftSchema`) | `VerificationRequest` (201) |

- **Sheets**: `Hướng dẫn` (guide), `Khách sạn` (one field per row, value in column C), `Loại phòng` (one room type per row), `Phòng` (one range of rooms per row, e.g. `101-110, 115`), `Xác minh` (legal entity, bank account, property), `Danh mục` (amenities **ticked**, not typed: one amenity per row with its group, a `Khách sạn` column for the hotel and 20 columns for the room types, the n-th one being the room type of row n + 1 of `Loại phòng`, whose name its header shows by formula (blank and greyed out while that row is empty); each cell is a ✓ drop-down, and `x`, `TRUE`, `1`, `có` also count as ticked, anything else is an error at that cell), `Danh mục giường` (the bed type names). Beds are written `Giường đôi x1; Giường đơn x2`. Value cells are text, so leading zeros stay.
- **All or nothing**: the whole workbook is checked first. Any problem returns `400 VALIDATION_ERROR` with `details[]` = `{ field: "<sheet>!<cell>", message }`; messages are in Vietnamese, ready to show the partner as they are. Nothing is written.
- **Warnings** do not block: required verification fields left empty (`draft.missing`), no room type yet, or a physical room count different from `totalRooms`.
- **Verification draft**: what the `Xác minh` sheet gives is kept on the hotel. `GET .../verification-draft` returns it to prefill the wizard (the account number in full, for the owner; it is stored encrypted) with `missing` = required fields still empty, plus `documents` and `missingDocuments` (required types without a file). The wizard can still be used instead: any submitted request clears the draft.
- **Import again** (`POST /hotels/:hotelId/import`): only while the hotel is `DRAFT` and has no bookings, otherwise `409 HOTEL_STATUS_CONFLICT`. Hotel details, amenities, policies, cancellation and late check-out rules, rooms and the draft are replaced by the workbook (an empty cell clears the field). Room types are matched by name: a matched type keeps its id and photos; a type no longer in the workbook is removed with its photos. Hotel images are not touched.
- **Same hotel twice**: a workbook whose hotel name, address and city match another hotel of the partner returns `409 HOTEL_DUPLICATE`, already on the dry run, with that hotel id in `details[0].message`: offer to import over it (`POST /hotels/:hotelId/import`, if it is still `DRAFT`) instead. Importing over a hotel never counts the hotel itself.
- A file that is not a real .xlsx (checked from its content), or an archive too large once unpacked, returns `400 UPLOAD_INVALID_FILE`.
- **Documents of the draft**: PDF/JPG/PNG, 10 MB each, only while the hotel is `DRAFT` (else `409 HOTEL_STATUS_CONFLICT`); add them as often as needed. The type of each file is guessed from its name, accents or not (`Giấy phép kinh doanh.pdf` / `GPKD` → `BUSINESS_LICENSE`, `PCCC` → `FIRE_SAFETY`, `ANTT` / `an ninh trật tự` → `SECURITY_CERTIFICATE`, `CCCD` → `ID_CARD`, `hạng sao` → `OTHER`); `uploaded[].guessed: false` means nothing matched and the file was kept as `OTHER`, so ask the partner to pick the type (`PATCH`). **One file per type**: a new file takes the place of the old one (its name is in `replaced`), and so does a `PATCH` to a type that already has a file; `OTHER` files add up; at most 10 files (`MAX_DRAFT_DOCUMENTS`, else `400 VALIDATION_ERROR` on `files`). Two files of one type in a single upload are refused (`400 VALIDATION_ERROR`, `details[].field` = `files.<index>`, Vietnamese message) and nothing is stored. A document id from another hotel is `404 VERIFICATION_NOT_FOUND`.
- **Submit the draft** (`POST .../verification-draft/submit`): the same request as the wizard's, built from the draft. Required fields still empty return `400 VALIDATION_ERROR` with `details[].field` = `legal.taxCode` etc.; missing required documents return `400 VERIFICATION_DOCUMENTS_MISSING`. On success the hotel becomes `PENDING_VERIFICATION` and the draft is cleared.

```ts
const form = new FormData();
form.append('file', file);                                  // the .xlsx from <input type="file">
const check = await api.post('/hotels/import?dryRun=true', form);   // show errors / warnings
const { data } = await api.post('/hotels/import', form);            // data.hotelId: the DRAFT hotel

const docs = new FormData();
for (const f of input.files) docs.append('files', f);       // <input type="file" multiple>
const added = await api.post(`/hotels/${hotelId}/verification-draft/documents`, docs);
// added.data.uploaded[i].guessed === false → let the partner choose the type (PATCH)
await api.post(`/hotels/${hotelId}/verification-draft/submit`, { commitment: true });
```

## Room types and rooms

| Method | Path | Access | Body / Query | Response |
|---|---|---|---|---|
| GET | `/hotels/:hotelId/room-types` | member | | `RoomType[]` |
| POST | `/hotels/:hotelId/room-types` | owner | `createRoomTypeSchema` | `RoomType` (201) |
| GET | `/room-types/:id` | member | | `RoomType` |
| PATCH | `/room-types/:id` | owner | `updateRoomTypeSchema` | `RoomType` |
| DELETE | `/room-types/:id` | owner | | 204 (`ROOM_TYPE_IN_USE` while it still has rooms or bookings) |
| POST | `/room-types/:id/images` | owner | multipart `file`, `caption?` (`uploadRoomTypeImageSchema`) | `RoomTypeImage` (201) |
| PATCH | `/room-type-images/:id` | owner | `{ caption?, sortOrder? }` (`updateRoomTypeImageSchema`) | `RoomTypeImage` |
| DELETE | `/room-type-images/:id` | owner | | 204 |
| GET | `/hotels/:hotelId/rooms` | member | `?roomTypeId=&status=&search=&sort=&page=&pageSize=` (`roomListQuerySchema`) | `Room[]` + `meta` |
| POST | `/hotels/:hotelId/rooms` | owner | `createRoomSchema` | `Room` (201) |
| POST | `/hotels/:hotelId/rooms/bulk` | owner | `{ roomTypeId, rooms, floor?, notes? }` (`createRoomsBulkSchema`) | `Room[]` (201) |
| PATCH | `/rooms/:id` | owner | `updateRoomSchema` | `Room` |
| POST | `/rooms/:id/lock` | owner; staff with `FRONT_DESK` | `{ reason?, force? }` (`lockRoomSchema`) | `Room` (`MAINTENANCE`) |
| POST | `/rooms/:id/unlock` | owner; staff with `FRONT_DESK` | | `Room` (`AVAILABLE`) |

- **Room types**: `basePrice` is the nightly price before seasonal price rules. In `PATCH`, sending `beds` / `amenityIds` **replaces the whole list**, leaving them out keeps them; `description: null` clears it. Unknown bed types or amenities return `VALIDATION_ERROR` (field `beds` / `amenityIds`). `areaSqm` has at most 2 decimals. Room type images work like hotel images but have no cover (shown by `sortOrder`), at most 30 images. `basePrice` is `null` only for room types created outside the API; `PATCH basePrice` recreates the base price.
- **Rooms**: the room config must exist first; the room count cannot exceed `totalRooms` (`ROOM_LIMIT_REACHED`). Room numbers are unique within a hotel, case-insensitive (`ROOM_NUMBER_TAKEN`). `roomTypeId` must belong to the same hotel (`ROOM_TYPE_NOT_FOUND`). The status cannot be changed with `PATCH`.
- **Many rooms at once** (`POST /hotels/:hotelId/rooms/bulk`, added 2026-11-29): one room type, `rooms` naming them with ranges allowed, separated by commas, semicolons or new lines: `"101-120, 125"`, `"A01-A05"` (a prefix is kept, and a leading 0 keeps the width: `01-10` → 01…10), `"B-12"` (a hyphen that is not a range of numbers is part of the number). At most 500 (`ROOMS_BULK_MAX`); `floor` and `notes` go on every room. The same rules as one at a time and **all of them or none**: a range going down, a prefix that changes, a number written twice (case-insensitive) or longer than 20 characters is `400 VALIDATION_ERROR` on `rooms`; more rooms than `totalRooms` allows is `ROOM_LIMIT_REACHED` (the message says how many more fit); numbers the hotel already has are `ROOM_NUMBER_TAKEN`, every one of them in `details[0].message`. The answer is the rooms created, in room-number order. `expandRoomNumbers(text)` from `@stayreco/shared` gives the same list (or the same `problem`) in the browser, to preview what will be created before sending.
- **Room list**: `search` matches the room number literally; `sort` is one of `ROOM_SORTS`: `room-number-asc` (default), `room-number-desc`, `floor-asc`, `floor-desc`. Room numbers sort in natural number order: `9`, `101`, `1001`.
- **Lock / unlock**: only `AVAILABLE` rooms can be booked. Locking sets `MAINTENANCE` (an `OCCUPIED` room cannot be locked); unlocking only applies to a locked room. Invalid cases return `ROOM_NOT_LOCKABLE`. The owner or staff with `FRONT_DESK` (not while the partner is suspended) can do both (decision 2026-12-06). Both are written to the audit log (with the lock reason).
- **Booked nights of a locked room** (decision 2026-12-06, [money-rules §7.5](../money-rules.md)): locking moves the nights booked or held on the room from today on to other rooms of its type that are free that night (one room for the whole stay when possible). A room closed for sale that night is taken first, and its closure moves to the locked room, so the number on sale stays as set, also after the unlock. When some night has no other room, nothing changes and `409 ROOM_LOCK_SHORTAGE` lists `{ field: "force", message: "<date>: <code> has no other room" }` per night; send `force: true` to lock anyway (a real breakdown). Those nights stay on the locked room and check-in cannot give it: the front desk can upgrade the guest at check-in, otherwise the hotel cancels for no room (below). The action item `BOOKINGS_SHORT_OF_ROOMS` lists them until they are resolved or a room of the type is free for them (the room unlocked, another stay cancelled). The audit row keeps the moves and the accepted shortage.

## Staff

Invite staff with `POST /auth/invitations/staff` ([auth.md](./auth.md)). The invited person sets a password on the `/accept-invitation` page.

| Method | Path | Access | Body | Response |
|---|---|---|---|---|
| GET | `/hotels/:hotelId/staff` | owner (also while suspended) | | `StaffMember[]` (includes pending invitations, `INVITED`) |
| PATCH | `/hotel-staff/:id/permissions` | owner | `{ permissions: StaffPermission[] }` (`staffPermissionsSchema`) | `StaffMember` |
| POST | `/hotel-staff/:id/deactivate` | owner | | `StaffMember` |
| POST | `/hotel-staff/:id/activate` | owner | | `StaffMember` |
| DELETE | `/hotel-staff/:id` | owner | | 204: cancels a pending invitation (only while `INVITED`) |

- **Permission groups** (`StaffPermission`): `BOOKING`, `FRONT_DESK`, `CUSTOMER_CARE`, `REFUND`, `MARKETING`. There is no "Accounting" group. `PATCH .../permissions` replaces the whole list (an empty array = read-only) and applies from the staff member's next request. Staff cannot manage other staff, even with all 5 groups.
- **Deactivate**: `ACTIVE → DEACTIVATED` (different from an admin `SUSPENDED`) and revokes every session at once; the staff member's sign-in returns `403 AUTH_ACCOUNT_DEACTIVATED`. **Activate**: `DEACTIVATED → ACTIVE`; old sessions stay revoked. `INVITED` accounts or accounts suspended by an admin return `STAFF_STATUS_CONFLICT` (a partner cannot lift an admin suspension).
- **Cancel an invitation**: only while `INVITED`; the email link stops working (`AUTH_TOKEN_INVALID`) and the email can be invited again (for example after a typo). An account that has been used is never deleted, only deactivated.

## Verification requests (partner side)

| Method | Path | Access | Body | Response |
|---|---|---|---|---|
| POST | `/uploads/verification-documents` | HOTEL_PARTNER | multipart `file` | `UploadedDocument` `{ fileId }` (201): a private file, used when submitting |
| POST | `/hotels/:hotelId/verification-requests` | owner | `submitVerificationSchema` | `VerificationRequest` (201); a first request moves the hotel to `PENDING_VERIFICATION` |
| GET | `/hotels/:hotelId/verification-requests` | owner (also while suspended) | | `VerificationRequest[]` (newest first, with reasons; account and ID card numbers masked `****1234`) |
| GET | `/verification-requests/:id` | hotel owner, platform manager | | `VerificationRequest` (full) |
| GET | `/verification-documents/:id/file` | hotel owner, platform manager | | `VerificationFileLink` `{ url, expiresAt }` |

- **4-step wizard** (body `submitVerificationSchema`): step 1 Legal entity (`legal` and the 3 `beneficiary` fields), step 2 Property (`property`), step 3 Documents (`documents`), step 4 Confirmation (`commitment: true`). Do **not** send the request type: the backend derives it (`DRAFT` → `INITIAL`; an active hotel asked to re-verify → `RENEWAL`; otherwise `UPDATE`).
- **Documents**: business license, fire safety and security certificates are required (`REQUIRED_VERIFICATION_DOCUMENTS`; missing ones return `VERIFICATION_DOCUMENTS_MISSING`), the rating certificate (`OTHER`) is optional. PDF/JPG/PNG, at most 10 MB, **a different file for each document**. A `fileId` can only be used in requests of the partner who uploaded it (otherwise `VALIDATION_ERROR` at `documents.<i>.fileId`).
- **Submitting again** (after changes were requested or a rejection): the detail of the previous request (`GET /verification-requests/:id`) gives each document's `fileId`; send it back in `documents[].fileId` to keep that file, and upload a new file only for the documents to fix. The history list has no `fileId`.
- A request already waiting returns `VERIFICATION_PENDING`; clicking submit twice still creates one request. A suspended hotel returns `HOTEL_STATUS_CONFLICT`.
- The beneficiary account number is encrypted at rest; the detail shows it in full, the history shows only the last 4 digits (as for the representative's ID card number). Hotel staff cannot read requests (403).
- **Viewing a document**: call `GET /verification-documents/:id/file` (with the Bearer token), get a signed link valid for 5 minutes, then open it in a new tab or use it as the `src` of an `<img>` / `<iframe>`. Ask for a new link each time. Open the tab inside the click handler so the popup is not blocked:

  ```ts
  const tab = window.open('', '_blank');
  const { data } = await api.get(`/verification-documents/${id}/file`);
  tab!.location.href = data.data.url;
  ```

```jsonc
// submitVerificationSchema
{
  "legal": {                           // step 1 (Legal entity)
    "legalName": "…", "taxCode": "…", "businessType": "…",
    "representativeName": "…", "representativeTitle": "…", "representativeIdNumber": "…",
    "contactPhone": "…", "notificationEmail": "…"   // results are emailed here
  },
  "beneficiary": { "bankName": "…", "accountNumber": "…", "accountHolder": "…" },
  "property": {                        // step 2 (Property)
    "tradeName": "…", "propertyType": "…", "starRating": 4, "physicalRooms": 36,
    "propertyManager": "…", "licensedAddress": "…", "landmark": "…",
    "frontDeskHours": "24/7", "surveyNotes": "…"
  },
  "documents": [{ "documentType": "BUSINESS_LICENSE", "fileId": "…" }],   // step 3
  "commitment": true                   // step 4
}
```

## Going on sale

Added 2026-12-13. Approving the first verification request no longer puts the hotel on sale: the owner does, at once or at a scheduled time (the same way a marketing post is scheduled), and may take it off sale again. Customers find and book a hotel only when it is `ACTIVE`, on sale (`isPublished`), and its partner is not suspended: search, hotel pages, recommendations, the assistant and the knowledge search all follow this. Hotels on sale before this change stay on sale. Owner only.

| Method | Path | Body | Answer |
|---|---|---|---|
| GET | `/hotels/:hotelId/publication` | - | `HotelPublication` |
| POST | `/hotels/:hotelId/publish` | `{ publishNow?: true }` or `{ scheduledAt?: ISO date-time }` (`publishHotelSchema`) | `HotelPublication` |
| DELETE | `/hotels/:hotelId/publish` | - | `HotelPublication` (the schedule cancelled) |
| POST | `/hotels/:hotelId/unpublish` | - | `HotelPublication` |

```jsonc
// HotelPublication
{ "status": "ACTIVE", "onSale": false, "isPublished": false,
  "publishAt": "2026-12-20T01:00:00.000Z",   // scheduled; null when not
  "publishedAt": null,                          // when it last went on sale
  "photos": 2, "sellableRoomTypes": 1,
  "missing": [{ "field": "photos", "message": "at least 3 hotel photos; it has 2" }] }   // empty: it can go on sale
```

- **Ready to go on sale** (`HOTEL_PUBLISH_RULES`): the hotel is `ACTIVE`, has at least **3 hotel photos**, and at least one room type with a base price and a room. Otherwise `409 HOTEL_NOT_READY_TO_PUBLISH` with `details` as in `missing`; a hotel not `ACTIVE` (`DRAFT`, waiting for review, suspended) or already on sale → `409 HOTEL_STATUS_CONFLICT`.
- **Now**: `{ "publishNow": true }` ("Mở bán ngay") puts it on sale during the request.
- **Scheduled**: `{ "scheduledAt": "…" }` ("Lên lịch mở bán"): in the future (else `400 VALIDATION_ERROR` "must be in the future") and at most **90 days** ahead. A job checks every minute; when the time comes it checks again that the hotel is ready, puts it on sale and notifies the owner ("Khách sạn … đã mở bán"). A hotel no longer ready then (photos removed) loses the scheduled time and the owner is notified what is missing ("… chưa mở bán được"). Scheduling again replaces the time; `DELETE` cancels it (`409 HOTEL_STATUS_CONFLICT` when nothing is scheduled). Neither field: at the job's next run.
- **Off sale** (`unpublish`, "Tạm ngừng mở bán"): customers no longer find or book it; **bookings already made stay** and are served as usual (check-in, check-out, refunds). It also clears a scheduled time. Not on sale → `409 HOTEL_STATUS_CONFLICT`.
- `Hotel` and `HotelSummary` carry `isPublished` and `publishAt` (the scheduled time, `null` when nothing is scheduled), for the badges of the hotel list ("Đã lên lịch mở bán" without loading each hotel); `Hotel` also has `publishedAt`. Audit: `HOTEL_PUBLISHED` (`scheduled: true` when the job did it), `HOTEL_PUBLISH_SCHEDULED`, `HOTEL_PUBLISH_CANCELLED`, `HOTEL_PUBLISH_FAILED`, `HOTEL_UNPUBLISHED`.

## Pricing rules (phase 2)

A room type's **base price** stays where it is (`basePrice` on the room type, D3). Pricing rules adjust it for some nights or some booking dates (UC64, SRS 3.12.1). Full rules and examples: [money-rules.md §2](../money-rules.md#2-room-prices).

| Method | Path | Access | Body / Query | Response |
|---|---|---|---|---|
| GET | `/hotels/:hotelId/pricing-rules` | member | `?roomTypeId=` | `PricingRule[]` (priority high to low) |
| POST | `/hotels/:hotelId/pricing-rules` | owner | `createPricingRuleSchema` | `PricingRule` (201) |
| PATCH | `/pricing-rules/:id` | owner | `updatePricingRuleSchema` | `PricingRule` |
| DELETE | `/pricing-rules/:id` | owner | | 204 |
| GET | `/room-types/:id/price-preview` | member | `?date=YYYY-MM-DD&bookedOn=YYYY-MM-DD` (`bookedOn` defaults to today) | `PricePreview` |

```jsonc
// createPricingRuleSchema
{ "roomTypeId": "uuid", "name": "Tết 2027",            // name max 100
  "ruleType": "SEASON",                                 // SEASON | EARLY_BIRD | LAST_MINUTE
  "adjustmentType": "PERCENT",                          // SET_PRICE | AMOUNT | PERCENT
  "adjustmentValue": 15,                                // SET_PRICE: new nightly price (> 0); AMOUNT: ± VND; PERCENT: −90 to +300
  "validFrom": "2027-02-01", "validTo": "2027-02-10",   // nights covered; optional for EARLY_BIRD / LAST_MINUTE
  "dayOfWeek": null,                                    // MON…SUN, or null for every day
  "minDaysBefore": null,                                // EARLY_BIRD: booked at least N days (1–365) before check-in
  "maxDaysBefore": null,                                // LAST_MINUTE: booked at most N days (0–30) before check-in
  "priority": 10,                                       // 0–100, higher wins
  "isActive": true }
```

- Per night only **one** rule applies: the active rule with the highest priority that matches the night (dates, weekday) and how early the booking is made; ties go to the newest rule. No stacking. Days before check-in are counted in Asia/Ho_Chi_Minh.
- `SEASON` needs `validFrom` and `validTo` (at most 366 days apart); `EARLY_BIRD` needs `minDaysBefore`; `LAST_MINUTE` needs `maxDaysBefore`. A rule whose result would be ≤ 0 at the current base price is refused (`VALIDATION_ERROR` on `adjustmentValue`); if the base price is lowered later, such a rule is skipped for the night instead of applied. Nightly prices round half up to whole dong (bank transfers have no decimals), base prices included.
- Changes apply to new bookings only; booked prices never change (BR-09).
- `PATCH` validates the rule as a whole after the change, so switching `ruleType` reports the fields the new type needs. A rule of another hotel, or the base price row, answers `PRICING_RULE_NOT_FOUND`; a `roomTypeId` of another hotel answers `ROOM_TYPE_NOT_FOUND`.
- The preview treats `date` as the check-in date, so the days before check-in are `date − bookedOn`.

```jsonc
// PricingRule = createPricingRuleSchema + { "id": "uuid", "createdAt": "…" }
// PricePreview
{ "date": "2027-02-06", "bookedOn": "2026-10-22", "basePrice": 2000000,
  "rule": { "id": "uuid", "name": "Tết 2027" },          // null when the base price applies
  "price": 2300000 }
```

## Availability calendar (phase 2)

UC63, SRS 3.11.7: rooms on sale per room type and day.

| Method | Path | Access | Body / Query | Response |
|---|---|---|---|---|
| GET | `/hotels/:hotelId/availability` | member | `?from=&to=&roomTypeId=` (at most 62 days) | `AvailabilityDay[]` |
| PATCH | `/hotels/:hotelId/availability` | owner | `updateAvailabilitySchema` | `AvailabilityDay[]` for the changed range |

```jsonc
// AvailabilityDay (one per room type and date)
{ "roomTypeId": "uuid", "date": "2026-11-20",
  "totalRooms": 12,        // physical rooms of the type not locked (MAINTENANCE)
  "booked": 5, "held": 1,  // nights sold, nights held for unpaid bookings
  "closed": 2,             // rooms taken off sale by the partner
  "onSale": 4 }            // totalRooms − booked − held − closed

// updateAvailabilitySchema
{ "roomTypeId": "uuid", "from": "2026-11-20", "to": "2026-11-25",   // at most 62 days
  "onSale": 6 }            // rooms to keep on sale each day (0–500); 0 closes the dates
```

- `onSale` in the body means the same as `onSale` in the list: the rooms left to sell after bookings and holds. The backend closes or reopens free rooms to reach it on every day of the range; booked and held nights are never touched. Example: 10 rooms, 3 booked, 1 held → `onSale: 4` closes 2 rooms, `0` closes the 6 free ones.
- If some day has fewer rooms left than `onSale`, nothing changes: `409 AVAILABILITY_BELOW_BOOKED`, with one `details` entry per such day (`{ "field": "onSale", "message": "2026-11-21: at most 3 rooms can be on sale" }`).
- A `roomTypeId` of another hotel answers `ROOM_TYPE_NOT_FOUND`. Bookings, cancellations and holds update the calendar on their own; a hold still counts as `held` until the expiry job releases it, at most a minute after it expires.

## Cancellation policy (phase 2)

| Method | Path | Access | Body | Response |
|---|---|---|---|---|
| PATCH | `/hotels/:hotelId/cancellation-policy` | owner | `{ freeCancellationDays, feePercent }` (`cancellationPolicySchema`) | `Hotel` |

- `freeCancellationDays`: 0–30, or `null` for no free-cancellation period. Guests cancel for free until the hotel's check-in time (14:00 when not set), N days before the check-in date. `feePercent`: 0–100, charged on the amount paid after the deadline. "Non-refundable" = `null` + 100.
- `Hotel` gains `cancellationPolicy: { freeCancellationDays, feePercent }`. Until the partner sets it, the default applies: `{ freeCancellationDays: 1, feePercent: 100 }` (free until the check-in time the day before, then non-refundable). The free-text `policies.cancellation` stays for display.
- The policy is fixed on each booking when it is made (BR-07): changing it never affects existing bookings.

## Late check-out fee (phase 3)

Decisions L1–L8 in [phase-3-operations.md](../phases/phase-3-operations.md). The fee is **collected at the front desk** (cash, card, transfer to the hotel): StayReco computes and records it, no wallet moves and no commission is charged ([money-rules.md](../money-rules.md)).

| Method | Path | Access | Body | Response |
|---|---|---|---|---|
| PATCH | `/hotels/:hotelId/late-checkout-policy` | owner | `{ graceMinutes, cutoffTime, beforeCutoffPercent, afterCutoffPercent }` (`lateCheckoutPolicySchema`) | `Hotel` |
| DELETE | `/hotels/:hotelId/late-checkout-policy` | owner | | `Hotel` |

- `graceMinutes` 0–240: free time after the check-out time (12:00 when the hotel has none). `cutoffTime` `"HH:mm"`. `beforeCutoffPercent`, `afterCutoffPercent` 0–100, whole numbers, the second not below the first.
- The fee, for a guest checking out after the check-out time + grace: the **last night's price** fixed at booking × **rooms** × the percent: `beforeCutoffPercent` before `cutoffTime` on the check-out date, `afterCutoffPercent` from it; a guest leaving a later day pays `afterCutoffPercent` for each day after the check-out date plus the rate of the departure time. Rounded half up to whole dong.
- Example: last night 1,200,000 ₫, 1 room, check-out 12:00, grace 30 min, cutoff 18:00, 50% / 100%. Leaving at 12:20: free. At 15:00: 600,000 ₫. At 19:00: 1,200,000 ₫. The next day at 10:00: 1,200,000 + 600,000 = 1,800,000 ₫.
- `Hotel.lateCheckoutPolicy` shows it; `null` (the default, and after `DELETE`) means no fee. The policy in force **at check-out** applies, not the one at booking time: the fee pays for a service used at the hotel. The hotel page shows it to customers (`HotelListing.hotel.lateCheckoutPolicy`) and the booking confirmation email mentions it.
- The form may start from `SUGGESTED_LATE_CHECKOUT_POLICY` (30 min, 18:00, 50%, 100%).

## Bookings of a hotel (phase 2)

UC57: the partner sees the bookings of the selected hotel, read-only.

| Method | Path | Access | Query | Response |
|---|---|---|---|---|
| GET | `/hotels/:hotelId/bookings` | owner (also while suspended); staff with `BOOKING`, `REFUND` or `FRONT_DESK` | `?status=&paymentStatus=&changeRequest=&checkInFrom=&checkInTo=&search=&sort=&page=&pageSize=` (`hotelBookingsQuerySchema`) | `BookingSummary[]` + `meta` |
| GET | `/bookings/:id` | owner; staff with `BOOKING`, `REFUND` or `FRONT_DESK`; the customer who booked | | `Booking` ([customer.md](./customer.md#types)) |

- `search` matches the booking code, the guest name or a phone number: the booking's contact phone or the customer's account phone, compared on digits from 4 digits, `+84` = `0` (`0905 123 456`, `+84905123456` and `3456` all find `0905123456`). The check-in screen searches the guest's phone with `status=CONFIRMED&status=CHECKED_IN` and the stay dates around today, then opens the chosen booking with `GET .../bookings/lookup?code=`, which records the desk lookup. `sort`: `check-in-asc` (default), `check-in-desc`, `created-desc`.
- `changeRequest=PENDING` (phase 3): bookings with a change request waiting for the hotel.
- Phase 3: the owner can also check guests in and out, mark no-shows, mark rooms cleaned and decide change requests ([staff.md](./staff.md#front-desk-phase-3)); `FRONT_DESK` was added to the staff who can read bookings.

## Refund requests (phase 2)

Slide "08. Cancellation And Refund": when a customer cancels a paid booking with money to refund, the invoice becomes `REFUND_PENDING` and the booking keeps its rooms until the hotel decides.

| Method | Path | Access | Body | Response |
|---|---|---|---|---|
| GET | `/hotels/:hotelId/bookings?paymentStatus=REFUND_PENDING` | owner; staff with `REFUND` | | the refund queue |
| POST | `/bookings/:id/forward-refund` | staff with `REFUND` | `{ note }` | `Booking` |
| POST | `/bookings/:id/approve-refund` | owner | | `Booking` |
| POST | `/bookings/:id/reject-refund` | owner | `{ code, note }` (`rejectRefundSchema`) | `Booking` |
| POST | `/bookings/:id/cancel-for-no-room` | owner (also while suspended); staff with `FRONT_DESK` | `{ reason }` (`cancelForNoRoomSchema`, 1–500) | `Booking` |
| GET | `/bookings/:id/dispute` | owner; any staff of the hotel | | `BookingDispute` (`404 DISPUTE_NOT_FOUND` when none) |
| POST | `/disputes/evidence` | owner; staff | multipart `file` (JPG, PNG, PDF, 10 MB) | `DisputeEvidence` (201): send its `id` within a day, from the same account |
| POST | `/bookings/:id/dispute/respond` | owner; staff with `REFUND` | `{ response, evidence? }` (10–1000; up to 5 ids) | `BookingDispute` |
| GET | `/bookings/:id/dispute/evidence/:evidenceId` | owner; any staff of the hotel | | `EvidenceLink` (5 minutes), the hotel's own files only |
| POST | `/bookings/:id/dispute/evidence` | owner; staff with `REFUND`, when `evidenceRequest.from` is `HOTEL` | `{ note, evidence? }` | `BookingDispute`; `409 DISPUTE_STATUS_CONFLICT` when nothing was asked |

- **Staff** with `REFUND` check the request against the fixed policy and forward it with a note (written to the booking history, shown as `REFUND_FORWARDED` in the timeline). Forwarding is optional: the owner can decide at any time; the owner and staff without `REFUND` get `403 FORBIDDEN` on this route.
- **Approve**: the booking becomes `CANCELLED`, its nights are released, the refund fixed when the customer cancelled (amount paid − cancellation fee) moves from the hotel wallet's pending balance to the customer wallet's available balance (two `REFUND` wallet transactions, keys `refund:<bookingId>:hotel` and `refund:<bookingId>:customer`), the invoice becomes `REFUNDED` or `PARTIALLY_REFUNDED`, and the customer is emailed.
- **Reject**: only for a BR-20 reason, sent as `code`: `DUPLICATE` (already refunded, or a repeated request) or `FRAUD_SUSPECTED` (with the evidence), plus `note` (10–500 characters) with the details. "The booking no longer allows a refund" cannot occur, since a request only waits on a `CONFIRMED` booking. The customer reads the reason and the note (`Booking.refundRejection.reason`), and may take a rejection to StayReco with a dispute (below). The invoice goes back to `PAID`, the booking stays `CONFIRMED`, `Booking.refundRejection` shows `{ reason, at }`, and the customer is emailed the reason. The customer may cancel again, which creates a new request.
- **The guest's history at this hotel** (decision A4, 2026-12-09): a booking read by the hotel (owner or staff) carries `guestHistory: { completed, noShows, cancelled, expired }`, what the same customer's **other** bookings at this hotel came to: stays checked out, no-shows (not the ones a dispute reversed), cancellations by the customer (not the hotel's cancellations for no room, nor guests a dispute found turned away) and holds left to expire. It is evidence for `FRAUD_SUSPECTED`; bookings at other hotels are never counted, and the customer reads `null`.
- A request made **before** the hotel's check-in time on the check-in date and still undecided at that time is approved automatically; a request made after it waits for the partner.
- Deciding a booking that is not `REFUND_PENDING` returns `409 REFUND_STATUS_CONFLICT`. A suspended partner can still approve (money goes back to the customer) but not reject.
- **Cancel for no room** (decision 2026-12-06, [money-rules §7.5](../money-rules.md)): the hotel cannot give the guest a room (a breakdown, a room sold twice) and the front desk could not upgrade them. Only a `CONFIRMED` booking with a `PAID` invoice (`409 BOOKING_STATUS_CONFLICT`); a waiting refund request returns `409 REFUND_DECISION_PENDING` (approve it instead). The booking becomes `CANCELLED`, its nights are released, everything paid moves from the hotel wallet's pending balance to the customer wallet (keys `refund:<bookingId>:hotel` / `:customer`), the invoice becomes `REFUNDED`, and points and codes go back. The commission is still charged as for a stay, from the hotel wallet's **available** balance. No policy violation is recorded; compensation is between the guest and the hotel. `Booking.noRoomCancellation` shows `{ reason, refund, at }` (also `cancelReason`), the timeline `CANCELLED_FOR_NO_ROOM`; the customer is emailed the reason, the owner too when staff cancelled. The revenue statement recognises it as `HOTEL_CANCELLED`.

### Disputes (money-rules §7.4)

A customer who says the hotel did wrong (no room on arrival, a no-show marked on a guest who came, a refund refused) opens a dispute; StayReco decides it. While it is open **the booking is not settled**, so its money stays in the hotel's pending balance. The partner is notified in the app and answers once (`dispute/respond`); a platform manager reads both sides and decides. If StayReco finds for the customer, the refund leaves the hotel wallet (what the booking still holds in pending first, then the available balance, which may go below zero and then holds back withdrawals until later stays cover it), and a compliance case `BOOKING_DISPUTE` is opened on the partner.

The hotel holds the desk and the rooms, so it is the side that proves: attach files to the answer (registration or check-in record, the shift log, a lobby camera still for the time the guest says they came). An answer without a file counts as words only. Each side sees only its own files. When StayReco asks the hotel for more (`evidenceRequest`, notified in the app), the hotel has 48 hours to send a note and files; past that the silence counts for the customer.

## Wallet

*(Draft)* The revenue page (`/partner/revenue`). Money rules behind each movement: [money-rules.md §5](../money-rules.md#5-money-flow-and-wallets).

| Method | Path | Access | Query | Response |
|---|---|---|---|---|
| GET | `/hotels/:hotelId/wallet/transactions` | owner (also while suspended) | `?type=&from=&to=&page=&pageSize=` (`walletTransactionListQuerySchema`) | `WalletTransaction[]` + `meta` |
| GET | `/hotels/:hotelId/beneficiary` | owner (also while suspended) | | `HotelBeneficiary` |

- **Transactions**: the hotel wallet's ledger, newest first. `type` may be repeated (`BOOKING_PAYMENT`, `COMMISSION`, `REFUND`, `SETTLEMENT`, `PAYOUT`, `ADJUSTMENT`); `from` / `to` are Vietnam dates (`YYYY-MM-DD`), each optional and inclusive. `to` before `from`, an unknown type or an impossible date returns `400 VALIDATION_ERROR`. A hotel with no money movement yet has an empty list.
  - `amount` is signed: a payment is +, commission and refunds are −. A `SETTLEMENT` is a pair of rows with the same time: pending − and available + of the same amount (the stay's net money becomes usable after the holding period).
  - `balanceAfter` is the wallet's available + pending balance right after the movement. The current balances (available, pending, reserved) are in `GET /hotels/:hotelId/stats/overview` → `wallet` ([partner-dashboard.md](./partner-dashboard.md)).
  - `booking` gives the booking id and code for movements of a booking, `null` otherwise.
- **Beneficiary**: the bank account the hotel is paid out to, taken from the most recently approved verification request, the account number masked (`****6789`). `account` is `null` until a request is approved. `updatePending: true` means a newer request (possibly with another account) waits for review; until it is approved, payouts still go to `account`. A manager's re-verification request has no account and does not count.
- Staff never see the wallet: they get `403 FORBIDDEN`; another partner gets `404 HOTEL_NOT_FOUND`.

## Withdrawals

The "Rút tiền" pop-up of the revenue page (UC59, SRS 3.13.5). Status: `BE Done`. Decisions M1–M3 in [phase-6-reporting-admin.md](../phases/phase-6-reporting-admin.md); money rules in [money-rules.md §5.4](../money-rules.md#54-commission-and-payouts). The manager side is in [manager.md](./manager.md#withdrawals).

| Method | Path | Access | Body / Query | Response |
|---|---|---|---|---|
| GET | `/hotels/:hotelId/payouts` | owner (also while suspended) | `?status=&page=&pageSize=` (`payoutListQuerySchema`) | `Payout[]` + `meta` |
| POST | `/hotels/:hotelId/payouts` | owner (not while suspended) | `{ amount }` (`createPayoutSchema`) | `Payout` (201) |
| POST | `/hotels/:hotelId/payouts/:payoutId/cancel` | owner (also while suspended) | | `Payout` |
| GET | `/hotels/:hotelId/payouts/:payoutId/receipt` | owner (also while suspended) | | `{ url, expiresAt }` (`EvidenceLink`, 5 minutes) |

- **Flow**: the pop-up reads the available balance (`GET /hotels/:hotelId/stats/overview` → `wallet.available`) and the beneficiary (`GET /hotels/:hotelId/beneficiary`), the owner types an amount and sends it. The request is `PENDING` until a platform manager pays it or rejects it, within 2 working days (BR-22); the owner gets a notification and an email either way.
- **Amount**: whole dong, more than 0 (`400 VALIDATION_ERROR` otherwise), at most the available balance (`409 PAYOUT_EXCEEDS_BALANCE`, MSG30, `details[0].message` holds the available balance).
- **One pending request per hotel**: a second one returns `409 PAYOUT_PENDING`; two requests sent at the same moment leave one.
- **Beneficiary**: the account of the hotel's latest **approved** verification request; none yet → `409 BENEFICIARY_MISSING`. The request is paid to the account it was made with, even if a newer verification request later changes it (M2).
- **Wallet**: on request, a `PAYOUT` movement of −amount appears in `GET /hotels/:hotelId/wallet/transactions`; the amount leaves the available balance and is **reserved** (`wallet.reserved` of the overview). Paid: the reserved amount is gone (no new movement). Rejected or cancelled: an `ADJUSTMENT` of +amount brings it back to the available balance.
- **Cancel**: only a `PENDING` request (`409 PAYOUT_STATUS_CONFLICT` otherwise, for example when the manager has just paid it). A suspended partner can cancel but not request (`403 PARTNER_SUSPENDED`).
- **List**: newest first; `status` may be repeated (`PENDING`, `PAID`, `REJECTED`, `CANCELLED`). `PAYOUT_NOT_FOUND` for a withdrawal of another hotel.
- **Receipt**: when the manager attached a photo or PDF of the transfer (`hasReceipt: true`), `…/receipt` returns a signed link valid 5 minutes (JSON, not a redirect: open `url` in a new tab). No receipt, or a withdrawal of another hotel: `404 PAYOUT_NOT_FOUND`.
- Staff get `403 FORBIDDEN`; another partner gets `404 HOTEL_NOT_FOUND`.

## Alerts

SRS 3.8.4-3.8.5, UC42. The detection job runs after each new booking, each hold that expired unpaid, each new review and each dispute refund taken from the hotel wallet, and raises one alert per thing found (`dedupe_key`; a growing burst updates its alert):

| Type | When | Severity |
|---|---|---|
| `BOOKING_BURST` | 3 bookings by one account at the hotel within an hour (`ALERT_RULES`) | MEDIUM, HIGH from 5 |
| `PAYMENT_FAILURES` | 3 holds by one account at the hotel expired unpaid within 24 hours | MEDIUM |
| `LOW_RATING` | A review rated strictly below the hotel's threshold (3.0 until the owner changes it) | MEDIUM, HIGH at 2 or less |
| `NEGATIVE_BALANCE` | The wallet's available balance below zero | HIGH |

The owner and staff with `BOOKING` or `CUSTOMER_CARE` are notified (type `ALERT`) and handle them; others get 403.

| Method | Path | Body | Answer |
|---|---|---|---|
| GET | `/hotels/:hotelId/alerts?status=ACTIVE\|OPEN\|IN_PROGRESS\|RESOLVED` | - | `HotelAlert[]` paginated; `ACTIVE` (default) puts the severe first |
| GET | `/hotels/:hotelId/alert-settings` | - | `{ ratingThreshold, open, inProgress }` |
| PUT | `/hotels/:hotelId/alert-settings` | `{ ratingThreshold }` (1-5, halves), owner only | The same |
| POST | `/alerts/:id/take` | - | OPEN → IN_PROGRESS; else `409 ALERT_STATUS_CONFLICT` |
| POST | `/alerts/:id/resolve` | `{ note }` | Closed with the note; an open one is taken and closed at once, one someone else took is theirs (409) |

Audited: `ALERT_RAISED`, `ALERT_TAKEN`, `ALERT_RESOLVED`, `ALERT_SETTINGS_UPDATED`.

## Types

TypeScript types are in `@stayreco/shared` (`responses/hotel.ts`). Money is a number (at most 2 decimals), dates are ISO strings.

```jsonc
// HotelSummary
{ "id": "uuid", "name": "Sơn Trà Bay Resort & Spa", "city": "Đà Nẵng", "starRating": 5,
  "status": "ACTIVE", "isPublished": false, "publishAt": "2026-12-20T02:00:00.000Z", // null when not scheduled
  "coverImageUrl": "https://…", "myRole": "OWNER" }        // OWNER | STAFF

// Hotel
{ "id": "uuid", "name": "…", "description": "…", "address": "…", "city": "…", "country": "Vietnam",
  "latitude": 16.06, "longitude": 108.22, "starRating": 4, "phone": "…", "email": "…", "website": null,
  "checkInTime": "14:00", "checkOutTime": "12:00", "status": "DRAFT",
  "amenities": [{ "id": "uuid", "name": "Wi-Fi miễn phí", "icon": "wifi", "category": "Chung" }],
  "images": [{ "id": "uuid", "url": "https://…", "caption": null, "isCover": true, "sortOrder": 0 }],
  "policies": { "cancellation": "…", "children": "…" },
  "roomConfig": { "totalRooms": 36, "basePrice": 2800000 },        // null until configured
  "createdAt": "…" }

// HotelImportResult (POST /hotels/import)
{ "dryRun": false, "hotelId": "uuid",            // null on a dry run
  "hotelName": "StayReco Demo Riverside", "roomTypes": 2, "rooms": 15, "amenities": 3,
  "draft": { "missing": ["legal.taxCode"] },
  "warnings": [{ "sheet": "Xác minh", "cell": "C3", "message": "Mã số thuế: chưa nhập, cần bổ sung trước khi gửi duyệt" }] }

// VerificationDraft
{ "legal": { "legalName": "…", "representativeName": "…" },
  "beneficiary": { "bankName": "Vietcombank", "accountNumber": "0041000123456", "accountHolder": "…" },
  "property": { "tradeName": "…", "physicalRooms": 20 },
  "missing": ["legal.taxCode"], "updatedAt": "…",       // updatedAt null when nothing was imported
  "documents": [{ "id": "uuid", "documentType": "FIRE_SAFETY", "fileName": "PCCC.pdf", "uploadedAt": "…" }],
  "missingDocuments": ["BUSINESS_LICENSE", "SECURITY_CERTIFICATE"] }

// DraftDocuments (PATCH / DELETE a draft document): { documents, missingDocuments } as above
// DraftDocumentUpload (POST .../verification-draft/documents)
{ "uploaded": [{ "id": "uuid", "documentType": "OTHER", "fileName": "scan_001.png", "uploadedAt": "…", "guessed": false }],
  "replaced": ["Giấy phép kinh doanh.pdf"],      // files of the same type these took the place of
  "documents": [ … ], "missingDocuments": [ … ] }

// RoomType
{ "id": "uuid", "hotelId": "uuid", "name": "Deluxe River View", "description": "…",
  "maxOccupancy": 2, "areaSqm": 32, "basePrice": 2800000,
  "beds": [{ "bedTypeId": "uuid", "name": "Giường Queen", "quantity": 1 }],
  "amenities": [ … ],
  "images": [{ "id": "uuid", "url": "https://…", "caption": null, "sortOrder": 0 }],
  "roomCount": 12 }

// Room
{ "id": "uuid", "roomTypeId": "uuid", "roomNumber": "301", "floor": 3, "status": "AVAILABLE", "notes": null }

// StaffMember
{ "id": "uuid", "fullName": "…", "email": "…", "position": "Lễ tân", "status": "ACTIVE",
  "permissions": ["BOOKING", "FRONT_DESK"] }

// VerificationRequest (detail; in the history accountNumber and representativeIdNumber are "****6789")
{ "id": "uuid", "hotelId": "uuid", "hotelName": "…", "requestType": "INITIAL", "status": "PENDING",
  "reason": null, "submittedAt": "…", "reviewedAt": null,
  "legal": { … }, "beneficiary": { "bankName": "…", "accountNumber": "…", "accountHolder": "…" },
  "property": { … },
  "documents": [{ "id": "uuid", "documentType": "FIRE_SAFETY", "uploadedAt": "…",
                  "fileId": "stayreco/verification/…/abc.pdf" }] }   // fileId: detail only, not in the history

// UploadedDocument
{ "fileId": "stayreco/verification/<partnerId>/<id>.pdf" }

// VerificationFileLink
{ "url": "https://api.cloudinary.com/…&signature=…", "expiresAt": "2026-10-20T16:05:00.000Z" }

// WalletTransaction (responses/wallet.ts)
{ "id": "uuid", "type": "COMMISSION", "amount": -80000, "balanceAfter": 920000,
  "description": "Commission on SR-261010-0001", "booking": { "id": "uuid", "code": "SR-261010-0001" },
  "createdAt": "2026-10-11T05:00:00.000Z" }

// HotelBeneficiary (responses/wallet.ts)
{ "account": { "bankName": "Vietcombank", "accountNumber": "****6789", "accountHolder": "CONG TY AN NHIEN" },
  "verifiedAt": "2026-10-20T08:00:00.000Z", "updatePending": false }

// Payout (responses/payout.ts): the partner's view; the manager's adds the partner (manager.md)
{ "id": "uuid", "hotel": { "id": "uuid", "name": "An Nhiên Riverside" },
  "amount": 15000000, "status": "PENDING",            // PENDING | PAID | REJECTED | CANCELLED
  "beneficiary": { "bankName": "Vietcombank", "accountNumber": "****6789", "accountHolder": "CONG TY AN NHIEN" },
  "requestedAt": "2026-11-12T03:00:00.000Z",
  "dueBy": "2026-11-14T03:00:00.000Z",                 // 2 working days after the request (BR-22)
  "overdue": false,                                     // still PENDING after dueBy
  "decidedAt": null,                                    // paid, rejected or cancelled at
  "bankReference": null,                                // PAID: the bank transfer reference
  "hasReceipt": false,                                  // PAID with a photo or PDF of the transfer receipt
  "reason": null }                                      // REJECTED: the manager's reason
```

## Common error codes

| Group | Codes |
|---|---|
| Access | `HOTEL_NOT_FOUND`, `FORBIDDEN`, `PARTNER_SUSPENDED` |
| Hotels | `HOTEL_DUPLICATE` |
| Rooms | `ROOM_TYPE_NOT_FOUND`, `ROOM_NOT_FOUND`, `ROOM_NUMBER_TAKEN`, `ROOM_LIMIT_REACHED`, `ROOM_TYPE_IN_USE`, `ROOM_NOT_LOCKABLE` |
| Staff | `STAFF_NOT_FOUND`, `STAFF_STATUS_CONFLICT` |
| Verification | `VERIFICATION_PENDING`, `VERIFICATION_DOCUMENTS_MISSING`, `VERIFICATION_NOT_FOUND`, `HOTEL_STATUS_CONFLICT` |
| Going on sale | `HOTEL_NOT_READY_TO_PUBLISH`, `HOTEL_STATUS_CONFLICT`, `VALIDATION_ERROR` on `scheduledAt` |
| Files | `UPLOAD_INVALID_FILE`, `UPLOAD_UNAVAILABLE`, `IMAGE_NOT_FOUND`, `IMAGE_LIMIT_REACHED` |
| Pricing, availability | `PRICING_RULE_NOT_FOUND`, `AVAILABILITY_BELOW_BOOKED` |
| Bookings, refunds | `BOOKING_NOT_FOUND`, `REFUND_STATUS_CONFLICT` |
| Withdrawals | `PAYOUT_NOT_FOUND`, `PAYOUT_PENDING`, `PAYOUT_EXCEEDS_BALANCE`, `BENEFICIARY_MISSING`, `PAYOUT_STATUS_CONFLICT` |

Meanings and handling: [api-guide.md §4.3](../api-guide.md#43-error-codes).
