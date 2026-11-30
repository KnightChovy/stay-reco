"use client";

import { useState } from "react";
import { CircleAlert, Hand, Loader2, ShieldAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { AlertListQuery, AlertSeverity, AlertType, HotelAlert } from "@stayreco/shared";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/StateViews";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import i18n from "@/i18n";
import { cn } from "@/lib/utils";
import { getApiErrorCode, getApiErrorMessage } from "@/lib/api-error";
import { useAlertAction, useAlerts, useAlertSettings } from "@/features/staff/api/care-queries";
import { formatDateTime, formatMoney } from "@/features/staff/lib/labels";

export const ALERT_TYPE_LABELS: Record<AlertType, string> = {
  get BOOKING_BURST() {
    return i18n.t("staffOps:alerts.type.BOOKING_BURST");
  },
  get PAYMENT_FAILURES() {
    return i18n.t("staffOps:alerts.type.PAYMENT_FAILURES");
  },
  get LOW_RATING() {
    return i18n.t("staffOps:alerts.type.LOW_RATING");
  },
  get NEGATIVE_BALANCE() {
    return i18n.t("staffOps:alerts.type.NEGATIVE_BALANCE");
  },
};

const SEVERITY: Record<AlertSeverity, { className: string }> = {
  HIGH: { className: "bg-red-50 text-red-700 border-red-200" },
  MEDIUM: { className: "bg-amber-50 text-amber-800 border-amber-200" },
  LOW: { className: "bg-slate-100 text-slate-600 border-slate-200" },
};

const STATUS_TABS: { value: AlertListQuery["status"]; labelKey: string }[] = [
  { value: "ACTIVE", labelKey: "alerts.tabs.active" },
  { value: "RESOLVED", labelKey: "alerts.tabs.resolved" },
];

/** The evidence of an alert in words, by type. */
function Evidence({ alert }: { alert: HotelAlert }) {
  const { t } = useTranslation("staffOps");
  const e = alert.evidence as Record<string, unknown>;
  const codes = Array.isArray(e.bookingCodes) ? (e.bookingCodes as string[]) : [];
  switch (alert.type) {
    case "BOOKING_BURST":
    case "PAYMENT_FAILURES":
      return (
        <p className="text-sm text-muted-foreground">
          {t("alerts.evidence.guest")} <strong className="text-foreground">{String(e.customerName)}</strong>:{" "}
          {t("alerts.evidence.burst", { count: Number(e.count), hours: String(e.windowHours) })}
          {alert.type === "PAYMENT_FAILURES" &&
            typeof e.heldAmount === "number" &&
            t("alerts.evidence.held", { amount: formatMoney(e.heldAmount) })}
          {t("alerts.evidence.codes")} <span className="font-mono">{codes.join(", ")}</span>
        </p>
      );
    case "LOW_RATING":
      return (
        <div className="space-y-1 text-sm text-muted-foreground">
          <p>
            {t("alerts.evidence.rated", { name: String(e.customerName) })}{" "}
            <strong className="text-foreground">{String(e.rating)}★</strong>{" "}
            {t("alerts.evidence.threshold", { threshold: String(e.threshold) })}
            {e.bookingCode ? t("alerts.evidence.booking", { code: String(e.bookingCode) }) : ""}.
          </p>
          {typeof e.comment === "string" && <blockquote className="border-l-2 border-border pl-2 italic">{e.comment}</blockquote>}
        </div>
      );
    case "NEGATIVE_BALANCE":
      return (
        <p className="text-sm text-muted-foreground">
          {t("alerts.evidence.balance")}{" "}
          <strong className="text-red-700">{formatMoney(Number(e.availableBalance))}</strong>. {t("alerts.evidence.balanceNote")}
        </p>
      );
  }
}

function AlertCard({ alert }: { alert: HotelAlert }) {
  const { t } = useTranslation("staffOps");
  const action = useAlertAction();
  const [note, setNote] = useState("");
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const severity = SEVERITY[alert.severity];
  const run = (a: Parameters<typeof action.mutate>[0]) => {
    setError(null);
    action.mutate(a, { onError: (e) => setError(getApiErrorMessage(e, t("common.actionFailed"))) });
  };

  return (
    <li className="space-y-2 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn("rounded-full border px-2 py-0.5 text-xs font-bold", severity.className)}>{t(`alerts.severity.${alert.severity}`)}</span>
        <span className="text-xs font-semibold uppercase text-muted-foreground">{ALERT_TYPE_LABELS[alert.type]}</span>
        <span className="ml-auto text-xs text-muted-foreground">{formatDateTime(alert.createdAt)}</span>
      </div>
      <p className="font-semibold text-foreground">{alert.title}</p>
      <Evidence alert={alert} />
      {alert.status === "IN_PROGRESS" && alert.takenBy && (
        <p className="text-xs text-sky-800">
          {t("alerts.takenBy", { name: alert.takenBy.name, time: formatDateTime(alert.takenAt) })}
        </p>
      )}
      {alert.status === "RESOLVED" ? (
        <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm">
          <strong>{alert.resolvedBy?.name}</strong> {t("alerts.closedAt", { time: formatDateTime(alert.resolvedAt) })}{" "}
          {alert.resolutionNote}
        </p>
      ) : closing ? (
        <div className="space-y-2">
          <Textarea
            rows={2}
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t("alerts.notePlaceholder")}
            aria-label={t("alerts.noteLabel")}
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" className="h-10" onClick={() => setClosing(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              className="h-10 gap-1.5"
              disabled={!note.trim() || action.isPending}
              onClick={() => run({ kind: "resolve", id: alert.id, note: note.trim() })}
            >
              {action.isPending && <Loader2 className="size-4 animate-spin" />} {t("alerts.close")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex justify-end gap-2">
          {alert.status === "OPEN" && (
            <Button variant="outline" className="h-10 gap-1.5" disabled={action.isPending} onClick={() => run({ kind: "take", id: alert.id })}>
              <Hand className="size-4" /> {t("alerts.take")}
            </Button>
          )}
          <Button className="h-10" onClick={() => setClosing(true)}>
            {t("alerts.closeWithNote")}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </li>
  );
}

/**
 * Alerts List (SRS 3.8.4, UC42): what the detection job raised for the hotel, the severe first. A staff member takes
 * one, then closes it with a resolution note.
 */
export function AlertsQueue({ hotelId }: { hotelId: string }) {
  const { t } = useTranslation("staffOps");
  const [status, setStatus] = useState<AlertListQuery["status"]>("ACTIVE");
  const alerts = useAlerts(hotelId, status);
  const settings = useAlertSettings(hotelId);
  if (getApiErrorCode(alerts.error) === "FORBIDDEN") return null;

  return (
    <section aria-labelledby="alerts-queue" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="alerts-queue" className="flex items-center gap-2 text-lg font-bold">
          <ShieldAlert className="size-5 text-primary" aria-hidden /> {t("alerts.title")}
          {settings.data && settings.data.open + settings.data.inProgress > 0 && (
            <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700">
              {settings.data.open + settings.data.inProgress}
            </span>
          )}
        </h2>
        <div className="flex gap-1" role="tablist">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={status === tab.value}
              onClick={() => setStatus(tab.value)}
              className={cn(
                "min-h-9 rounded-lg px-3 text-sm font-semibold",
                status === tab.value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
              )}
            >
              {t(tab.labelKey)}
            </button>
          ))}
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        {t("alerts.description", { threshold: settings.data?.ratingThreshold ?? 3 })}
      </p>
      {alerts.isLoading ? (
        <LoadingState label={t("alerts.loading")} />
      ) : alerts.error ? (
        <ErrorState error={alerts.error} onRetry={() => void alerts.refetch()} />
      ) : !alerts.data?.items.length ? (
        <EmptyState
          icon={CircleAlert}
          title={status === "ACTIVE" ? t("alerts.emptyActive") : t("alerts.emptyResolved")}
          description={t("alerts.emptyDescription")}
        />
      ) : (
        <ul className="space-y-3">
          {alerts.data.items.map((alert) => (
            <AlertCard key={alert.id} alert={alert} />
          ))}
        </ul>
      )}
    </section>
  );
}
