"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import i18n from "@/i18n";
import { BarChart3, CalendarDays, Link2, RefreshCw, XCircle } from "lucide-react";
import type { ContentSchedule, ScheduleStatus } from "@stayreco/shared";
import Pagination from "@/components/common/pagination/Pagination";
import { ActionMenu } from "@/components/common/ActionBar";
import { EmptyState } from "@/components/common/StateViews";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/features/stays/lib/format";
import { useStaffHotel } from "@/features/staff/components/StaffHotelProvider";
import { useCancelSchedule, useSchedules, useSocialAccounts } from "@/features/staff/api/marketing-queries";
import { getMarketingErrorMessage, isMissingMarketingPermission } from "@/features/staff/lib/marketing-errors";
import { platformLabels } from "@/features/staff/lib/marketing-labels";
import {
  ConfirmDialog,
  MarketingErrorPanel,
  MarketingHeader,
  PlatformPill,
  ScheduleStatusPill,
} from "@/features/staff/marketing/MarketingParts";

const PAGE_SIZE = 20;

const TABS: Array<{ id: string; label: string; status?: ScheduleStatus[]; sort?: "published-desc" }> = [
  { id: "upcoming", label: "marketingCalendar.tabs.upcoming", status: ["SCHEDULED", "PUBLISHING"] },
  { id: "published", label: "marketingCalendar.tabs.published", status: ["PUBLISHED"], sort: "published-desc" },
  { id: "failed", label: "marketingCalendar.tabs.failed", status: ["FAILED"] },
  { id: "all", label: "marketingCalendar.tabs.all" },
];

const dayFormatOptions: Intl.DateTimeFormatOptions = {
  weekday: "long",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "Asia/Ho_Chi_Minh",
};
const dayFormatVi = new Intl.DateTimeFormat("vi-VN", dayFormatOptions);
const dayFormatEn = new Intl.DateTimeFormat("en-US", dayFormatOptions);
const timeFormat = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });

/** The instant a row belongs to on the calendar: when it went out, else when it is due. */
function instantOf(schedule: ContentSchedule) {
  return schedule.publishedAt ?? schedule.scheduledAt;
}

function groupByDay(schedules: ContentSchedule[]) {
  const groups = new Map<string, ContentSchedule[]>();
  const dayFormat = i18n.language.startsWith("en") ? dayFormatEn : dayFormatVi;
  for (const schedule of schedules) {
    const at = instantOf(schedule);
    const key = at
      ? dayFormat.format(new Date(at))
      : schedule.status === "SCHEDULED" || schedule.status === "PUBLISHING"
        ? i18n.t("staff:marketingCalendar.nextRun")
        : i18n.t("staff:marketingCalendar.immediate");
    groups.set(key, [...(groups.get(key) ?? []), schedule]);
  }
  return [...groups.entries()];
}

function ScheduleItem({ schedule }: { schedule: ContentSchedule }) {
  const { t } = useTranslation("staff");
  const cancel = useCancelSchedule();
  const [confirm, setConfirm] = useState(false);
  const at = instantOf(schedule);
  const failed = schedule.status === "FAILED";
  return (
    <li
      className={cn(
        "flex items-start gap-3 rounded-xl border bg-card p-4 shadow-2xs",
        failed ? "border-destructive/40" : "border-border",
      )}
    >
      <div className="w-14 shrink-0 text-sm font-bold tabular-nums text-foreground">{at ? timeFormat.format(new Date(at)) : "—"}</div>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <PlatformPill platform={schedule.platform} />
          <ScheduleStatusPill status={schedule.status} />
          <span className="truncate font-mono text-xs text-muted-foreground">{schedule.accountName}</span>
        </div>
        <Link
          href={`/staff/marketing/content/${schedule.contentId}`}
          className="block text-sm font-semibold text-foreground hover:text-primary"
        >
          {schedule.title || t("marketingCalendar.untitled")}
        </Link>
        <p className="line-clamp-2 text-xs text-muted-foreground">{schedule.body}</p>
        {schedule.failureReason && (
          <p className="rounded bg-destructive/10 px-2 py-1.5 text-xs font-medium text-destructive" role="alert">
            {t("marketingCalendar.failureReason", { reason: schedule.failureReason })}
          </p>
        )}
        {cancel.error && <p className="text-xs text-destructive">{getMarketingErrorMessage(cancel.error)}</p>}
        {schedule.status === "PUBLISHED" && (
          <Link
            href={`/staff/marketing/analytics?schedule=${schedule.id}`}
            className={cn(buttonVariants({ variant: "outline" }), "h-10 gap-1.5 whitespace-nowrap")}
          >
            <BarChart3 className="size-4" aria-hidden /> {t("marketingCalendar.viewResults")}
          </Link>
        )}
      </div>
      {schedule.status === "SCHEDULED" && (
        <>
          <ActionMenu
            variant="icon"
            label={t("marketingCalendar.menuLabel")}
            items={[
              {
                label: t("marketingCalendar.cancel"),
                description: t("marketingCalendar.cancelDescription"),
                icon: XCircle,
                destructive: true,
                onSelect: () => setConfirm(true),
              },
            ]}
          />
          <ConfirmDialog
            open={confirm}
            onOpenChange={setConfirm}
            title={t("marketingCalendar.confirmTitle")}
            description={t("marketingCalendar.confirmDescription", {
              title: schedule.title || t("marketingCalendar.untitledLower"),
              platform: platformLabels[schedule.platform],
            })}
            confirmLabel={t("marketingCalendar.cancel")}
            pending={cancel.isPending}
            onConfirm={() => cancel.mutate(schedule.id, { onSettled: () => setConfirm(false) })}
          />
        </>
      )}
    </li>
  );
}

