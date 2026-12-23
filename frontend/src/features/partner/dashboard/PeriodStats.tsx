"use client";

import { useState } from "react";
import Link from "next/link";
import {
  defaultGranularity,
  STATS_GRANULARITIES,
  type HotelStatsOverview,
  type Metric,
  type RateMetric,
  type StatsGranularity,
} from "@stayreco/shared";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useStatsOverview, useStatsSeries } from "../api/partner-queries";
import {
  CustomRangeFields,
  ErrorPanel,
  fitsSeries,
  PartnerPanel,
  PeriodPresetButtons,
  usePeriod,
  type PeriodPreset,
} from "../components";
import { formatDate, formatMoney } from "../lib/labels";
import { ExportExcelButton } from "./ExportExcelButton";
import { Delta, formatNumber, formatPercent } from "./format";
import { PortfolioStats } from "./PortfolioStats";
import { barMetrics, StatsChart, type BarMetric } from "./StatsChart";
import { StatsBreakdown } from "./StatsBreakdown";

const presets: PeriodPreset[] = ["today", "7d", "30d", "month", "custom"];

const granularityLabels: Record<StatsGranularity, string> = {
  day: "Ngày",
  week: "Tuần",
  month: "Tháng",
};

/** ③ KPIs of the period against the previous one, ④ the chart, the wallet, and the Excel export of the period. Owner only. */
export function PeriodStats({
  hotelId,
  hotelName,
}: {
  hotelId: string;
  hotelName: string;
}) {
  const { today, preset, setPreset, custom, setCustom, range, rangeError } = usePeriod("month");
  const [granularity, setGranularity] = useState<StatsGranularity>();
  const [chartMetric, setChartMetric] = useState<BarMetric>("roomRevenue");

  // A granularity picked for a shorter period falls back to the default when it no longer fits.
  const effectiveGranularity = range
    ? granularity && fitsSeries(range, granularity)
      ? granularity
      : defaultGranularity(range.from, range.to)
    : undefined;

  const overview = useStatsOverview(hotelId, range);
  const series = useStatsSeries(
    hotelId,
    range && { ...range, granularity: effectiveGranularity },
  );

  return (
    <section aria-labelledby="period-heading" className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 id="period-heading" className="font-bold text-primary">
            Hiệu quả kinh doanh
          </h2>
          {overview.data && (
            <p className="text-xs text-muted-foreground">
              Từ {formatDate(overview.data.period.from)} đến{" "}
              {formatDate(overview.data.period.to)}, so với từ{" "}
              {formatDate(overview.data.previous.from)} đến{" "}
              {formatDate(overview.data.previous.to)}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <PeriodPresetButtons presets={presets} value={preset} onChange={setPreset} />
          <span aria-hidden className="hidden h-5 w-px bg-border sm:block" />
          {/* Exports the period picked here, so the file has the same figures as the screen. */}
          <ExportExcelButton
            hotelId={hotelId}
            hotelName={hotelName}
            range={range}
          />
        </div>
      </div>

      {preset === "custom" && (
        <CustomRangeFields value={custom} onChange={setCustom} today={today} error={rangeError} />
      )}

      {overview.error ? (
        <ErrorPanel
          error={overview.error}
          onRetry={() => void overview.refetch()}
        />
      ) : !overview.data ? (
        rangeError ? null : (
          <KpiSkeleton />
        )
      ) : (
        <Kpis overview={overview.data} />
      )}

      {range && (
        <PartnerPanel className="p-5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h3 className="mr-auto font-bold text-primary">
              Doanh thu & tỉ lệ lấp đầy
            </h3>
            <div
              role="group"
              aria-label="Chỉ số dạng cột"
              className="flex flex-wrap gap-1.5"
            >
              {(Object.keys(barMetrics) as BarMetric[]).map((value) => (
                <Button
                  key={value}
                  size="sm"
                  variant={chartMetric === value ? "outline" : "ghost"}
                  aria-pressed={chartMetric === value}
                  onClick={() => setChartMetric(value)}
                >
                  {barMetrics[value].label}
                </Button>
              ))}
            </div>
            <span aria-hidden className="hidden h-5 w-px bg-border sm:block" />
            <div role="group" aria-label="Gộp theo" className="flex gap-1.5">
              {STATS_GRANULARITIES.map((value) => (
                <Button
                  key={value}
                  size="sm"
                  variant={
                    effectiveGranularity === value ? "secondary" : "ghost"
                  }
                  aria-pressed={effectiveGranularity === value}
                  disabled={!fitsSeries(range, value)}
                  onClick={() => setGranularity(value)}
                >
                  {granularityLabels[value]}
                </Button>
              ))}
            </div>
          </div>
          {series.error ? (
            <div className="mt-4">
              <ErrorPanel
                error={series.error}
                onRetry={() => void series.refetch()}
              />
            </div>
          ) : !series.data ? (
            <Skeleton className="mt-4 h-72 w-full" />
          ) : (
            <StatsChart series={series.data} metric={chartMetric} />
          )}
        </PartnerPanel>
      )}

      {range && <StatsBreakdown hotelId={hotelId} range={range} />}
      {range && <PortfolioStats range={range} />}
    </section>
  );
}

function KpiSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
      {Array.from({ length: 8 }, (_, index) => (
        <Skeleton key={index} className="h-28 w-full rounded-xl" />
      ))}
    </div>
  );
}

