"use client";

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Hash, Link2, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  MAX_HASHTAGS,
  hasUtm,
  isHttpUrl,
  joinPostExtras,
  normalizeHashtag,
  splitPostExtras,
  withUtm,
  withoutUtm,
} from "../lib/post-extras";

/**
 * Hashtags and the link from the Facebook post back to the website. Both live at the end of the post's body for now
 * (the API has no field for them, see `be-request-marketing-hashtags-link.md`): the panel reads that closing
 * paragraph and rewrites it, so the textarea always shows exactly what will be posted.
 */
export function PostExtrasPanel({
  body,
  onBodyChange,
  disabled,
  hotelId,
  hotelName,
  city,
  hasImage,
}: {
  body: string;
  onBodyChange: (body: string) => void;
  disabled?: boolean;
  hotelId?: string;
  hotelName?: string;
  city?: string;
  /** A post with a picture goes out as a photo: the link is text in the caption, without a preview card. */
  hasImage: boolean;
}) {
  const { t } = useTranslation("staff");
  const extras = useMemo(() => splitPostExtras(body), [body]);
  const [tag, setTag] = useState("");
  const [link, setLink] = useState(extras.link);
  const [linkError, setLinkError] = useState<string | null>(null);

  const write = (next: Partial<typeof extras>) => onBodyChange(joinPostExtras({ ...extras, ...next }));

  const suggestions = useMemo(() => {
    const raw = ["StayReco", hotelName, city, city ? `Du lịch ${city}` : undefined];
    const tags = raw.map((value) => (value ? normalizeHashtag(value) : null)).filter((value): value is string => !!value);
    return [...new Set(tags)].filter((value) => !extras.hashtags.some((have) => have.toLowerCase() === value.toLowerCase()));
  }, [hotelName, city, extras.hashtags]);

  const addTags = (values: string[]) => {
    const next = [...extras.hashtags];
    for (const value of values) {
      const normalized = normalizeHashtag(value);
      if (normalized && !next.some((have) => have.toLowerCase() === normalized.toLowerCase())) next.push(normalized);
    }
    write({ hashtags: next.slice(0, MAX_HASHTAGS) });
    setTag("");
  };

  const applyLink = (value: string) => {
    const trimmed = value.trim();
    setLink(trimmed);
    if (!trimmed) {
      setLinkError(null);
      write({ link: "" });
      return;
    }
    if (!isHttpUrl(trimmed)) {
      setLinkError(t("marketingDetail.extras.linkInvalid"));
      return;
    }
    setLinkError(null);
    write({ link: trimmed });
  };

  const hotelUrl = hotelId && typeof window !== "undefined" ? `${window.location.origin}/hotels/${hotelId}` : "";
  const tracked = extras.link ? hasUtm(extras.link) : false;

  return (
    <div className="space-y-4 rounded-xl border border-border bg-card p-4 shadow-2xs">
      <div className="space-y-2">
        <Label htmlFor="post-hashtag" className="flex items-center gap-1.5 text-xs font-semibold">
          <Hash className="size-3.5 text-primary" aria-hidden /> {t("marketingDetail.extras.hashtags")}
        </Label>
        {extras.hashtags.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">
            {extras.hashtags.map((value) => (
              <li key={value} className="inline-flex items-center gap-1 rounded-full bg-primary/10 py-1 pl-2.5 pr-1 text-xs font-semibold text-primary">
                {value}
                <button
                  type="button"
                  disabled={disabled}
                  aria-label={t("marketingDetail.extras.removeTag", { tag: value })}
                  className="flex size-5 items-center justify-center rounded-full hover:bg-primary/15 disabled:opacity-50"
                  onClick={() => write({ hashtags: extras.hashtags.filter((have) => have !== value) })}
                >
                  <X className="size-3" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <Input
            id="post-hashtag"
            value={tag}
            disabled={disabled || extras.hashtags.length >= MAX_HASHTAGS}
            placeholder={t("marketingDetail.extras.hashtagPlaceholder")}
            className="h-10"
            onChange={(event) => setTag(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === ",") {
                event.preventDefault();
                addTags(tag.split(/[,\s]+/));
              }
            }}
          />
          <Button
            type="button"
            variant="outline"
            className="h-10 shrink-0 gap-1.5"
            disabled={disabled || !tag.trim() || extras.hashtags.length >= MAX_HASHTAGS}
            onClick={() => addTags(tag.split(/[,\s]+/))}
          >
            <Plus className="size-4" aria-hidden /> {t("marketingDetail.extras.add")}
          </Button>
        </div>
        {suggestions.length > 0 && extras.hashtags.length < MAX_HASHTAGS && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted-foreground">{t("marketingDetail.extras.suggested")}</span>
            {suggestions.map((value) => (
              <button
                key={value}
                type="button"
                disabled={disabled}
                className="rounded-full border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
                onClick={() => addTags([value])}
              >
                {value}
              </button>
            ))}
          </div>
        )}
        <p className="text-xs text-muted-foreground">{t("marketingDetail.extras.hashtagHint", { max: MAX_HASHTAGS })}</p>
      </div>

      <div className="space-y-2 border-t border-border pt-4">
        <Label htmlFor="post-link" className="flex items-center gap-1.5 text-xs font-semibold">
          <Link2 className="size-3.5 text-primary" aria-hidden /> {t("marketingDetail.extras.link")}
        </Label>
        <div className="flex gap-2">
          <Input
            id="post-link"
            inputMode="url"
            value={link}
            disabled={disabled}
            placeholder="https://"
            aria-invalid={!!linkError}
            className="h-10"
            onChange={(event) => applyLink(event.target.value)}
          />
          {hotelUrl && (
            <Button type="button" variant="outline" className="h-10 shrink-0" disabled={disabled} onClick={() => applyLink(hotelUrl)}>
              {t("marketingDetail.extras.useHotelPage")}
            </Button>
          )}
        </div>
        {linkError && <p className="text-xs text-destructive">{linkError}</p>}
        {extras.link && (
          <label className="flex cursor-pointer items-start gap-2 text-xs text-foreground">
            <input
              type="checkbox"
              className="mt-0.5 size-4"
              checked={tracked}
              disabled={disabled}
              onChange={(event) => {
                const next = event.target.checked ? withUtm(extras.link) : withoutUtm(extras.link);
                setLink(next);
                write({ link: next });
              }}
            />
            <span>
              {t("marketingDetail.extras.utm")}
              <span className="block text-muted-foreground">{t("marketingDetail.extras.utmHint")}</span>
            </span>
          </label>
        )}
        <p className="text-xs text-muted-foreground">
          {hasImage ? t("marketingDetail.extras.linkWithImage") : t("marketingDetail.extras.linkHint")}
        </p>
      </div>

      <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">{t("marketingDetail.extras.pendingApi")}</p>
    </div>
  );
}
