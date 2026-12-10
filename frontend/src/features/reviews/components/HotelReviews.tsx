"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Flag, Loader2, MessageSquareText, RotateCcw, Star } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ReviewListQuery, TripType } from "@stayreco/shared";
import Pagination from "@/components/common/pagination/Pagination";
import { Button } from "@/components/ui/button";
import i18n from "@/i18n";
import { cn } from "@/lib/utils";
import { getApiErrorMessage } from "@/lib/api-error";
import { formatDate } from "@/features/stays/lib/format";
import { useHotelRatingSummary, useHotelReviews } from "@/features/account/api/rewards-queries";
import { ActionMenu } from "@/components/common/ActionBar";
import { useAuthStore } from "@/lib/auth-store";
import { StarDisplay } from "./StarRating";
import { ReviewPhotos } from "./ReviewPhotos";
import { ReviewReportDialog, type ReportTarget } from "./ReviewReportDialog";

const PAGE_SIZE = 5;

const SORTS: Array<{ id: ReviewListQuery["sort"]; key: string }> = [
  { id: "newest", key: "newest" },
  { id: "rating-desc", key: "ratingDesc" },
  { id: "rating-asc", key: "ratingAsc" },
];

export function ratingWord(average: number) {
  if (average >= 4.5) return i18n.t("reviews:hotelReviews.ratingWord.exceptional");
  if (average >= 4) return i18n.t("reviews:hotelReviews.ratingWord.veryGood");
  if (average >= 3) return i18n.t("reviews:hotelReviews.ratingWord.good");
  if (average >= 2) return i18n.t("reviews:hotelReviews.ratingWord.average");
  return i18n.t("reviews:hotelReviews.ratingWord.poor");
}

