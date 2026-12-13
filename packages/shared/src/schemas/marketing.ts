import { z } from "zod";
import {
  ContentStatus,
  ContentType,
  ScheduleStatus,
  SocialPlatform,
} from "../enums";
import { listQuerySchema, repeatedQuery } from "./common";

/**
 * The hotel's brand voice (M1). An owner pastes posts they are happy with and the model describes the voice; the
 * description then goes into every later prompt. Each field can also be written by hand.
 */
export const updateBrandVoiceSchema = z
  .strictObject({
    summary: z.string().trim().max(2000).nullable().optional(),
    audience: z.string().trim().max(1000).nullable().optional(),
    highlights: z.string().trim().max(1000).nullable().optional(),
    /** Words the writer must never use, comma separated. */
    forbiddenWords: z.string().trim().max(1000).nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "at least one field must be given");
export type UpdateBrandVoiceInput = z.infer<typeof updateBrandVoiceSchema>;

/** `POST /hotels/:hotelId/brand-voice/learn`: the posts to read the voice out of. */
export const learnBrandVoiceSchema = z.strictObject({
  samples: z.array(z.string().trim().min(40).max(5000)).min(2).max(5),
});
export type LearnBrandVoiceInput = z.infer<typeof learnBrandVoiceSchema>;

/**
 * `POST /hotels/:hotelId/marketing-content/generate`: what to write about. The brand voice and the hotel's own
 * figures are added by the backend, so a brief can be one line.
 */
export const generateContentSchema = z.strictObject({
  contentType: z.enum(ContentType),
  /** What the post is about, in the staff member's own words. */
  brief: z.string().trim().min(5).max(500),
  /** Facebook, Instagram or TikTok; shapes the length and the tone. */
  platform: z.enum(SocialPlatform).optional(),
});
export type GenerateContentInput = z.infer<typeof generateContentSchema>;

/** The most hashtags one post may carry. */
export const MAX_HASHTAGS = 10;
/** The longest hashtag, its "#" included. */
export const MAX_HASHTAG_LENGTH = 50;
/** A hashtag: "#" then letters (Vietnamese included), digits or "_", nothing else. */
export const HASHTAG_PATTERN = /^#[\p{L}\p{N}_]+$/u;

/** "đà_nẵng" → "#đà_nẵng": the "#" is added when it is missing; anything else is left for the check to judge. */
export const withHashTag = (raw: string) => {
  const tag = raw.trim();
  return tag.startsWith("#") ? tag : `#${tag}`;
};

/**
 * A post's hashtags: at most 10, each "#" + letters, digits or "_" (50 characters at most), none repeated whatever
 * its case. Checked as one field, so an error answers `field: "hashtags"` rather than `hashtags.3`.
 */
export const hashtagsSchema = z
  .array(z.string())
  .transform((tags) => tags.map(withHashTag))
  .superRefine((tags, ctx) => {
    if (tags.length > MAX_HASHTAGS) {
      ctx.addIssue({
        code: "custom",
        message: `at most ${MAX_HASHTAGS} hashtags`,
      });
    }
    if (tags.some((t) => !HASHTAG_PATTERN.test(t))) {
      ctx.addIssue({
        code: "custom",
        message: "a hashtag has letters, digits and _ only",
      });
    }
    if (tags.some((t) => t.length > MAX_HASHTAG_LENGTH)) {
      ctx.addIssue({
        code: "custom",
        message: `a hashtag has at most ${MAX_HASHTAG_LENGTH} characters`,
      });
    }
    if (new Set(tags.map((t) => t.toLowerCase())).size !== tags.length) {
      ctx.addIssue({ code: "custom", message: "a hashtag is repeated" });
    }
  });

/**
 * The link a post leads back to, or null for none. Only the shape is checked here; that it points at the StayReco
 * site (the host of `WEB_APP_URL`) is checked by the backend, which knows that host.
 */
export const postLinkSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (v) => /^https?:\/\/[^\s/]+/i.test(v) && URL.canParse(v),
    "the link must be an http(s) address",
  )
  .nullable();

