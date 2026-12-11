# AI marketing (phase 5)

The AI writer, the approval it goes through, the calendar it goes out on, and what it all costs. Decisions are in [phase-5-ai-marketing.md](../phases/phase-5-ai-marketing.md). Rules for every API: [../api-guide.md](../api-guide.md). Getting the platform credentials: [../social-setup.md](../social-setup.md).

Status: `BE Done` for all 27 endpoints. TikTok publishing is deliberately not built (M12).

## The shape of it

```
ideas ─→ generate ─→ [DRAFT] ─→ submit ─→ [PENDING_APPROVAL] ─→ approve ─→ [APPROVED]
                        ↑                                      ↘ reject ─→ [REJECTED]
                        └──────────── edit ───────────────────────────────────┘

[APPROVED] ─→ schedule ─→ [SCHEDULED] ─→ (the job, every minute) ─→ [PUBLISHED] ─→ metrics
                                                                 ↘ [FAILED]
                                      ↘ cancel ─→ [CANCELLED]

[APPROVED] / [SCHEDULED] ─→ edit (words or picture) ─→ [DRAFT]   (posts still waiting are CANCELLED)
```

Three things are worth knowing before reading the table.

**A staff member needs `MARKETING` on every marketing route but the voice and the budget**, including the ones addressed by id (`/marketing-content/:id…`, `/content-schedules/:id…`); the owner always may. Without it a front-desk account could edit, submit or delete a draft, or post on the hotel's page, by knowing an id.

**Staff write, the owner approves.** A staff member with the `MARKETING` permission can ask for a draft, edit it and submit it. Only the **owner** approves or rejects, because what goes out goes out under the hotel's name. The words and the picture are locked while the piece waits for the owner (`PENDING_APPROVAL`) and once it has gone out (`PUBLISHED`). An approved or scheduled piece **may** still be edited, but the edit sends it back to `DRAFT`, cancels the posts still waiting for it, and it has to be submitted and approved again; on that new submission the owner gets an in-app notice that the piece was changed after approval. So what goes out is always what the owner approved.

**Staff can choose between versions.** `variants` writes three versions of one brief and saves none of them; staff pick one, edit it if they like, and save it with `POST /hotels/:hotelId/marketing-content`. `generate` still writes one and saves it straight away.

**Suggestions cost nothing.** `marketing-content/ideas` is database queries, not a model call. A booking system already knows what is worth posting about — which rooms are empty this week, which discount is running, which guest just left five stars — so staff pick an idea instead of inventing one.

