'use client';

import { ChartNoAxesColumn } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import type { HotelRevenue, RevenueSeriesPoint } from '@stayreco/shared';
import {
  ChartContainer,
  ChartTooltip,
  type ChartConfig,
} from '@/components/ui/chart';
import {
  formatCompact,
  formatNumber,
  formatShortDate,
} from '../dashboard/format';
import { formatDate, formatMoney } from '../lib/labels';

export type RevenueChartMetric = 'netRevenue' | 'grossRevenue' | 'bookings';

export const revenueChartMetrics: Record<
  RevenueChartMetric,
  { label: string; format: (value: number) => string }
> = {
  netRevenue: { label: 'Thực nhận', format: formatMoney },
  grossRevenue: { label: 'Tổng doanh thu', format: formatMoney },
  bookings: { label: 'Booking ghi nhận', format: formatNumber },
};

function bucketLabel(
  point: RevenueSeriesPoint,
  granularity: HotelRevenue['granularity'],
  long = false,
) {
  if (granularity === 'month')
    return `${long ? 'Tháng ' : ''}${point.periodStart.slice(5, 7)}/${point.periodStart.slice(0, 4)}`;
  if (granularity === 'week')
    return long
      ? `Tuần từ ${formatDate(point.periodStart)} (${point.days} ngày)`
      : formatShortDate(point.periodStart);
  return long
    ? formatDate(point.periodStart)
    : formatShortDate(point.periodStart);
}

/** The bucket's money from gross to net: the bar shows one figure, the tooltip how it was reached. */
function BucketTooltip({
  point,
  granularity,
}: {
  point: RevenueSeriesPoint;
  granularity: HotelRevenue['granularity'];
}) {
  const rows: [string, string][] = [
    ['Doanh thu gộp', formatMoney(point.grossRevenue)],
    [
      'Hoàn tiền',
      point.refunded ? `−${formatMoney(point.refunded)}` : formatMoney(0),
    ],
    [
      'Hoa hồng nền tảng',
      point.commission ? `−${formatMoney(point.commission)}` : formatMoney(0),
    ],
    ...(point.adjustments
      ? ([['Điều chỉnh', formatMoney(point.adjustments)]] as [string, string][])
      : []),
  ];
  return (
    <div className="grid min-w-52 gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-lg">
      <p className="font-semibold text-foreground">
        {bucketLabel(point, granularity, true)}
      </p>
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-4">
          <span className="text-muted-foreground">{label}</span>
          <span className="tabular-nums text-foreground">{value}</span>
        </div>
      ))}
      <div className="flex justify-between gap-4 border-t border-border pt-1.5 font-semibold">
        <span className="text-foreground">Thực nhận</span>
        <span className="tabular-nums text-foreground">
          {formatMoney(point.netRevenue)}
        </span>
      </div>
      <p className="text-muted-foreground">
        {formatNumber(point.bookings)} booking ghi nhận
      </p>
    </div>
  );
}

/**
 * One measure over the continuous buckets the API sends (one y-axis; the measure is switched, never overlaid). Every
 * bar has a hover tooltip with the bucket's breakdown; the statement above is the table view of the same figures.
 */
export function RevenueChart({
  revenue,
  metric,
}: {
  revenue: HotelRevenue;
  metric: RevenueChartMetric;
}) {
  const { series, granularity } = revenue;
  const { label } = revenueChartMetrics[metric];

  if (series.every((point) => !point[metric])) {
    return (
      <div className="mt-4 flex h-40 flex-col items-center justify-center gap-2 rounded-lg bg-muted/50 text-center">
        <ChartNoAxesColumn
          size={22}
          className="text-muted-foreground"
          aria-hidden
        />
        <p className="text-sm text-muted-foreground">
          Chưa có {label.toLowerCase()} trong kỳ này.
        </p>
      </div>
    );
  }

  const config = {
    [metric]: { label, color: 'var(--chart-1)' },
  } satisfies ChartConfig;

  return (
    <ChartContainer
      config={config}
      className="mt-4 aspect-auto h-72 w-full"
      role="img"
      aria-label={`Biểu đồ cột ${label.toLowerCase()} theo ${granularity === 'day' ? 'ngày' : granularity === 'week' ? 'tuần' : 'tháng'}`}
    >
      <BarChart
        data={series}
        margin={{ top: 8, right: 4, left: 4, bottom: 0 }}
        barCategoryGap={2}
      >
        <CartesianGrid vertical={false} strokeOpacity={0.6} />
        <XAxis
          dataKey="periodStart"
          tickLine={false}
          axisLine={false}
          minTickGap={16}
          tickFormatter={(_, index) => bucketLabel(series[index], granularity)}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={52}
          allowDecimals={metric === 'bookings' ? false : undefined}
          tickFormatter={(value: number) =>
            metric === 'bookings' ? formatNumber(value) : formatCompact(value)
          }
        />
        <ChartTooltip
          cursor={{ fill: 'var(--muted)', opacity: 0.5 }}
          content={({ active, payload }) => {
            const point = payload?.[0]?.payload as
              | RevenueSeriesPoint
              | undefined;
            return active && point ? (
              <BucketTooltip point={point} granularity={granularity} />
            ) : null;
          }}
        />
        <Bar
          dataKey={metric}
          name={label}
          fill={`var(--color-${metric})`}
          radius={[4, 4, 0, 0]}
          maxBarSize={36}
        />
      </BarChart>
    </ChartContainer>
  );
}