/** How many versions `POST .../marketing-content/variants` writes for staff to choose from. */
export const CONTENT_VARIANTS = 3;

/**
 * `POST /hotels/:hotelId/marketing-content`: saves the version staff picked from the variants (or wrote themselves)
 * as a `DRAFT`. Nothing the model writes is stored until this is called.
 */
export const createContentSchema = z.strictObject({
  contentType: z.enum(ContentType),
  title: z.string().trim().max(255).nullable().optional(),
  body: z.string().trim().min(1).max(10_000),
  hashtags: hashtagsSchema.optional(),
  /** The page on the StayReco site the post leads to, e.g. `${WEB_APP_URL}/hotels/:hotelId`. */
  linkUrl: postLinkSchema.optional(),
});
export type CreateContentInput = z.infer<typeof createContentSchema>;

/** `POST /marketing-content/:id/image/generate`: the AI draws the picture of a draft. */
export const generateImageSchema = z.strictObject({
  /** What the picture should show; the post's own words are used when left out. */
  prompt: z.string().trim().min(5).max(500).optional(),
});
export type GenerateImageInput = z.infer<typeof generateImageSchema>;

/** `PATCH /marketing-content/:id`: the staff member edits the draft before sending it for approval. */
export const updateContentSchema = z
  .strictObject({
    title: z.string().trim().max(255).nullable().optional(),
    body: z.string().trim().min(1).max(10_000).optional(),
    mediaUrl: z.string().trim().max(500).nullable().optional(),
    /** `[]` removes them all. */
    hashtags: hashtagsSchema.optional(),
    /** `null` removes it. */
    linkUrl: postLinkSchema.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "at least one field must be given");
export type UpdateContentInput = z.infer<typeof updateContentSchema>;

/** `POST /marketing-content/:id/reject`: the owner says why, so the writer can fix it. */
export const rejectContentSchema = z.strictObject({
  reason: z.string().trim().min(1).max(1000),
});
export type RejectContentInput = z.infer<typeof rejectContentSchema>;

/** `GET /hotels/:hotelId/marketing-content`: newest first; `status` and `contentType` may each be repeated. */
export const contentListQuerySchema = listQuerySchema
  .omit({ sort: true, search: true })
  .extend({
    status: repeatedQuery(z.enum(ContentStatus)).optional(),
    contentType: repeatedQuery(z.enum(ContentType)).optional(),
  });
export type ContentListQuery = z.infer<typeof contentListQuerySchema>;

/**
 * `POST /hotels/:hotelId/social-accounts`: connects a page the hotel already owns (M11).
 *
 * The token is pasted rather than obtained through OAuth. A Facebook or Instagram app has to be reviewed by Meta
 * before it may post on a page it does not own, and that review takes weeks and needs a live privacy policy and a
 * screencast. Pasting a long-lived page token from Graph API Explorer is the same credential by a slower route, so
 * the scheduling and publishing underneath can be finished and demonstrated now, and the OAuth screen becomes the
 * only part still missing when the app is approved.
 */
export const connectSocialAccountSchema = z.strictObject({
  platform: z.enum(SocialPlatform),
  /**
   * The id the platform posts under: a Facebook Page id, or an Instagram Business account id. Not the display
   * name - the publisher calls the API with this.
   */
  accountName: z.string().trim().min(1).max(255),
  /** A long-lived page or user access token. Stored encrypted and never read back out of the API. */
  accessToken: z.string().trim().min(10).max(4000),
  /** When the token stops working, if the platform said. A token past this is not used. */
  expiresAt: z.iso.datetime().nullable().optional(),
});
export type ConnectSocialAccountInput = z.infer<
  typeof connectSocialAccountSchema
>;

/**
 * `POST /hotels/:hotelId/social-accounts/facebook/exchange`: the second step of the owner-facing connect flow.
 *
 * Facebook redirects the owner's browser back with `code` and `state`. The browser cannot call us with it directly
 * - a redirect carries no `Authorization` header, so the request would be unauthenticated - so the page the owner
 * lands on reads both out of the query string and posts them here, inside the owner's own session. That is also
 * what makes `state` worth checking: it is signed with the hotel id in it, so a code obtained while connecting
 * hotel A cannot be replayed against hotel B by someone who owns both.
 */
export const facebookExchangeSchema = z.strictObject({
  /** The one-time code Facebook put in the redirect. Worth nothing without our app secret. */
  code: z.string().trim().min(1).max(2000),
  /** The signed value we generated in step one and Facebook handed back unchanged. */
  state: z.string().trim().min(1).max(2000),
});
export type FacebookExchangeInput = z.infer<typeof facebookExchangeSchema>;

/**
 * `POST /hotels/:hotelId/social-accounts/facebook/connect`: the third step, where the owner says which of their
 * pages this hotel should post to.
 *
 * Pages are not connected automatically in step two: an owner may administer a dozen pages, and only one of them
 * is this hotel. `instagram: true` additionally connects the Instagram Business account linked to that page, which
 * posts with the same page token.
 */
export const facebookConnectSchema = z.strictObject({
  /** The short-lived handle step two returned. It stands in for the user token, which never reaches the browser. */
  connectionToken: z.string().trim().min(1).max(4000),
  pages: z
    .array(
      z.strictObject({
        pageId: z.string().trim().min(1).max(255),
        /** Connect the linked Instagram account too. Refused if that page has none. */
        instagram: z.boolean().optional().default(false),
      }),
    )
    .min(1)
    .max(20),
});
export type FacebookConnectInput = z.infer<typeof facebookConnectSchema>;

/**
 * `POST /marketing-content/:id/schedule`: puts approved content on a calendar (M9).
 *
 * `scheduledAt` in the past, or left out, means publish at the next run of the job rather than refusing: a staff
 * member picking a time two minutes ago wants it out now. `publishNow: true` ("Đăng ngay") posts during the request
 * instead, so the answer already says PUBLISHED or FAILED; it takes no `scheduledAt`.
 */
export const scheduleContentSchema = z
  .strictObject({
    socialAccountId: z.uuid(),
    scheduledAt: z.iso.datetime().nullable().optional(),
    publishNow: z.boolean().optional(),
  })
  .refine((v) => !(v.publishNow && v.scheduledAt), {
    path: ["scheduledAt"],
    message: "publishNow takes no scheduledAt",
  });
export type ScheduleContentInput = z.infer<typeof scheduleContentSchema>;

/** `GET /hotels/:hotelId/content-schedules`: the posting calendar, soonest first. */
export const scheduleListQuerySchema = listQuerySchema
  .omit({ sort: true, search: true })
  .extend({
    status: repeatedQuery(z.enum(ScheduleStatus)).optional(),
    /** Only the posts of one piece of content, for its detail screen. */
    contentId: z.uuid().optional(),
    /**
     * `scheduled-asc` (default): soonest first, "post now" rows on top, for the calendar. `published-desc`: the
     * latest published first, for figures and for finding a post that just went out.
     */
    sort: z.enum(["scheduled-asc", "published-desc"]).default("scheduled-asc"),
    platform: repeatedQuery(z.enum(SocialPlatform)).optional(),
    /** Only posts due on or after this instant; with `until`, the window a calendar screen shows. */
    from: z.iso.datetime().optional(),
    until: z.iso.datetime().optional(),
  });
export type ScheduleListQuery = z.infer<typeof scheduleListQuerySchema>;

/** `GET /blog/posts` (public): the StayReco blog, newest first. */
export const blogListQuerySchema = listQuerySchema.omit({ sort: true }).extend({
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
  /** Searches the title, the text and the hotel's name. */
  search: z.string().trim().min(1).max(100).optional(),
  city: z.string().trim().min(1).max(100).optional(),
  hotelId: z.uuid().optional(),
});
export type BlogListQuery = z.infer<typeof blogListQuerySchema>;