function KpiCard({
  label,
  metric,
  format,
  good,
  hint,
}: {
  label: string;
  metric: Metric | RateMetric;
  format: (value: number | null) => string;
  good?: "up" | "down";
  hint?: string;
}) {
  return (
    <PartnerPanel className="p-4 transition duration-200 hover:z-10 hover:scale-[1.03] hover:shadow-md motion-reduce:transition-none motion-reduce:hover:scale-100">
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <strong
        title={format(metric.value)}
        className="mt-1 block truncate text-lg tabular-nums text-primary sm:text-xl"
      >
        {format(metric.value)}
      </strong>
      {metric.previous != null && (
        <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <Delta metric={metric} good={good} />
          <span>Kỳ trước {format(metric.previous)}</span>
        </p>
      )}
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </PartnerPanel>
  );
}

function Kpis({ overview }: { overview: HotelStatsOverview }) {
  const { performance, cash, reviews, wallet } = overview;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <KpiCard
          label="Doanh thu phòng"
          metric={performance.roomRevenue}
          format={formatMoney}
          hint="Theo ngày lưu trú"
        />
        <KpiCard
          label="Thực nhận"
          metric={cash.netEarnings}
          format={formatMoney}
          hint={
            (cash.netEarnings.value ?? 0) < 0
              ? "Kỳ này tiền bị trừ (hoa hồng, hoàn tiền) nhiều hơn tiền vào"
              : "Tiền vào ví, sau hoa hồng nền tảng và hoàn tiền"
          }
        />
        <KpiCard
          label="Tỉ lệ lấp đầy"
          metric={performance.occupancyRate}
          format={formatPercent}
          hint={`${formatNumber(performance.roomNightsSold.value)}/${formatNumber(performance.roomNightsAvailable.value)} phòng có khách (tính theo đêm)`}
        />
        {/* ADR and RevPAR side by side: the hint says what sets them apart (empty rooms counted or not). */}
        <KpiCard
          label="Giá bán TB/đêm"
          metric={performance.adr}
          format={formatMoney}
          hint="Chỉ tính phòng có khách"
        />
        <KpiCard
          label="Doanh thu TB mỗi phòng"
          metric={performance.revpar}
          format={formatMoney}
          hint="Mỗi phòng mỗi đêm, tính cả phòng trống"
        />
        <KpiCard
          label="Booking mới"
          metric={performance.bookingsCreated}
          format={formatNumber}
        />
        <KpiCard
          label="Huỷ phòng"
          metric={performance.cancellations}
          format={formatNumber}
          good="down"
          hint={`Tỉ lệ huỷ ${formatPercent(performance.cancellationRate.value)}`}
        />
        <KpiCard
          label="Đánh giá"
          metric={reviews.avgRating}
          format={(value) => (value == null ? "—" : `${formatNumber(value)} ★`)}
          hint={`${formatNumber(reviews.reviewCount.value)} đánh giá`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <PartnerPanel className="grid gap-x-6 gap-y-3 p-5 sm:grid-cols-2">
          <SmallMetric
            label="Thời gian lưu trú TB"
            metric={performance.avgLengthOfStay}
            format={(v) => (v == null ? "—" : `${formatNumber(v)} đêm`)}
          />
          <SmallMetric
            label="Đặt trước TB"
            metric={performance.avgLeadTimeDays}
            format={(v) => (v == null ? "—" : `${formatNumber(v)} ngày`)}
          />
          <SmallMetric
            label="Hoàn tiền"
            metric={cash.refunds}
            format={formatMoney}
            good="down"
          />
          <SmallMetric
            label="Hoa hồng nền tảng"
            metric={cash.commission}
            format={formatMoney}
            good="down"
          />
        </PartnerPanel>
        <PartnerPanel className="p-5">
          <h3 className="text-sm font-bold text-primary">Ví khách sạn</h3>
          {wallet ? (
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Khả dụng</dt>
                <dd className="font-bold tabular-nums text-primary">
                  {formatMoney(wallet.available)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Chờ quyết toán</dt>
                <dd className="tabular-nums">{formatMoney(wallet.pending)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Đang rút</dt>
                <dd className="tabular-nums">{formatMoney(wallet.reserved)}</dd>
              </div>
            </dl>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">
              Khách sạn chưa có ví.
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-border pt-3 text-sm">
            <Link href="/partner/revenue" className="font-semibold text-primary hover:underline">
              Sao kê doanh thu
            </Link>
            <Link href="/partner/wallet" className="font-semibold text-primary hover:underline">
              Ví & rút tiền
            </Link>
          </div>
        </PartnerPanel>
      </div>
    </div>
  );
}

function SmallMetric({
  label,
  metric,
  format,
  good,
}: {
  label: string;
  metric: Metric;
  format: (value: number | null) => string;
  good?: "up" | "down";
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="flex items-baseline gap-2">
        <strong className="text-sm tabular-nums text-primary">
          {format(metric.value)}
        </strong>
        <Delta metric={metric} good={good} />
      </span>
    </div>
  );
}