**"Post now" is `publishNow: true`.** Since 2026-11-28 the post is sent during the request, so the answer is already `PUBLISHED` (or `FAILED` with the platform's reason). Scheduling with no `scheduledAt` and no flag still waits for the publisher's next run, within a minute (M14, revised).

## Endpoints

### The voice and the budget

| Method | Path | Access | Body | Response |
|---|---|---|---|---|
| GET | `/hotels/:hotelId/brand-voice` | member | | `BrandVoice` |
| PATCH | `/hotels/:hotelId/brand-voice` | owner | `updateBrandVoiceSchema` | `BrandVoice` |
| POST | `/hotels/:hotelId/brand-voice/learn` | owner | `learnBrandVoiceSchema` | `BrandVoice` (200) |
| GET | `/hotels/:hotelId/ai-budget` | member | | `AiBudget` |

### Content and approval

| Method | Path | Access | Body | Response |
|---|---|---|---|---|
| GET | `/hotels/:hotelId/marketing-content/ideas` | member + `MARKETING` | | `ContentIdea[]` |
| POST | `/hotels/:hotelId/marketing-content/generate` | member + `MARKETING` | `generateContentSchema` | `MarketingContent` (201) |
| POST | `/hotels/:hotelId/marketing-content/variants` | member + `MARKETING` | `generateContentSchema` | `ContentVariant[]` (200), 3 versions, **not saved** |
| POST | `/hotels/:hotelId/marketing-content` | member + `MARKETING` | `createContentSchema` | `MarketingContent` (201), the picked version as a `DRAFT` |
| GET | `/hotels/:hotelId/marketing-content` | member + `MARKETING` | | page of `MarketingContent` |
| GET | `/marketing-content/:id` | member + `MARKETING` | | `MarketingContent` |
| PATCH | `/marketing-content/:id` | member + `MARKETING` | `updateContentSchema` | `MarketingContent` |
| POST | `/marketing-content/:id/image` | member + `MARKETING` | `multipart/form-data`, field `file` | `MarketingContent` (201) |
| DELETE | `/marketing-content/:id/image` | member + `MARKETING` | | `MarketingContent` |
| POST | `/marketing-content/:id/image/generate` | member + `MARKETING` | `generateImageSchema` | `MarketingContent` (200), with the drawn picture |
| POST | `/marketing-content/:id/submit` | member + `MARKETING` | | `MarketingContent` (200) |
| POST | `/marketing-content/:id/approve` | **owner** | | `MarketingContent` (200) |
| POST | `/marketing-content/:id/reject` | **owner** | `rejectContentSchema` | `MarketingContent` (200) |
| DELETE | `/marketing-content/:id` | member + `MARKETING` | | 204 |

### Pages, calendar and figures

| Method | Path | Access | Body | Response |
|---|---|---|---|---|
| GET | `/hotels/:hotelId/social-accounts/facebook/authorize` | **owner** | | `FacebookAuthorize` |
| POST | `/hotels/:hotelId/social-accounts/facebook/exchange` | **owner** | `facebookExchangeSchema` | `FacebookExchange` (200) |
| POST | `/hotels/:hotelId/social-accounts/facebook/connect` | **owner** | `facebookConnectSchema` | `SocialAccount[]` (201) |
| POST | `/hotels/:hotelId/social-accounts` | **owner** | `connectSocialAccountSchema` | `SocialAccount` (201) |
| GET | `/hotels/:hotelId/social-accounts` | member + `MARKETING` | | `SocialAccount[]` |
| DELETE | `/social-accounts/:id` | **owner** | | 204 |
| POST | `/marketing-content/:id/schedule` | member + `MARKETING` | `scheduleContentSchema` | `ContentSchedule` (201) |
| GET | `/hotels/:hotelId/content-schedules` | member + `MARKETING` | | page of `ContentSchedule` |
| GET | `/content-schedules/:id` | member + `MARKETING` | | `ContentSchedule` |
| DELETE | `/content-schedules/:id` | member + `MARKETING` | | `ContentSchedule` (200) |
| GET | `/content-schedules/:id/metrics` | member + `MARKETING` | | `ContentMetric[]` |
| POST | `/content-schedules/:id/metrics/refresh` | member + `MARKETING` | | `ContentMetric` (200) |

## Why a brand voice exists

Without one, every hotel's posts read the same. A chain in Đà Nẵng and a homestay in Hội An should not sound alike.

Asking an owner to describe their own tone rarely works — few can, and fewer do it consistently. So the way in is the one the industry has settled on: **the hotel pastes 2–5 posts it is happy with, and the model describes the voice it finds in them**. That description is saved and goes into every later prompt.

The voice belongs to the **partner**, not the hotel, so a chain shares one voice across its properties.

```jsonc
// POST /hotels/:hotelId/brand-voice/learn
{ "samples": [ "Sáng nay sương còn trên sông Hàn…",   // 2 to 5 posts
                "Bữa sáng hôm nay có bánh mì nóng…" ] } // each 40 to 5000 characters

// → BrandVoice
{ "summary": "Ấm áp, xưng \"mình\", câu ngắn.",
  "audience": "Gia đình trẻ đi nghỉ cuối tuần",
  "highlights": "hướng biển, bữa sáng, gần chợ đêm",
  "forbiddenWords": null,
  "updatedAt": "…" }
```

Learning **replaces** the current voice rather than adding to it. `PATCH` writes the fields it is given, removes the ones set to `null`, and leaves the rest alone, so one screen can own one field — `forbiddenWords` is the field most often written by hand.

A hotel with no voice set up still works: the writer falls back to a plain, warm brief rather than refusing.

## What the writer is forbidden to do

Every generate call carries the same rules, and they are the reason this is safe to point at a hotel's real page:

- never invent a price, date, discount, award or amenity the brief did not give it
- never promise anything about availability or refunds
- no superlatives it cannot back up
- write as the hotel, not as an assistant describing one
- never write a URL, and keep hashtags out of the text: they come back in `hashtags`

A hotel's own `forbiddenWords` are added on top. Both are tested, so the rules cannot drift into a constant nothing reads.

```jsonc
// POST /hotels/:hotelId/marketing-content/generate
{ "contentType": "POST", "brief": "Cuối tuần còn phòng", "platform": "FACEBOOK" }

// → MarketingContent
{ "id": "…", "status": "DRAFT", "contentType": "POST",
  "title": "Cuối tuần bên sông Hàn",
  "body": "Mình còn vài phòng hướng biển cho cuối tuần này…",
  "hashtags": ["#AnNhiênRiverside", "#ĐàNẵng", "#StayReco"],
  "linkUrl": "https://stayreco.vn/hotels/…",
  "authorName": "Nguyễn Thị B", "rejectedReason": null, "createdAt": "…" }
```

`platform` shapes the length and tone — a TikTok caption is not written like a blog post. `rejectedReason` is read back from the audit log, so the writer sees why rather than guessing.

## Hashtags and the link back to StayReco

A post's hashtags and its link are fields of their own, not text at the end of `body`. The owner sees them apart when approving, and each platform gets them in the form it can use.

| Field | Type | Rule |
|---|---|---|
| `hashtags` | `string[]`, default `[]` | at most 10; each `#` then letters (Vietnamese included), digits or `_`, no spaces, 50 characters at most; no two the same whatever their case. A missing `#` is added. |
| `linkUrl` | `string \| null`, default `null` | at most 500 characters; **the host of `WEB_APP_URL`** only, over https (http only when the site itself is, i.e. a local run). Any page there: `/hotels/:hotelId`, `/hotels/:hotelId/rooms/:roomId`, `/blog/:slug`. |

- `createContentSchema` and `updateContentSchema` take both. On `PATCH`, `hashtags: []` removes every hashtag and `linkUrl: null` removes the link. Changing either is an edit like any other: an approved or scheduled piece goes back to `DRAFT`.
- A wrong value is a `400 VALIDATION_ERROR` on the field itself, `details: [{ "field": "hashtags" | "linkUrl", "message": … }]`. The messages: `at most 10 hashtags`, `a hashtag has letters, digits and _ only`, `a hashtag has at most 50 characters`, `a hashtag is repeated`, `the link must be an http(s) address`, `the link must point to the StayReco site`.
- `variants` answers `hashtags` (3 to 5) for each version, and its `body` has neither hashtags nor links. The model is told to make them from the hotel's name, its city and `#StayReco`; what it writes is cleaned (a `#` added, spaces dropped, repeats removed, five at most) and any URL it put in the text is taken out. The link is staff's to choose.
- `generate` saves its draft with the hashtags it wrote and `linkUrl` set to the hotel's page, `${WEB_APP_URL}/hotels/:hotelId`.
- Pieces saved before these fields existed have `[]` and `null`. Hashtags still in their `body` are posted as they are, and a hashtag the body already has is not added a second time.

**How each platform posts them.**

| Platform | Text | Hashtags | Link |
|---|---|---|---|
| Facebook, no picture (`/feed`) | title, body | a line after the text | sent as `link`: Facebook draws a preview card from the page. Not repeated in the text. |
| Facebook, with a picture (`/photos`) | title, body | the last line | a line of the caption before the hashtags. A photo post takes no `link`, so there is no card. |
| Instagram | title, body | a line after the text | left out: a caption cannot open a link. |
| TikTok | not built | | |

**Tracking.** The link is saved as staff wrote it, and that is what the owner sees. When it is posted, the backend adds `utm_source=<facebook|instagram>&utm_medium=social&utm_campaign=<marketing content id>`, so a visit to the site can be traced to the post. A link that already has a `utm_*` parameter is sent as it is.

## Ideas come from the hotel's own figures

```jsonc
// GET /hotels/:hotelId/marketing-content/ideas
[ { "kind": "FREE_ROOMS",   "brief": "Còn 6 phòng trống trong 7 ngày tới…",
    "detail": "6/20 phòng chưa có khách từ 2026-11-12 trong 7 đêm" },
  { "kind": "PROMOTION",    "brief": "Giới thiệu chương trình \"Giảm 10% cuối năm\", giảm 10%, cho đơn từ 1.500.000 ₫, đến hết ngày 2026-12-31",
    "detail": "Chạy tới 2026-12-31" },
  { "kind": "GREAT_REVIEW", "brief": "Cảm ơn khách vừa để lại đánh giá 5★ và nhắc lại điều họ khen, chỉ dựa trên lời khách: \"Phòng sạch, nhân viên thân thiện…\"",
    "detail": "5★ — \"Phòng sạch, nhân viên thân thiện…\"" } ]
```

Each `brief` can be sent straight back to the generate endpoint. An idea whose figure is not there is simply absent: a hotel with every room booked gets no `FREE_ROOMS` idea.

The writer may not invent prices, dates, terms or praise (M10), so **each brief carries the facts the post may state**, and only facts a guest can act on:

- `FREE_ROOMS` counts rooms as the search sells them: a room under maintenance, or a night the partner closed (`BLOCKED`), is not free.
- `PROMOTION` is a discount **any** guest would get today, as the booking applies it: not one out of uses, and not one that has issued personal codes. Its minimum stay and last day are in the brief.
- `GREAT_REVIEW` quotes the guest's own words (up to 300 characters, no name), so the thanks repeats what they actually said.

## Connecting a page

Two routes in, one encrypted row out. An owner is sent down the first; the second is for us.

### Through Facebook, as the owner does it (M16)

```jsonc
// 1. GET /hotels/:hotelId/social-accounts/facebook/authorize
{ "authorizeUrl": "https://www.facebook.com/v26.0/dialog/oauth?client_id=…&state=v1:…" }

// the browser goes there; Facebook sends it back to META_OAUTH_REDIRECT_URI?code=…&state=…
// that page posts both to:

// 2. POST /hotels/:hotelId/social-accounts/facebook/exchange
{ "code": "AQD…", "state": "v1:…" }
// → the pages this owner administers. No token of any kind in the answer.
{ "connectionToken": "v1:…",                    // the user token, encrypted, 10 minutes
  "expiresAt": "…",
  "pages": [
    { "pageId": "1001", "name": "An Nhiên Riverside",
      "instagramId": "9001",                     // null means Instagram cannot be offered
      "connected": false }] }                    // true → the UI says "reconnect"

// 3. POST /hotels/:hotelId/social-accounts/facebook/connect
{ "connectionToken": "v1:…",
  "pages": [{ "pageId": "1001", "instagram": true }] }
// → [SocialAccount FACEBOOK 1001, SocialAccount INSTAGRAM 9001]
```

**The redirect lands on the frontend, not the API.** A redirect carries no `Authorization` header, so a `GET /callback` would arrive unauthenticated and have to trust `state` for identity as well as integrity. Posting from the page the owner lands on keeps the request inside their session, and leaves `state` doing one job: it is encrypted with the hotel id in it, so a code obtained while connecting hotel A cannot be replayed onto hotel B by an owner who holds both. Both `state` and `connectionToken` are encrypted with the same cipher as the stored tokens, so neither needed a table and neither is readable by the client holding it.

**Nothing is connected automatically.** An owner may administer a dozen pages and one of them is this hotel. Step three reads the pages from Facebook again rather than trusting the browser, and validates every pick before writing any: half a connection is worse than none.

**Reconnecting updates the row** rather than adding one beside it — unique on `(hotelId, platform, accountName)` — because a published post's schedule points at that row, and it also clears the epoch expiry that disconnecting set.

### By hand

```jsonc
// POST /hotels/:hotelId/social-accounts
{ "platform": "FACEBOOK",
  "accountName": "1234567890",            // the Page id, not the display name
  "accessToken": "EAAG…",                  // a long-lived page token
  "expiresAt": "2027-01-10T00:00:00.000Z" } // if the platform gave one

// → SocialAccount — note there is no token field
{ "id": "…", "platform": "FACEBOOK", "accountName": "1234567890",
  "expiresAt": "…", "usable": true, "createdAt": "…" }
```

The token goes **in and does not come back out**. It is encrypted at rest with the same cipher as a partner's bank details, because a page token can post as the hotel for months: a leaked row is a leaked ability to post under the hotel's name.

Pasting is kept beside the owner-facing flow because it needs no Meta app at all, which is what let publishing be finished before there was one (M11), and it is still the quickest way to connect a page by hand. [../social-setup.md](../social-setup.md) has both routes step by step.

`usable` turns false once `expiresAt` has passed. The publisher then **skips** the page and writes the reason on the post, rather than calling a platform with a token it knows is dead.

Disconnecting clears the token and **cancels everything still waiting** on that page; a piece left with nothing waiting or out is back to `APPROVED`, as after a cancel by hand. The account row is kept, not deleted: a published post points at it, and that record of what went out should outlive the connection.

## The picture (M18)

```
POST /marketing-content/:id/image      multipart/form-data, field `file`
DELETE /marketing-content/:id/image
```

Staff **upload a file**; they do not find a URL somewhere. JPEG, PNG or WebP up to 10MB, into its own `marketing` folder. The answer is the whole piece, with `mediaUrl` filled in.

The URL is what Meta needs - **it fetches the image itself**, so a local file or a `localhost` address is no use to it - but asking a marketing assistant to produce a public URL before they may illustrate a post is asking them to be a sysadmin. The upload path is the same `StorageService` that hotel and review photos already use.

**The picture may be changed exactly as long as the words may, with the same effect**: freely on a `DRAFT` or `REJECTED` piece, and on an `APPROVED` or `SCHEDULED` one by sending it back to `DRAFT` (posts still waiting are cancelled). What the owner approved is what goes out, and that includes which photograph is attached - a picture swapped after approval goes back in front of the owner rather than onto the hotel's page.

Uploading again **replaces** the picture and deletes the file it replaced; deleting the draft takes its file too. A `mediaUrl` that was pasted in by hand through `PATCH` is left alone on both counts: the file is not ours to delete, and guessing at it would be deleting someone else's.

**Instagram refuses a post without one**, before anything is sent, so the staff member is told to attach a photo rather than shown a Meta error code. Facebook publishes to `/photos` instead of `/feed` when there is a picture.

### Drawn by the AI (A4)

```jsonc
// POST /marketing-content/:id/image/generate
{ "prompt": "Hồ bơi lúc hoàng hôn" }   // optional, 5-500; the post's own words when left out
```

The image model (`GEMINI_IMAGE_MODEL`) draws one square picture, which is uploaded and attached **exactly like an upload**: same window and effect (`DRAFT`, `REJECTED`; `APPROVED` and `SCHEDULED` go back to `DRAFT`), same `marketing` folder, replaces and deletes the old file. The model is told: photorealistic, no text or logos, no recognisable faces, nothing that claims a price or an award. The owner sees the picture before approving it, and that is the human check on what the model drew.

A fresh draft still has `mediaUrl: null`; the picture is drawn only when staff ask for it, because one picture costs far more than a draft (see below).

## Scheduling and publishing

`GET /hotels/:hotelId/content-schedules` takes `contentId` (one piece's posts) and `sort`: `scheduled-asc` (default, "post now" rows first, then the soonest) or `published-desc` (latest published first, for figures).

The job **claims** a row before calling the platform (`SCHEDULED → PUBLISHING`), so two runs, two instances or two environments on one database can never send the same post, and a cancel that arrives during the call is refused rather than racing it. A row left in `PUBLISHING` means the process stopped mid-call. The job gives up on it **10 minutes after it was claimed** (`claimed_at`): it becomes `FAILED` with the reason "Publishing was interrupted before the result was saved. Check the page before scheduling it again.", since nobody can tell whether the platform received it, and it is never sent again on its own. A piece whose posts were all cancelled or failed goes back to `APPROVED`.


```jsonc
// POST /marketing-content/:id/schedule
{ "socialAccountId": "…", "scheduledAt": "2026-11-15T10:00:00.000Z" }
// scheduledAt null, absent, or in the past → the next run of the job (within a minute)
// { "socialAccountId": "…", "publishNow": true } → posted during this request: the answer is PUBLISHED or FAILED

// → ContentSchedule
{ "id": "…", "status": "SCHEDULED", "platform": "FACEBOOK",
  "accountName": "1234567890", "scheduledAt": "…",
  "publishedAt": null, "externalPostId": null, "failureReason": null }
```

Only content the owner **approved** can be scheduled, or content already `SCHEDULED` or `PUBLISHED` — one approved piece can go to several pages, at once or later: the first scheduling moved it off `APPROVED` and the first post going out moved it to `PUBLISHED`, where it stays. The words were frozen on approval, so a second page later is still what the owner approved.

**Once per page.** While a piece is waiting for a page, being sent to it or already out on it, scheduling it there again is `409 SCHEDULE_STATUS_CONFLICT`: it would be a duplicate post. A post that was cancelled or failed there does not count, so sending it again is how a failure is retried.

A job picks up due posts every minute; "post now" is sent by the request itself. Both go through the same claim (`SCHEDULED → PUBLISHING`), so a request and the timer firing in the same second cannot both send it: whoever claims first posts, the other skips (M14, revised 2026-11-28).

When a platform refuses, the post becomes `FAILED` and `failureReason` carries **the platform's own words** — `Error validating access token: Session has expired` is the one thing that tells an owner what to do next. A failed post is **not retried**: a token that expired at 09:00 is still expired at 09:01, and a retry loop against Meta is how an app meets its rate limit.

| Platform | Built | Note |
|---|---|---|
| Facebook | ✅ | One call. A photo is attached by URL; Meta fetches it |
| Instagram | ✅ | A media container, then publish once its `status_code` is `FINISHED` (checked every 2 s, up to 20 s; `ERROR` or `EXPIRED` fails at once). **Needs a `mediaUrl`** — Instagram has no text-only post. Views are its `views` insight; `impressions` was retired by Meta |
| TikTok | ❌ by decision | Its API takes a video, and the writer produces text (M12). Answers `501 SOCIAL_PLATFORM_UNSUPPORTED` with that reason |

## How a post did

```jsonc
// POST /content-schedules/:id/metrics/refresh  → ContentMetric
{ "id": "…", "scheduleId": "…", "platform": "FACEBOOK",
  "views": 1204, "likes": 38, "shares": 4, "comments": 7, "recordedAt": "…" }
```

Each refresh **appends** a row rather than overwriting one. A post that gained most of its reach on day three is a different thing from one that got it all in the first hour, and an owner deciding when to post needs to tell them apart. `GET …/metrics` returns every reading, newest first.

Refreshing is a request, not a job: insight numbers move for days after a post, so a job would have to decide how long to keep asking about every post a hotel ever made. Asking when someone opens the screen costs one call and answers the question being asked.

## Cost: logged and capped

Phase 5 requires that **model call costs are capped and every call is logged**. Both are enforced in one place, so a new feature cannot forget either.

- Every call writes an `ai_usage` row: purpose, model, input and output tokens, cached tokens, and the dollars at the model's published rate.
- Before each call the hotel's spend for the **calendar month (UTC)** is summed and checked against `AI_MONTHLY_BUDGET_USD` (default **$5**).

```jsonc
// GET /hotels/:hotelId/ai-budget
{ "spentUsd": 0.0128, "limitUsd": 5, "remainingUsd": 4.9872 }
```

At `remainingUsd: 0` the writer answers `403 AI_BUDGET_EXCEEDED` until the month turns.

The cap is checked before the call and the usage written after, which is **not** a transaction: two calls starting at the same instant can both pass the check and overshoot by one call. That is deliberate — a cap measured in dollars a month does not need to be exact, and holding a lock for the length of a model call would cost more than the overshoot.

Costs keep **six decimals**. One draft costs roughly **$0.0005** on `gemini-3.8-flash` with thinking off, so rounding to cents would record almost every call as free. The $5 cap is about 9,000 drafts a month. Three `variants` are one call, a little longer. **A picture is about $0.07** on `gemini-3.1-flash-image`, so the same $5 is about 70 pictures: the picture and the words share one cap.

Two details of Gemini's token counting decide whether the figures add up, and neither is obvious from the field names:

- `promptTokenCount` **includes** the part served from cache, so the cached tokens are subtracted out before being billed at the cache rate. Otherwise they are charged twice.
- `thoughtsTokenCount` is **not** in `candidatesTokenCount`, and Google bills thinking at the output rate. Left out, a thinking model looks far cheaper than the invoice says.

Flash prices **double on 2027-01-01**. Both halves of that are in the price table, so nothing has to be remembered on the day.

## Settings

```
GEMINI_API_KEY=                   # empty turns the writer off
GEMINI_MODEL=gemini-3.8-flash     # gemini-3.1-flash-lite is cheaper, a little blunter
GEMINI_IMAGE_MODEL=gemini-3.1-flash-image   # draws the picture of a draft; priced in model-pricing.ts
AI_MONTHLY_BUDGET_USD=5
META_GRAPH_VERSION=v26.0          # must be a version the connected Meta app may use
BENEFICIARY_ENCRYPTION_KEY=       # also encrypts social access tokens
```

Leaving `GEMINI_API_KEY` empty does **not** stop the server starting — the marketing endpoints answer `503 AI_UNAVAILABLE`, the same shape the Cloudinary settings already use. A deployment without a key still runs everything else.

## Error codes

| Code | Status | When |
|---|---|---|
| `AI_UNAVAILABLE` | 503 | No API key configured, or the model answered in a shape we cannot use |
| `AI_BUDGET_EXCEEDED` | 403 | The hotel has spent its budget for this calendar month |
| `AI_REFUSED` | 403 | The model declined to write what was asked for |
| `CONTENT_NOT_FOUND` | 404 | No such content, or it belongs to another hotel |
| `CONTENT_STATUS_CONFLICT` | 409 | Editing, submitting, approving or deleting content whose status does not allow it (editing while `PENDING_APPROVAL` or `PUBLISHED`); editing a piece while one of its posts is being sent to the platform right now (`PUBLISHING`): try again in a few minutes |
| `CONTENT_NOT_APPROVED` | 409 | Scheduling content the owner has not approved |
| `SOCIAL_ACCOUNT_NOT_FOUND` | 404 | No such page, or it belongs to another hotel |
| `SCHEDULE_NOT_FOUND` | 404 | No such scheduled post, or it belongs to another hotel |
| `SCHEDULE_STATUS_CONFLICT` | 409 | Cancelling a post that went out, reading figures for one that did not, or scheduling a piece on a page it is already waiting for or out on |
| `SOCIAL_PUBLISH_FAILED` | 502 | The platform refused or could not be reached; its own message is passed through |
| `SOCIAL_PLATFORM_UNSUPPORTED` | 501 | TikTok, or Instagram without a photo |
| `SOCIAL_OAUTH_DISABLED` | 503 | No Meta app configured on this server; pasting a token still works |
| `SOCIAL_OAUTH_INVALID` | 400 | The `state` or `connectionToken` is not ours, is for another hotel, or expired |
| `SOCIAL_OAUTH_FAILED` | 502 | Facebook refused the exchange, or granted no page we can post to |
| `VALIDATION_ERROR` | 400 | Fewer than 2 or more than 5 voice samples, a brief under 5 characters, a token under 10 |
