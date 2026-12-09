'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useParams, useRouter } from 'next/navigation';
import { useTranslation } from 'react-i18next';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Edit2,
  Info,
  Loader2,
  MapPin,
  Send,
  ShieldCheck,
} from 'lucide-react';
import {
  createReviewSchema,
  TripType,
  type RatingCriterion,
  type Review,
  type ReviewImage,
} from '@stayreco/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { EmptyState, ErrorState } from '@/components/common/StateViews';
import { getApiErrorCode, getApiErrorMessage, getApiFieldErrors, validateWith } from '@/lib/api-error';
import { cn } from '@/lib/utils';
import { FALLBACK_HOTEL_IMAGE } from '@/features/booking/lib/booking-status';
import {
  BookingBreadcrumb,
  BookingPageLoading,
  linkButton,
} from '@/features/account/booking-detail/BookingPageParts';
import { useBooking } from '@/features/booking/api/booking-queries';
import {
  useCreateReview,
  useDeleteReviewImage,
  useMyReviews,
  useRatingCriteria,
  useReviewEligibility,
  useUpdateReview,
  useUploadReviewImage,
} from '@/features/account/api/rewards-queries';
import { notify } from '@/features/account/AccountShell';
import {
  checkReviewPhoto,
  ReviewPhotoPicker,
  type PendingPhoto,
} from '@/features/reviews/components/ReviewPhotoPicker';
import { StarDisplay, StarInput } from '@/features/reviews/components/StarRating';
import { formatDate, formatDateTime } from '@/features/stays/lib/format';

const CONTENT_MIN = 10;
const CONTENT_MAX = 5000;

/** Eligibility reasons the page explains; others fall back to a generic line. */
const KNOWN_REASONS = ['REVIEW_NOT_ALLOWED', 'REVIEW_WINDOW_CLOSED', 'REVIEW_ALREADY_EXISTS'];

/** The weighted average the backend will compute, shown live so the guest sees what their stars add up to. */
function previewOverall(criteria: RatingCriterion[], scores: Record<string, number>) {
  const scored = criteria.filter((criterion) => scores[criterion.id] !== undefined);
  if (scored.length !== criteria.length || criteria.length === 0) return null;
  const totalWeight = criteria.reduce((sum, criterion) => sum + criterion.weight, 0) || 1;
  const value = criteria.reduce((sum, criterion) => sum + scores[criterion.id] * criterion.weight, 0) / totalWeight;
  return Math.round(value * 10) / 10;
}

