"use client";

import { useState } from "react";
import Link from "next/link";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, RefreshCw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { managerKeys, usePlatformOverview } from "../api/manager-queries";
import { ErrorPanel, ManagerPanel, ManagerTitle } from "../components";
import { formatShortDate, periodPresetLabels, presetRange, type PeriodPreset } from "../lib/dates";
import { formatDateTime, formatMoney } from "../lib/labels";
import { RevenueChart, revenueMetrics, type RevenueMetric } from "../revenue/RevenueChart";
import { ActionQueue } from "./components/ActionQueue";
import { OverviewKpis } from "./components/OverviewKpis";
import { MoneyOnPlatform, NetworkGrowth } from "./components/PlatformHealth";
import { RegionPanel } from "./components/RegionPanel";
import { RiskWatchlist } from "./components/RiskWatchlist";
import { SourcesPanel } from "./components/SourcesPanel";

/**
 * "Trung tâm điều hành" (`GET /platform/stats/overview`), read top to bottom in the order a manager acts: a broken
 * reconciliation first, the queues, the period's figures and trend, the hotels to look at, then StayReco's levers
 * (sources, the AI assistant), the network and the money held. Every block links to the screen that acts on it.
 */
export default function ManagerDashboard() {
  const queryClient = useQueryClient();
  const [preset, setPreset] = useState<PeriodPreset>("30d");
  const [chartMetric, setChartMetric] = useState<RevenueMetric>("gmv");
  const range = presetRange(preset);
  const overview = usePlatformOverview(range);
  const refreshing = useIsFetching({ queryKey: managerKeys.all }) > 0;
  const data = overview.data;

  return (
    <div className="space-y-6">
      <ManagerTitle
        title="Trung tâm điều hành StayReco"
        description="Việc đang chờ nền tảng, hiệu quả kinh doanh và những khách sạn cần chú ý trên toàn mạng lưới."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Chọn kỳ thống kê" className="flex flex-wrap gap-1.5">
              {(Object.keys(periodPresetLabels) as PeriodPreset[]).map((value) => (
                <Button
                  key={value}
                  size="sm"
                  variant={preset === value ? "default" : "outline"}
                  aria-pressed={preset === value}
                  onClick={() => setPreset(value)}
                >
                  {periodPresetLabels[value]}
                </Button>
              ))}
            </div>
            <Button
              size="icon-sm"
              variant="outline"
              aria-label="Làm mới dữ liệu"
              title="Làm mới dữ liệu"
              onClick={() => void queryClient.invalidateQueries({ queryKey: managerKeys.all })}
              disabled={refreshing}
            >
              <RefreshCw className={refreshing ? "animate-spin" : ""} />
            </Button>
          </div>
        }
      />

      {overview.error ? (
        <ErrorPanel error={overview.error} onRetry={() => void overview.refetch()} />
      ) : !data ? (
        <DashboardSkeleton />
      ) : (
        <div className={cn("space-y-8", overview.isPlaceholderData && "opacity-60 transition-opacity")}>
          <p className="-mt-2 text-xs text-muted-foreground">
            Kỳ {formatShortDate(data.period.from)} – {formatShortDate(data.period.to)}, so với{" "}
            {formatShortDate(data.previous.from)} – {formatShortDate(data.previous.to)} · Cập nhật lúc{" "}
            {formatDateTime(data.generatedAt)}
          </p>

          {data.queue.reconciliation.difference !== 0 && (
            <div role="alert" className="flex flex-col gap-3 rounded-xl bg-danger-soft p-4 text-danger sm:flex-row sm:items-center">
              <TriangleAlert className="size-5 shrink-0" aria-hidden />
              <p className="flex-1 text-sm">
                <strong>Sổ ví lệch {formatMoney(data.queue.reconciliation.difference)} so với tiền trong ngân hàng.</strong>{" "}
                Kiểm tra đối soát trước khi duyệt rút tiền cho đối tác.
              </p>
              <Link
                href="/manager/transactions"
                className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold underline underline-offset-2"
              >
                Mở dòng tiền & đối soát
                <ArrowRight size={14} aria-hidden />
              </Link>
            </div>
          )}

          <ActionQueue queue={data.queue} />

          <OverviewKpis overview={data} />

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
            <ManagerPanel className="p-5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <h2 className="mr-auto font-bold text-primary">Diễn biến theo thời gian</h2>
                <div role="group" aria-label="Chỉ số hiển thị" className="flex flex-wrap gap-1.5">
                  {(Object.keys(revenueMetrics) as RevenueMetric[]).map((value) => (
                    <Button
                      key={value}
                      size="sm"
                      variant={chartMetric === value ? "outline" : "ghost"}
                      aria-pressed={chartMetric === value}
                      onClick={() => setChartMetric(value)}
                    >
                      {revenueMetrics[value].label}
                    </Button>
                  ))}
                </div>
              </div>
              <RevenueChart revenue={data} metric={chartMetric} />
              <p className="mt-2 text-xs text-muted-foreground">
                GMV và booking theo ngày thanh toán; hoa hồng nền tảng theo ngày thu (khách trả phòng, không đến hoặc huỷ còn giữ phí).
              </p>
            </ManagerPanel>
            <RegionPanel overview={data} />
          </div>

          <RiskWatchlist risks={data.risks} />

          {/* Three across from xl; on two columns the money block takes the whole second row instead of half of it. */}
          <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
            <SourcesPanel overview={data} />
            <NetworkGrowth overview={data} />
            <div className="lg:col-span-2 xl:col-span-1">
              <MoneyOnPlatform overview={data} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-36 w-full rounded-xl" />
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-32 w-full rounded-xl" />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Skeleton className="h-80 w-full rounded-xl" />
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    </div>
  );
}