export default function StaffMarketingCalendarPage() {
  const { t } = useTranslation("staff");
  const { hotel, isLoading: hotelLoading } = useStaffHotel();
  const hotelId = hotel?.summary.id;
  const [tab, setTab] = useState("upcoming");
  const [page, setPage] = useState(1);
  const current = TABS.find((item) => item.id === tab);
  const schedulesQuery = useSchedules(
    hotelId,
    { page, pageSize: PAGE_SIZE, status: current?.status, sort: current?.sort },
    { poll: true },
  );
  const accountsQuery = useSocialAccounts(hotelId);
  const schedules = schedulesQuery.data?.schedules ?? [];
  const meta = schedulesQuery.data?.meta;
  const forbidden = isMissingMarketingPermission(schedulesQuery.error);

  return (
    <div className="space-y-5">
      <MarketingHeader
        title={t("marketingCalendar.title")}
        icon={<CalendarDays className="size-7 shrink-0 text-primary" aria-hidden />}
        crumbs={[{ label: t("marketingCalendar.crumb") }]}
        description={t("marketingCalendar.description")}
        actions={
          !forbidden && (
            <Button
              variant="outline"
              className="h-10 gap-1.5"
              onClick={() => {
                void schedulesQuery.refetch();
                void accountsQuery.refetch();
              }}
              disabled={schedulesQuery.isFetching}
            >
              <RefreshCw className={cn("size-3.5", schedulesQuery.isFetching && "animate-spin")} /> {t("marketingCalendar.refresh")}
            </Button>
          )
        }
      />

      {forbidden ? (
        <MarketingErrorPanel error={schedulesQuery.error} />
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-3">
          <section className="space-y-4 lg:col-span-2">
            <div className="flex items-center gap-2">
              <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label={t("marketingCalendar.filter")}>
                {TABS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={tab === item.id}
                    onClick={() => {
                      setTab(item.id);
                      setPage(1);
                    }}
                    className={cn(
                      "h-10 shrink-0 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition",
                      tab === item.id ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-muted/70",
                    )}
                  >
                    {t(item.label)}
                  </button>
                ))}
              </div>
              {meta && <span className="ml-auto shrink-0 text-xs text-muted-foreground">{t("marketingCalendar.posts", { count: meta.total })}</span>}
            </div>

            {hotelLoading || schedulesQuery.isLoading ? (
              <div className="space-y-3">
                {[0, 1, 2].map((key) => (
                  <Skeleton key={key} className="h-24 rounded-xl" />
                ))}
              </div>
            ) : schedulesQuery.error ? (
              <MarketingErrorPanel error={schedulesQuery.error} onRetry={() => void schedulesQuery.refetch()} />
            ) : schedules.length === 0 ? (
              <EmptyState
                icon={CalendarDays}
                title={t("marketingCalendar.empty")}
                description={
                  <>
                    {t("marketingCalendar.emptyBefore")}{" "}
                    <Link href="/staff/marketing/content" className="font-semibold text-primary underline">
                      {t("marketingCalendar.emptyLink")}
                    </Link>{" "}
                    {t("marketingCalendar.emptyAfter")}
                  </>
                }
              />
            ) : (
              <div className={cn("space-y-5", schedulesQuery.isPlaceholderData && "opacity-60")}>
                {groupByDay(schedules).map(([day, items]) => (
                  <div key={day} className="space-y-2">
                    <h2 className="text-xs font-bold capitalize text-muted-foreground">{day}</h2>
                    <ul className="space-y-2">
                      {items.map((schedule) => (
                        <ScheduleItem key={schedule.id} schedule={schedule} />
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}

            {meta && meta.totalPages > 1 && (
              <Pagination currentPage={meta.page} totalPages={meta.totalPages} onPageChange={setPage} />
            )}
          </section>

          <aside className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-2xs">
            <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
              <Link2 className="size-4 text-primary" aria-hidden /> {t("marketingCalendar.channels")}
            </h2>
            {accountsQuery.isLoading ? (
              <Skeleton className="h-16 rounded-lg" />
            ) : accountsQuery.error ? (
              <p className="text-xs text-destructive">{getMarketingErrorMessage(accountsQuery.error)}</p>
            ) : (accountsQuery.data ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground">{t("marketingCalendar.noChannels")}</p>
            ) : (
              <ul className="space-y-2">
                {accountsQuery.data!.map((account) => (
                  <li key={account.id} className="space-y-1 rounded-lg border border-border p-3">
                    <div className="flex items-center justify-between gap-2">
                      <PlatformPill platform={account.platform} />
                      <span
                        className={cn(
                          "text-xs font-semibold",
                          account.usable ? "text-emerald-700" : "text-destructive",
                        )}
                      >
                        {account.usable ? t("marketingCalendar.active") : t("marketingCalendar.tokenExpired")}
                      </span>
                    </div>
                    <p className="font-mono text-xs text-foreground">{account.accountName}</p>
                    <p className="text-xs text-muted-foreground">
                      {account.expiresAt ? t("marketingCalendar.expiresAt", { time: formatDateTime(account.expiresAt) }) : t("marketingCalendar.noExpiry")}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-muted-foreground">
              {t("marketingCalendar.ownerOnly")}
            </p>
          </aside>
        </div>
      )}
    </div>
  );
}
