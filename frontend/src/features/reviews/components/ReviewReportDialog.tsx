"use client";

import { useState } from "react";
import { Flag, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ReportReason, reportReviewSchema } from "@stayreco/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { getApiErrorCode, getApiErrorMessage, validateWith } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import { useReportReview } from "@/features/account/api/rewards-queries";

const REASONS: Array<{ value: ReportReason; key: string }> = [
  { value: ReportReason.OFFENSIVE, key: "offensive" },
  { value: ReportReason.NOT_A_STAY, key: "notAStay" },
  { value: ReportReason.PERSONAL_DATA, key: "personalData" },
  { value: ReportReason.SPAM_OR_ADVERT, key: "spamOrAdvert" },
  { value: ReportReason.WRONG_HOTEL, key: "wrongHotel" },
  { value: ReportReason.AI_GENERATED, key: "aiGenerated" },
  { value: ReportReason.OTHER, key: "other" },
];

export type ReportTarget = { reviewId: string; reviewImageId?: string; authorName: string };

/**
 * The flag under a review (R11): any signed-in account may ask a StayReco manager to look at a review or one photo.
 * Reporting changes nothing by itself, and the dialog says so.
 */
export function ReviewReportDialog({ target, onClose }: { target: ReportTarget | null; onClose: () => void }) {
  return (
    <Dialog open={!!target} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        {target && <ReportForm key={`${target.reviewId}-${target.reviewImageId ?? ""}`} target={target} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function ReportForm({ target, onClose }: { target: ReportTarget; onClose: () => void }) {
  const { t } = useTranslation("reviews");
  const report = useReportReview();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const isPhoto = !!target.reviewImageId;

  const submit = () => {
    setError(null);
    if (!reason) {
      setError(t("reportDialog.errors.chooseReason"));
      return;
    }
    if (reason === ReportReason.OTHER && !note.trim()) {
      setError(t("reportDialog.errors.describeOther"));
      return;
    }
    const result = validateWith(reportReviewSchema, {
      reason,
      note: note.trim() || undefined,
      reviewImageId: target.reviewImageId,
    });
    if (result.errors) {
      setError(Object.values(result.errors)[0] ?? t("reportDialog.errors.invalid"));
      return;
    }
    report.mutate(
      { reviewId: target.reviewId, input: result.data },
      {
        onSuccess: () => setDone(true),
        onError: (err) => {
          if (getApiErrorCode(err) === "REPORT_ALREADY_RAISED") {
            setDone(true);
            return;
          }
          setError(getApiErrorMessage(err, t("reportDialog.errors.sendFailed")));
        },
      },
    );
  };

  if (done) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>{t("reportDialog.doneTitle")}</DialogTitle>
          <DialogDescription>
            {t(isPhoto ? "reportDialog.doneBodyPhoto" : "reportDialog.doneBodyReview")}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button onClick={onClose} className="h-10">
            {t("reportDialog.close")}
          </Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Flag className="size-4 text-red-600" aria-hidden /> {t(isPhoto ? "reportDialog.titlePhoto" : "reportDialog.titleReview")}
        </DialogTitle>
        <DialogDescription>
          {t(isPhoto ? "reportDialog.descriptionPhoto" : "reportDialog.descriptionReview", { name: target.authorName })}
        </DialogDescription>
      </DialogHeader>

      <fieldset className="space-y-1.5">
        <legend className="mb-1 text-sm font-semibold text-foreground">{t("reportDialog.reason")}</legend>
        {REASONS.map((item) => (
          <label
            key={item.value}
            className={cn(
              "flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 text-sm transition-colors",
              reason === item.value ? "border-primary bg-primary/5" : "border-border hover:bg-muted",
            )}
          >
            <input
              type="radio"
              name="report-reason"
              value={item.value}
              checked={reason === item.value}
              onChange={() => setReason(item.value)}
              aria-label={t(`reportDialog.reasons.${item.key}.label`)}
              aria-describedby={`report-hint-${item.value}`}
              className="mt-1 size-4 accent-[var(--primary)]"
            />
            <span>
              <span className="block font-semibold text-foreground">{t(`reportDialog.reasons.${item.key}.label`)}</span>
              <span id={`report-hint-${item.value}`} className="block text-xs text-muted-foreground">
                {t(`reportDialog.reasons.${item.key}.hint`)}
              </span>
            </span>
          </label>
        ))}
      </fieldset>

      <div className="space-y-1">
        <label htmlFor="report-note" className="text-sm font-semibold text-foreground">
          {t("reportDialog.note")} <span className="font-normal text-muted-foreground">{reason === ReportReason.OTHER ? t("reportDialog.required") : t("reportDialog.optional")}</span>
        </label>
        <Textarea
          id="report-note"
          value={note}
          maxLength={1000}
          rows={3}
          onChange={(event) => setNote(event.target.value)}
          placeholder={t("reportDialog.notePlaceholder")}
          className="text-base sm:text-sm"
        />
        <p className="text-right text-xs text-muted-foreground">{note.length}/1000</p>
      </div>

      {error && (
        <p role="alert" className="text-sm font-medium text-red-600">
          {error}
        </p>
      )}

      <DialogFooter className="gap-2">
        <Button variant="ghost" onClick={onClose} disabled={report.isPending} className="h-10">
          {t("reportDialog.cancel")}
        </Button>
        <Button variant="destructive" onClick={submit} disabled={report.isPending} className="h-10 gap-1.5">
          {report.isPending && <Loader2 className="size-4 animate-spin" />}
          {t("reportDialog.submit")}
        </Button>
      </DialogFooter>
    </>
  );
}
