import type { ContentIdea, ContentSchedule, ContentStatus, ContentType, ScheduleStatus, SocialPlatform } from "@stayreco/shared";
import i18n from "@/i18n";
import type { StatusTone } from "./labels";

type Labelled = { label: string; tone: StatusTone };

/** Read at access time so the label follows the current language. */
function labelled(key: string, tone: StatusTone): Labelled {
  return {
    get label() {
      return i18n.t(`staffOps:${key}`);
    },
    tone,
  };
}

export const contentStatusLabels: Record<ContentStatus, Labelled> = {
  DRAFT: labelled("contentStatus.DRAFT", "muted"),
  PENDING_APPROVAL: labelled("contentStatus.PENDING_APPROVAL", "warning"),
  APPROVED: labelled("contentStatus.APPROVED", "success"),
  SCHEDULED: labelled("contentStatus.SCHEDULED", "info"),
  PUBLISHED: labelled("contentStatus.PUBLISHED", "success"),
  REJECTED: labelled("contentStatus.REJECTED", "danger"),
};

export const contentTypeLabels: Record<ContentType, string> = {
  get POST() {
    return i18n.t("staffOps:contentType.POST");
  },
  get CAPTION() {
    return i18n.t("staffOps:contentType.CAPTION");
  },
  get PROMOTION() {
    return i18n.t("staffOps:contentType.PROMOTION");
  },
  get BLOG() {
    return i18n.t("staffOps:contentType.BLOG");
  },
};

export const scheduleStatusLabels: Record<ScheduleStatus, Labelled> = {
  SCHEDULED: labelled("scheduleStatus.SCHEDULED", "info"),
  PUBLISHING: labelled("scheduleStatus.PUBLISHING", "warning"),
  PUBLISHED: labelled("scheduleStatus.PUBLISHED", "success"),
  FAILED: labelled("scheduleStatus.FAILED", "danger"),
  CANCELLED: labelled("scheduleStatus.CANCELLED", "muted"),
};

export const platformLabels: Record<SocialPlatform, string> = {
  FACEBOOK: "Facebook",
  INSTAGRAM: "Instagram",
  TIKTOK: "TikTok",
};

export const platformClasses: Record<SocialPlatform, string> = {
  FACEBOOK: "bg-blue-50 text-blue-700 border-blue-200",
  INSTAGRAM: "bg-pink-50 text-pink-700 border-pink-200",
  TIKTOK: "bg-foreground text-background border-foreground",
};

export const ideaKindLabels: Record<ContentIdea["kind"], { label: string; tone: StatusTone }> = {
  FREE_ROOMS: labelled("ideaKind.FREE_ROOMS", "warning"),
  PROMOTION: labelled("ideaKind.PROMOTION", "info"),
  GREAT_REVIEW: labelled("ideaKind.GREAT_REVIEW", "success"),
};

/** Statuses whose words and picture may still be changed (docs/api/marketing.md, M18). */
export const EDITABLE_STATUSES: ContentStatus[] = ["DRAFT", "REJECTED"];
/** Statuses that may be put on the calendar (M9). */
export const SCHEDULABLE_STATUSES: ContentStatus[] = ["APPROVED", "SCHEDULED"];

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 4 });

export function formatUsd(amount: number) {
  return usd.format(amount);
}

const compact = new Intl.NumberFormat("vi-VN");

export function formatCount(value: number) {
  return compact.format(value);
}

/**
 * Where a published post can be opened on its platform, or null. A Facebook page post id is `<page id>_<post id>`,
 * which `facebook.com/<page id>/posts/<post id>` opens. An Instagram media id does not make a link, so none is given.
 */
export function publishedPostUrl(schedule: Pick<ContentSchedule, "platform" | "status" | "externalPostId">) {
  if (schedule.status !== "PUBLISHED" || !schedule.externalPostId || schedule.platform !== "FACEBOOK") return null;
  const [page, post] = schedule.externalPostId.split("_");
  const path = post ? `${encodeURIComponent(page)}/posts/${encodeURIComponent(post)}` : encodeURIComponent(page);
  return `https://www.facebook.com/${path}`;
}
