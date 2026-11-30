"use client";

import { Star } from "lucide-react";
import { useTranslation } from "react-i18next";
import i18n from "@/i18n";
import { cn } from "@/lib/utils";

/** The word for a whole-star score (1–5), in the current language. */
export function scoreLabel(score: number) {
  return i18n.t(`reviews:starRating.score${score}`);
}

/** Read-only stars for a 1.0–5.0 score; a fractional star is drawn partly filled. */
export function StarDisplay({ value, className, size = "size-4" }: { value: number; className?: string; size?: string }) {
  const { t } = useTranslation("reviews");
  return (
    <span className={cn("inline-flex items-center gap-0.5", className)} role="img" aria-label={t("starRating.outOfFive", { value: value.toFixed(1) })}>
      {[1, 2, 3, 4, 5].map((star) => {
        const fill = Math.max(0, Math.min(1, value - (star - 1)));
        return (
          <span key={star} className="relative inline-flex">
            <Star className={cn(size, "text-muted-foreground/40")} />
            {fill > 0 && (
              <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
                <Star className={cn(size, "fill-amber-400 text-amber-400")} />
              </span>
            )}
          </span>
        );
      })}
    </span>
  );
}

/** Whole-star picker, keyboard friendly: each star is a radio of the group. */
export function StarInput({
  value,
  onChange,
  label,
  disabled,
}: {
  value: number | undefined;
  onChange: (score: number) => void;
  label: string;
  disabled?: boolean;
}) {
  const { t } = useTranslation("reviews");
  return (
    <div className="flex items-center gap-2">
      <div className="flex items-center gap-1" role="radiogroup" aria-label={label}>
        {[1, 2, 3, 4, 5].map((star) => {
          const active = value !== undefined && star <= value;
          return (
            <button
              key={star}
              type="button"
              role="radio"
              aria-checked={value === star}
              aria-label={t("starRating.starOption", { star, label: scoreLabel(star) })}
              disabled={disabled}
              onClick={() => onChange(star)}
              className="flex size-10 items-center justify-center rounded-md transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Star className={cn("size-6", active ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40")} />
            </button>
          );
        })}
      </div>
      <span className="min-w-20 text-xs font-semibold text-muted-foreground">
        {value !== undefined ? scoreLabel(Math.round(value)) : t("starRating.notRated")}
      </span>
    </div>
  );
}
