import { BadRequestException } from '@nestjs/common';
import {
  HASHTAG_PATTERN,
  MAX_HASHTAG_LENGTH,
  withHashTag,
} from '@stayreco/shared';
import { ErrorCode } from '../../common/errors/error-code';

/**
 * Refuses a link that leads anywhere but the StayReco site: same host as `WEB_APP_URL`, over https, or over http
 * only when the site itself is served over http (a local run). A post goes out under the hotel's name, and a
 * hashtag-bearing post linking to some other site is the shape of spam, so the link is kept to our own pages.
 *
 * Answered as a 400 `VALIDATION_ERROR` on `linkUrl`, the same as a malformed link, so the screen shows it on the field.
 */
export function assertStayRecoLink(
  link: string | null | undefined,
  webAppUrl: string,
): void {
  if (!link) return;
  const site = new URL(webAppUrl);
  const url = URL.canParse(link) ? new URL(link) : null;
  const scheme =
    url?.protocol === 'https:' ||
    (url?.protocol === 'http:' && site.protocol === 'http:');
  if (url && scheme && url.host === site.host) return;
  throw new BadRequestException({
    code: ErrorCode.VALIDATION_ERROR,
    message: 'Validation failed',
    details: [
      { field: 'linkUrl', message: 'the link must point to the StayReco site' },
    ],
  });
}

/**
 * The link as it goes out on one platform: `utm_source=<platform>&utm_medium=social&utm_campaign=<content id>`, so
 * a visit to the site can be traced to the post. A link that already carries any `utm_*` is left as staff wrote it.
 * The saved link stays clean; this runs only when the post is sent.
 */
export function withUtm(
  link: string,
  platform: string,
  contentId: string,
): string {
  const url = new URL(link);
  if ([...url.searchParams.keys()].some((k) => k.startsWith('utm_'))) {
    return link;
  }
  url.searchParams.set('utm_source', platform.toLowerCase());
  url.searchParams.set('utm_medium', 'social');
  url.searchParams.set('utm_campaign', contentId);
  return url.toString();
}

/**
 * The hashtags still to add after `text`: those the text does not already carry (case ignored), so an old post that
 * kept its hashtags in the body does not show them twice.
 */
export function missingHashtags(text: string, hashtags: readonly string[]) {
  const found: string[] = text.match(/#[\p{L}\p{N}_]+/gu) ?? [];
  const present = new Set(found.map((t) => t.toLowerCase()));
  return hashtags.filter((t) => !present.has(t.toLowerCase()));
}

/**
 * A post's text with what follows it, each a paragraph of its own: the title, the body, then (for a platform that
 * shows it as text) the link on its own line, then the hashtags on one line.
 */
export function composeText(post: {
  title: string | null;
  body: string;
  hashtags: readonly string[];
  link?: string | null;
}): string {
  const text = post.title ? `${post.title}\n\n${post.body}` : post.body;
  const tags = missingHashtags(text, post.hashtags).join(' ');
  const closing = [post.link, tags].filter(Boolean).join('\n');
  return closing ? `${text}\n\n${closing}` : text;
}

/** How many hashtags the writer is asked for, and the most of them kept. */
export const AI_HASHTAGS = { min: 3, max: 5 } as const;

/**
 * The hashtags the model wrote, made into ones the API would accept: "#" added, spaces and punctuation dropped,
 * repeats and over-long ones removed, at most five. A model that slips is corrected here rather than turned into an
 * error staff cannot fix.
 */
export function cleanHashtags(raw: readonly string[]): string[] {
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const one of raw) {
    const tag = withHashTag(one.replace(/[^\p{L}\p{N}_#]+/gu, ''));
    const key = tag.toLowerCase();
    if (
      !HASHTAG_PATTERN.test(tag) ||
      tag.length > MAX_HASHTAG_LENGTH ||
      seen.has(key)
    ) {
      continue;
    }
    seen.add(key);
    kept.push(tag);
  }
  return kept.slice(0, AI_HASHTAGS.max);
}

/**
 * The text the model wrote without links or a closing line of hashtags: the link is staff's to choose (a model asked
 * for one invents an address), and the hashtags come back in their own field.
 */
export function cleanWrittenBody(body: string): string {
  const lines = body
    .replace(/\s*https?:\/\/\S+/gi, '')
    .replace(/\s+$/, '')
    .split('\n');
  while (
    lines.length &&
    /^(\s*#[\p{L}\p{N}_]+)+\s*$/u.test(lines[lines.length - 1])
  ) {
    lines.pop();
  }
  return lines.join('\n').replace(/\s+$/, '');
}