/** Reviews section of the hotel page: the figures (`rating-summary`) and the visible reviews, paged. */
export function HotelReviews({ hotelId }: { hotelId: string }) {
  const { t } = useTranslation("reviews");
  const [sort, setSort] = useState<ReviewListQuery["sort"]>("newest");
  const [minRating, setMinRating] = useState<number | undefined>(undefined);
  const [tripType, setTripType] = useState<TripType | undefined>(undefined);
  const [page, setPage] = useState(1);
  const summaryQuery = useHotelRatingSummary(hotelId);
  const reviewsQuery = useHotelReviews(hotelId, { sort, minRating, tripType, page, pageSize: PAGE_SIZE });
  const summary = summaryQuery.data;
  const reviews = reviewsQuery.data?.reviews ?? [];
  const meta = reviewsQuery.data?.meta;
  const user = useAuthStore((state) => state.user);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [reporting, setReporting] = useState<ReportTarget | null>(null);

  /** Reporting needs an account; a guest is sent to sign in and comes back to this hotel's reviews. */
  const startReport = (target: ReportTarget) => {
    if (!user) {
      const query = searchParams.toString();
      const back = `${pathname}${query ? `?${query}` : ""}#reviews`;
      router.push(`/login?next=${encodeURIComponent(back)}`);
      return;
    }
    setReporting(target);
  };

  const changeFilter = (next: {
    sort?: ReviewListQuery["sort"];
    minRating?: number | undefined;
    tripType?: TripType | undefined;
  }) => {
    if (next.sort !== undefined) setSort(next.sort);
    if ("minRating" in next) setMinRating(next.minRating);
    if ("tripType" in next) setTripType(next.tripType);
    setPage(1);
  };

  return (
    <section id="reviews" className="scroll-mt-36 rounded-2xl border border-border bg-card p-5 shadow-2xs sm:p-6">
      <h2 className="mb-4 flex items-center gap-2 text-lg font-bold text-foreground">
        <MessageSquareText className="size-5 text-primary" aria-hidden /> {t("hotelReviews.title")}
      </h2>

      {summaryQuery.isLoading ? (
        <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> {t("hotelReviews.loading")}
        </div>
      ) : summaryQuery.error || !summary ? (
        <div className="flex flex-col items-center gap-2 py-6 text-center">
          <p className="text-sm text-muted-foreground">{getApiErrorMessage(summaryQuery.error, t("hotelReviews.loadFailed"))}</p>
          <Button variant="outline" className="h-10 gap-1.5" onClick={() => void summaryQuery.refetch()}>
            <RotateCcw className="size-3.5" /> {t("hotelReviews.retry")}
          </Button>
        </div>
      ) : summary.count === 0 ? (
        <div className="rounded-xl bg-muted p-6 text-center">
          <Star className="mx-auto size-7 text-muted-foreground/50" aria-hidden />
          <p className="mt-2 text-sm font-semibold text-foreground">{t("hotelReviews.emptyTitle")}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("hotelReviews.emptyBody")}
          </p>
        </div>
      ) : (
        <>
          <div className="grid gap-6 border-b border-border pb-6 md:grid-cols-12">
            <div className="flex flex-col items-center justify-center rounded-xl bg-primary/5 p-4 text-center md:col-span-3">
              <span className="text-4xl font-bold text-primary">{summary.average.toFixed(1)}</span>
              <StarDisplay value={summary.average} className="mt-1" />
              <span className="mt-1 text-xs font-semibold text-foreground">{ratingWord(summary.average)}</span>
              <span className="text-xs text-muted-foreground">{t("hotelReviews.countFromGuests", { count: summary.count })}</span>
            </div>

            <div className="space-y-1.5 md:col-span-4">
              {[...summary.distribution]
                .sort((a, b) => b.star - a.star)
                .map((bucket) => {
                  const share = summary.count ? Math.round((bucket.count / summary.count) * 100) : 0;
                  const active = minRating === bucket.star;
                  return (
                    <button
                      key={bucket.star}
                      type="button"
                      onClick={() => changeFilter({ minRating: active ? undefined : bucket.star })}
                      aria-pressed={active}
                      className={cn(
                        "flex min-h-8 w-full items-center gap-2 rounded px-1 text-xs transition-colors hover:bg-muted",
                        active && "bg-primary/5",
                      )}
                      aria-label={t("hotelReviews.filterStars", { star: bucket.star, count: bucket.count })}
                    >
                      <span className="w-8 text-left font-semibold text-foreground">{bucket.star} ★</span>
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                        <span className="block h-full rounded-full bg-amber-400" style={{ width: `${share}%` }} />
                      </span>
                      <span className="w-8 text-right text-muted-foreground">{bucket.count}</span>
                    </button>
                  );
                })}
            </div>

            <div className="space-y-2 md:col-span-5">
              {summary.criteria.map((criterion) => (
                <div key={criterion.criterionId} className="space-y-0.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground">{criterion.name}</span>
                    <span className="font-semibold text-foreground">{criterion.average.toFixed(1)}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${(criterion.average / 5) * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {summary.byTripType.length > 0 && (
            <div className="mt-5 space-y-2">
              <p id="reviews-by-trip" className="text-xs font-semibold text-muted-foreground">
                {t("hotelReviews.byTripType")}
              </p>
              {/* Booking.com's traveller types: what each kind of guest gave, as they said it when reviewing. */}
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-labelledby="reviews-by-trip">
                {summary.byTripType.map((item) => {
                  const active = tripType === item.tripType;
                  return (
                    <button
                      key={item.tripType}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => changeFilter({ tripType: active ? undefined : item.tripType })}
                      className={cn(
                        "inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm transition-colors",
                        active
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-card text-foreground hover:bg-muted",
                      )}
                    >
                      <span className="font-semibold">{t(`tripType.${item.tripType}`)}</span>
                      <span className="inline-flex items-center gap-0.5 font-bold">
                        {item.average.toFixed(1)} <Star className="size-3 fill-current" aria-hidden />
                      </span>
                      <span className={active ? "text-primary-foreground/80" : "text-muted-foreground"}>
                        ({item.count})
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t("hotelReviews.sortLabel")}>
              {SORTS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={sort === item.id}
                  onClick={() => changeFilter({ sort: item.id })}
                  className={cn(
                    "min-h-10 rounded-full border px-3.5 text-sm font-semibold transition-colors",
                    sort === item.id
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:bg-muted",
                  )}
                >
                  {t(`hotelReviews.sort.${item.key}`)}
                </button>
              ))}
            </div>
            {minRating !== undefined && (
              <button
                type="button"
                onClick={() => changeFilter({ minRating: undefined })}
                className="min-h-10 text-sm font-semibold text-primary hover:underline"
              >
                {t("hotelReviews.clearFilter", { star: minRating })}
              </button>
            )}
          </div>

          {reviewsQuery.isLoading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> {t("hotelReviews.loading")}
            </div>
          ) : reviewsQuery.error ? (
            <div className="flex flex-col items-center gap-2 py-6 text-center">
              <p className="text-sm text-muted-foreground">{getApiErrorMessage(reviewsQuery.error)}</p>
              <Button variant="outline" className="h-10 gap-1.5" onClick={() => void reviewsQuery.refetch()}>
                <RotateCcw className="size-4" /> {t("hotelReviews.retry")}
              </Button>
            </div>
          ) : reviews.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{t("hotelReviews.noMatch")}</p>
          ) : (
            <ul className={cn("space-y-4", reviewsQuery.isPlaceholderData && "opacity-60")}>
              {reviews.map((review) => (
                <li key={review.id} className="space-y-2 rounded-xl border border-border p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="flex size-9 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary">
                        {review.authorName.charAt(0)}
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-foreground">{review.authorName}</p>
                        <p className="text-xs text-muted-foreground">
                          {review.tripType && <>{t(`tripType.${review.tripType}`)} · </>}
                          {t("hotelReviews.stayedUntil", { date: formatDate(review.stayedAt) })}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-2 py-1 text-xs font-bold text-primary-foreground">
                        {review.overallRating.toFixed(1)} <Star className="size-3 fill-current" />
                      </span>
                      <ActionMenu
                        variant="icon"
                        label={t("hotelReviews.actionsFor", { name: review.authorName })}
                        items={[
                          {
                            label: t("hotelReviews.report"),
                            description: user
                              ? t("hotelReviews.reportHint")
                              : t("hotelReviews.reportNeedsLogin"),
                            icon: Flag,
                            destructive: true,
                            onSelect: () => startReport({ reviewId: review.id, authorName: review.authorName }),
                          },
                        ]}
                      />
                    </div>
                  </div>
                  {review.title && <h3 className="text-sm font-bold text-foreground">{review.title}</h3>}
                  <p className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{review.content}</p>
                  <ReviewPhotos
                    images={review.images}
                    authorName={review.authorName}
                    onReport={(image) =>
                      startReport({ reviewId: review.id, reviewImageId: image.id, authorName: review.authorName })
                    }
                  />
                </li>
              ))}
            </ul>
          )}

          {meta && meta.totalPages > 1 && (
            <Pagination className="mt-4" currentPage={meta.page} totalPages={meta.totalPages} onPageChange={setPage} />
          )}
        </>
      )}
      <ReviewReportDialog target={reporting} onClose={() => setReporting(null)} />
    </section>
  );
}
