/**
 * Hashtags and a link back to the website, kept at the end of a post's `body`.
 *
 * The marketing API has no field for either yet (`be-request-marketing-hashtags-link.md`): what is saved is the
 * body, and the Facebook publisher posts it as it is. So the extras live in a closing paragraph of the body made
 * only of one link and hashtags; this module reads that paragraph back and writes it again, which lets the editor
 * show them as separate fields today and switch to real fields later without changing what staff see.
 */

export const MAX_HASHTAGS = 10;

const URL_TOKEN = /^https?:\/\/\S+$/i;
// A hashtag: "#" then letters (Vietnamese included), digits or underscore.
const HASHTAG_TOKEN = /^#[\p{L}\p{N}_]+$/u;

export type PostExtras = { text: string; hashtags: string[]; link: string };

/** "đà nẵng", "#Đà Nẵng!" → "#đàNẵng"; null when nothing usable is left. */
export function normalizeHashtag(raw: string): string | null {
  const cleaned = raw.replace(/^#+/, "").replace(/[^\p{L}\p{N}_]+/gu, "");
  return cleaned ? `#${cleaned}` : null;
}

/** Splits `body` into the text and the closing paragraph of hashtags and link (if it is one). */
export function splitPostExtras(body: string): PostExtras {
  const trimmed = body.replace(/\s+$/, "");
  const cut = trimmed.lastIndexOf("\n\n");
  const lastParagraph = (cut === -1 ? trimmed : trimmed.slice(cut + 2)).trim();
  const tokens = lastParagraph.split(/\s+/).filter(Boolean);
  const isExtras =
    tokens.length > 0 &&
    tokens.every((token) => HASHTAG_TOKEN.test(token) || URL_TOKEN.test(token)) &&
    tokens.filter((token) => URL_TOKEN.test(token)).length <= 1;
  if (!isExtras) return { text: trimmed, hashtags: [], link: "" };
  return {
    text: cut === -1 ? "" : trimmed.slice(0, cut).replace(/\s+$/, ""),
    hashtags: tokens.filter((token) => HASHTAG_TOKEN.test(token)),
    link: tokens.find((token) => URL_TOKEN.test(token)) ?? "",
  };
}

/** The reverse of `splitPostExtras`: the link on its own line, then the hashtags on one line. */
export function joinPostExtras({ text, hashtags, link }: PostExtras): string {
  const closing = [link, hashtags.join(" ")].filter(Boolean).join("\n");
  return [text.replace(/\s+$/, ""), closing].filter(Boolean).join("\n\n");
}

/** `https://…/hotels/<id>` with campaign parameters, so the hotel can tell where a visit came from. */
export function withUtm(url: string, source = "facebook"): string {
  try {
    const parsed = new URL(url);
    parsed.searchParams.set("utm_source", source);
    parsed.searchParams.set("utm_medium", "social");
    return parsed.toString();
  } catch {
    return url;
  }
}

export function withoutUtm(url: string): string {
  try {
    const parsed = new URL(url);
    for (const key of [...parsed.searchParams.keys()]) {
      if (key.startsWith("utm_")) parsed.searchParams.delete(key);
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

export function hasUtm(url: string): boolean {
  try {
    return [...new URL(url).searchParams.keys()].some((key) => key.startsWith("utm_"));
  } catch {
    return false;
  }
}

export function isHttpUrl(value: string): boolean {
  try {
    return /^https?:$/.test(new URL(value).protocol);
  } catch {
    return false;
  }
}