function ReviewForm({
  bookingId,
  criteria,
  existing,
  closesAt,
}: {
  bookingId: string;
  criteria: RatingCriterion[];
  existing: Review | null;
  closesAt: string | null;
}) {
  const { t } = useTranslation('reviews');
  const router = useRouter();
  const createReview = useCreateReview();
  const updateReview = useUpdateReview();
  const uploadImage = useUploadReviewImage();
  const deleteImage = useDeleteReviewImage();
  // Photos picked here are uploaded once the review exists; `uploading` counts them for the button.
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const pending = createReview.isPending || updateReview.isPending || uploading !== null;
  const savedImages: ReviewImage[] = existing?.images ?? [];

  const addPhotos = async (files: File[]) => {
    setPhotoError(null);
    const problems: string[] = [];
    const accepted: PendingPhoto[] = [];
    for (const file of files) {
      const problem = await checkReviewPhoto(file);
      if (problem) problems.push(problem);
      else accepted.push({ id: `${file.name}-${file.lastModified}-${Math.random()}`, file, url: URL.createObjectURL(file) });
    }
    if (accepted.length > 0) setPhotos((current) => [...current, ...accepted]);
    if (problems.length > 0) setPhotoError(problems.join(' '));
  };

  const removeSaved = (image: ReviewImage) => {
    if (!window.confirm(t('reviewPage.form.confirmRemovePhoto'))) return;
    setPhotoError(null);
    deleteImage.mutate(image.id, {
      onSuccess: () => notify.success(t('reviewPage.form.photoRemoved')),
      onError: (error) =>
        setPhotoError(
          getApiErrorCode(error) === 'REVIEW_IMAGE_REPORTED'
            ? t('reviewPage.form.photoReported')
            : getApiErrorMessage(error, t('reviewPage.form.removePhotoFailed')),
        ),
    });
  };

  const [title, setTitle] = useState(existing?.title ?? '');
  const [content, setContent] = useState(existing?.content ?? '');
  // What kind of trip it was (Booking.com's traveller types); optional, '' when not said.
  const [tripType, setTripType] = useState<TripType | ''>(existing?.tripType ?? '');
  const [scores, setScores] = useState<Record<string, number>>(() =>
    Object.fromEntries((existing?.subRatings ?? []).map((rating) => [rating.criterionId, rating.score])),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const [showMissing, setShowMissing] = useState(false);
  const submitted = useRef(false);

  const overall = previewOverall(criteria, scores);
  const missing = criteria.filter((criterion) => scores[criterion.id] === undefined);

  // Leaving with unsaved words loses up to 5,000 characters: ask first. Cleared once the review is saved.
  const initialScores = useMemo(
    () => JSON.stringify(Object.fromEntries((existing?.subRatings ?? []).map((r) => [r.criterionId, r.score]))),
    [existing],
  );
  const dirty =
    title !== (existing?.title ?? '') ||
    content !== (existing?.content ?? '') ||
    tripType !== (existing?.tripType ?? '') ||
    JSON.stringify(scores) !== initialScores ||
    photos.length > 0;
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (submitted.current) return;
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    if (missing.length > 0) {
      setShowMissing(true);
      setFormError(t('reviewPage.form.missingCriteria', { count: missing.length }));
      document
        .getElementById(`criterion-${missing[0].id}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const input = {
      title: title.trim() || undefined,
      content: content.trim(),
      subRatings: criteria.map((criterion) => ({ criterionId: criterion.id, score: scores[criterion.id] })),
      // Left out when never said; `null` takes back one said before.
      tripType: tripType || (existing?.tripType ? null : undefined),
    };
    const result = validateWith(createReviewSchema, input);
    if (result.errors) {
      setErrors(result.errors);
      return;
    }
    setErrors({});

    const onError = (error: unknown) => {
      setErrors(getApiFieldErrors(error));
      setFormError(getApiErrorMessage(error, t('reviewPage.form.sendFailed')));
    };
    // The words are saved first; then each picked photo is sent one by one, so a refused photo does not lose the
    // review. Whatever could not be uploaded is reported, and the guest can add it again while editing is open.
    const onSuccess = async (review: Review) => {
      submitted.current = true;
      const failed: string[] = [];
      if (photos.length > 0) {
        setUploading({ done: 0, total: photos.length });
        for (const [index, photo] of photos.entries()) {
          try {
            await uploadImage.mutateAsync({ reviewId: review.id, file: photo.file });
          } catch (error) {
            failed.push(`${photo.file.name}: ${getApiErrorMessage(error, t('reviewPage.form.uploadFailedOne'))}`);
          }
          setUploading({ done: index + 1, total: photos.length });
        }
      }
      if (failed.length > 0) {
        notify.error(t('reviewPage.form.uploadFailed', { count: failed.length }), failed.join(' · '));
      }
      router.replace(`/account/bookings/${bookingId}?reviewed=${review.isVisible ? 'visible' : 'hidden'}`);
    };

    if (existing) {
      // Sending `subRatings` replaces all of them, so the whole set always goes.
      updateReview.mutate({ reviewId: existing.id, input: result.data }, { onSuccess, onError });
    } else {
      createReview.mutate({ bookingId, input: result.data }, { onSuccess, onError });
    }
  };

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      <Card className="space-y-5 rounded-xl border border-border bg-card p-5 shadow-xs sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <h2 className="text-lg font-bold text-foreground">{t('reviewPage.form.criteriaTitle')}</h2>
          <div className="flex items-center gap-2 rounded-lg bg-muted px-3 py-1.5">
            <span className="text-xs font-semibold text-muted-foreground uppercase">{t('reviewPage.form.overall')}</span>
            <span className="text-lg font-bold text-primary">{overall !== null ? overall.toFixed(1) : '—'}</span>
            {overall !== null && <StarDisplay value={overall} size="size-3.5" />}
          </div>
        </div>
        <p className="-mt-2 text-xs text-muted-foreground">
          {t('reviewPage.form.overallHint')}
        </p>

        <ul className="divide-y divide-border">
          {criteria.map((criterion) => (
            <li
              key={criterion.id}
              id={`criterion-${criterion.id}`}
              className={cn(
                'flex scroll-mt-28 flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between',
                showMissing && scores[criterion.id] === undefined && '-mx-3 rounded-lg bg-red-50 px-3',
              )}
            >
              <div>
                <p className="text-sm font-semibold text-foreground">{criterion.name}</p>
                {criterion.description && <p className="text-sm text-muted-foreground">{criterion.description}</p>}
                {showMissing && scores[criterion.id] === undefined && (
                  <p className="text-sm font-semibold text-red-600">{t('reviewPage.form.notRated')}</p>
                )}
              </div>
              <StarInput
                label={criterion.name}
                value={scores[criterion.id]}
                disabled={pending}
                onChange={(score) => setScores((prev) => ({ ...prev, [criterion.id]: score }))}
              />
            </li>
          ))}
        </ul>
      </Card>

      <Card className="space-y-5 rounded-xl border border-border bg-card p-5 shadow-xs sm:p-7">
        <h2 className="border-b border-border pb-3 text-lg font-bold text-foreground">{t('reviewPage.form.shareTitle')}</h2>

        <div className="space-y-1.5">
          <p id="trip-type" className="text-xs font-semibold text-foreground sm:text-sm">
            {t('tripPicker.title')} <span className="font-normal text-muted-foreground">{t('reviewPage.form.optional')}</span>
          </p>
          <p className="text-xs text-muted-foreground">{t('tripPicker.hint')}</p>
          <div className="flex flex-wrap gap-1.5 pt-1" role="radiogroup" aria-labelledby="trip-type">
            {([...Object.values(TripType), ''] as const).map((value) => {
              const active = tripType === value;
              return (
                <button
                  key={value || 'none'}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setTripType(value)}
                  className={cn(
                    'min-h-10 rounded-full border px-3.5 text-sm font-semibold transition-colors',
                    active
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-card text-muted-foreground hover:bg-muted',
                  )}
                >
                  {value ? t(`tripType.${value}`) : t('tripPicker.none')}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="title" className="text-xs font-semibold text-foreground sm:text-sm">
            {t('reviewPage.form.titleLabel')} <span className="font-normal text-muted-foreground">{t('reviewPage.form.optional')}</span>
          </Label>
          <Input
            id="title"
            value={title}
            maxLength={255}
            disabled={pending}
            onChange={(event) => setTitle(event.target.value)}
            placeholder={t('reviewPage.form.titlePlaceholder')}
            aria-invalid={!!errors.title}
            className="h-11"
          />
          {errors.title && <p className="text-xs text-red-600">{errors.title}</p>}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="content" className="text-xs font-semibold text-foreground sm:text-sm">
            {t('reviewPage.form.contentLabel')} <span className="text-red-500">*</span>
          </Label>
          <Textarea
            id="content"
            rows={6}
            value={content}
            maxLength={CONTENT_MAX}
            disabled={pending}
            onChange={(event) => setContent(event.target.value)}
            placeholder={t('reviewPage.form.contentPlaceholder')}
            aria-invalid={!!errors.content}
            className="min-h-36 text-base sm:text-sm"
          />
          <div className="flex justify-between text-xs">
            <span className={errors.content ? 'text-red-600' : 'text-muted-foreground'}>
              {errors.content ?? t('reviewPage.form.contentMin', { min: CONTENT_MIN })}
            </span>
            <span className="text-muted-foreground">
              {content.trim().length}/{CONTENT_MAX}
            </span>
          </div>
        </div>

        <ReviewPhotoPicker
          saved={savedImages}
          pending={photos}
          onAdd={(files) => void addPhotos(files)}
          onRemovePending={(id) => setPhotos((current) => current.filter((photo) => photo.id !== id))}
          onRemoveSaved={existing ? removeSaved : undefined}
          removingId={deleteImage.isPending ? deleteImage.variables : null}
          disabled={pending}
          error={photoError}
        />

        <div className="flex items-start gap-2 rounded-lg bg-muted p-3 text-xs text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0 text-primary" />
          <p className="leading-relaxed">
            {t('reviewPage.form.publicNotice')}
            {closesAt && t('reviewPage.form.editUntil', { date: formatDateTime(closesAt) })}
          </p>
        </div>
      </Card>

      {formError && (
        <Alert variant="destructive" className="bg-red-50">
          <AlertTitle className="text-xs">{t('reviewPage.form.errorTitle')}</AlertTitle>
          <AlertDescription className="mt-1 text-xs">{formError}</AlertDescription>
        </Alert>
      )}

      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="h-11 w-full gap-2 px-8 sm:w-auto">
          {pending ? <Loader2 className="size-4 animate-spin" /> : existing ? <Edit2 className="size-4" /> : <Send className="size-4" />}
          {uploading
            ? t('reviewPage.form.uploading', { current: Math.min(uploading.done + 1, uploading.total), total: uploading.total })
            : existing
              ? t('reviewPage.form.saveEdit')
              : t('reviewPage.form.submit')}
        </Button>
      </div>
    </form>
  );
}

function ReviewSummary({ review }: { review: Review }) {
  const { t } = useTranslation('reviews');
  return (
    <Card className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-xs sm:p-7">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-3xl font-bold text-primary">{review.overallRating.toFixed(1)}</span>
        <StarDisplay value={review.overallRating} />
        {!review.isVisible && (
          <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground">
            {t('reviewPage.summary.hidden')}
          </span>
        )}
      </div>
      {review.tripType && (
        <p className="text-xs font-semibold text-muted-foreground">{t(`tripType.${review.tripType}`)}</p>
      )}
      {review.title && <h3 className="text-base font-bold text-foreground">{review.title}</h3>}
      <p className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{review.content}</p>
      {review.images.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {review.images.map((image) => (
            <li key={image.id} className="aspect-square overflow-hidden rounded-lg bg-muted">
              {/* eslint-disable-next-line @next/next/no-img-element -- review photos come from storage at their own size */}
              <img src={image.url} alt={t('reviewPage.summary.photoAlt')} className="size-full object-cover" />
            </li>
          ))}
        </ul>
      )}
      <ul className="grid grid-cols-1 gap-2 border-t border-border pt-3 sm:grid-cols-2">
        {review.subRatings.map((rating) => (
          <li key={rating.criterionId} className="flex items-center justify-between gap-2 text-xs">
            <span className="text-muted-foreground">{rating.name}</span>
            <span className="font-semibold text-foreground">{rating.score.toFixed(1)}</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">{t('reviewPage.summary.writtenAt', { date: formatDateTime(review.createdAt) })}</p>
    </Card>
  );
}

export default function ReviewBookingPage() {
  const { t } = useTranslation('reviews');
  const params = useParams<{ id: string }>();
  const bookingId = params.id;
  // When the page was opened; the API still refuses an edit sent after the window closes.
  const [openedAt] = useState(() => Date.now());
  const bookingQuery = useBooking(bookingId);
  const eligibilityQuery = useReviewEligibility(bookingId);
  const criteriaQuery = useRatingCriteria();
  const eligibility = eligibilityQuery.data;
  // There is no GET /reviews/:id: the review already written is read back from the author's own list.
  const myReviewsQuery = useMyReviews({ pageSize: 100 }, !!eligibility?.reviewId);
  const existing = useMemo(
    () => myReviewsQuery.data?.reviews.find((review) => review.id === eligibility?.reviewId) ?? null,
    [myReviewsQuery.data, eligibility?.reviewId],
  );

  const booking = bookingQuery.data;
  const loading =
    bookingQuery.isLoading ||
    eligibilityQuery.isLoading ||
    criteriaQuery.isLoading ||
    (!!eligibility?.reviewId && myReviewsQuery.isLoading);
  const error = bookingQuery.error ?? eligibilityQuery.error ?? criteriaQuery.error ?? myReviewsQuery.error;

  const windowOpen = !!eligibility?.closesAt && new Date(eligibility.closesAt).getTime() > openedAt;
  // A written review can be edited while the window is open (the API refuses after it).
  const editable = !!existing && windowOpen;
  const canWrite = !!eligibility?.canReview;

  const breadcrumb = (
    <BookingBreadcrumb
      items={[
        { label: t('reviewPage.breadcrumb.account'), href: '/account/profile' },
        { label: t('reviewPage.breadcrumb.myTrips'), href: '/account/bookings' },
        { label: booking ? t('reviewPage.breadcrumb.detailCode', { code: booking.code }) : t('reviewPage.breadcrumb.detail'), href: `/account/bookings/${bookingId}` },
        { label: existing ? t('reviewPage.breadcrumb.yourReview') : t('reviewPage.breadcrumb.write'), active: true },
      ]}
    />
  );

  if (loading) {
    return (
      <>
        {breadcrumb}
        <BookingPageLoading label={t('reviewPage.loading')} />
      </>
    );
  }

  if (error || !booking || !eligibility || !criteriaQuery.data) {
    return (
      <>
        {breadcrumb}
        <div className="mx-auto max-w-lg px-4 py-14">
          <ErrorState
            title={t('reviewPage.error.title')}
            error={error}
            fallback={t('reviewPage.error.fallback')}
            onRetry={() => {
              void bookingQuery.refetch();
              void eligibilityQuery.refetch();
              void criteriaQuery.refetch();
              if (eligibility?.reviewId) void myReviewsQuery.refetch();
            }}
            action={
              <Link href="/account/bookings" className={linkButton('ghost')}>
                {t('reviewPage.breadcrumb.myTrips')}
              </Link>
            }
          />
        </div>
      </>
    );
  }

  return (
    <>
      {breadcrumb}
      <div className="mx-auto w-full max-w-marketplace px-4 py-6 sm:px-6 sm:py-8">
        <div className="mb-6">
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {existing ? (editable ? t('reviewPage.heading.edit') : t('reviewPage.heading.yours')) : t('reviewPage.heading.new')}
          </h1>
          <p className="mt-1.5 max-w-3xl text-sm text-muted-foreground">
            {t('reviewPage.intro', { hotel: booking.hotel.name })}
          </p>
        </div>

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-8">
          <div className="space-y-6 lg:col-span-8">
            {canWrite || editable ? (
              <ReviewForm
                bookingId={booking.id}
                criteria={criteriaQuery.data}
                existing={editable ? existing : null}
                closesAt={eligibility.closesAt}
              />
            ) : existing ? (
              <>
                <Alert className="border-border bg-card">
                  <Clock className="size-4" />
                  <AlertDescription className="text-sm">
                    {t('reviewPage.editClosed')}
                  </AlertDescription>
                </Alert>
                <ReviewSummary review={existing} />
              </>
            ) : (
              <EmptyState
                icon={Info}
                title={
                  KNOWN_REASONS.includes(eligibility.reason ?? '')
                    ? t(`reviewPage.reasons.${eligibility.reason}`)
                    : t('reviewPage.reasons.default')
                }
                action={
                  <Link href={`/account/bookings/${booking.id}`} className={linkButton('default')}>
                    {t('reviewPage.backToBooking')}
                  </Link>
                }
              />
            )}
          </div>

          <aside className="space-y-4 lg:sticky lg:top-24 lg:col-span-4">
            <Card className="overflow-hidden rounded-xl border border-border bg-card shadow-md">
              <div className="relative h-40 w-full bg-muted">
                <Image
                  src={booking.hotel.coverImageUrl ?? FALLBACK_HOTEL_IMAGE}
                  alt={booking.hotel.name}
                  fill
                  sizes="(min-width: 1024px) 380px, 100vw"
                  className="object-cover"
                />
              </div>
              <div className="space-y-3 p-5">
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="size-3.5" aria-hidden /> {t('reviewPage.aside.verified')}
                </span>
                <h2 className="text-base font-bold text-foreground">{booking.hotel.name}</h2>
                <p className="flex items-center gap-1 text-sm text-muted-foreground">
                  <MapPin className="size-4 text-primary" aria-hidden /> {booking.hotel.city}
                </p>
                <div className="space-y-1.5 border-t border-border pt-3 text-sm text-muted-foreground">
                  <p className="flex items-center gap-1.5">
                    <Calendar className="size-4 text-primary" aria-hidden /> {formatDate(booking.checkIn)} –{' '}
                    {formatDate(booking.checkOut)} · {t('reviewPage.aside.nights', { count: booking.nights })}
                  </p>
                  <p>
                    {t('reviewPage.aside.bookingCode')} <strong className="text-foreground">#{booking.code}</strong>
                  </p>
                  {eligibility.closesAt && (
                    <p className="flex items-center gap-1.5">
                      <Clock className="size-4 text-amber-700" aria-hidden /> {t('reviewPage.aside.deadline')}{' '}
                      {formatDateTime(eligibility.closesAt)}
                    </p>
                  )}
                </div>
              </div>
            </Card>
            <div className="flex items-start gap-2 rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-700" aria-hidden />
              <p>{t('reviewPage.aside.policy')}</p>
            </div>
          </aside>
        </div>
      </div>
    </>
  );
}
