'use client';

import { ChartNoAxesColumn } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import type { PlatformRevenue } from '@stayreco/shared';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import { formatShortDate } from '../lib/dates';
import { formatMoney } from '../lib/labels';

export type RevenueMetric = 'gmv' | 'commission' | 'bookings';

const countFormat = new Intl.NumberFormat('vi-VN');
const axisNumber = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

/** Axis ticks in words ("36 triệu", "800 nghìn"): the compact "36 Tr" / "800 N" read as codes. */
function axisAmount(value: number) {
  const size = Math.abs(value);
  if (size >= 1e9) return `${axisNumber.format(value / 1e9)} tỷ`;
  if (size >= 1e6) return `${axisNumber.format(value / 1e6)} triệu`;
  if (size >= 1e3) return `${axisNumber.format(value / 1e3)} nghìn`;
  return axisNumber.format(value);
}

/** `basis`: the date each figure is counted on, said under the chart because the two money series use different ones. */
export const revenueMetrics: Record<
  RevenueMetric,
  { label: string; format: (value: number) => string; basis: string }
> = {
  gmv: {
    label: 'Tổng tiền khách đặt phòng',
    format: formatMoney,
    basis: 'theo ngày khách thanh toán',
  },
  commission: {
    label: 'Hoa hồng đã thu',
    format: formatMoney,
    basis: 'theo ngày thu (khách trả phòng, không đến hoặc huỷ còn giữ phí)',
  },
  bookings: {
    label: 'Đơn đặt phòng',
    format: (value) => countFormat.format(value),
    basis: 'theo ngày khách thanh toán',
  },
};

type Point = PlatformRevenue['series'][number];

function bucketLabel(
  point: Point,
  granularity: PlatformRevenue['granularity'],
  long = false,
) {
  const month = `${point.periodStart.slice(5, 7)}/${point.periodStart.slice(0, 4)}`;
  if (granularity === 'month') return long ? `Tháng ${month}` : month;
  const day = formatShortDate(point.periodStart);
  if (granularity === 'week')
    return long ? `Tuần từ ${day} (${point.days} ngày)` : day.slice(0, 5);
  return long ? day : day.slice(0, 5);
}

/** Takes the series of `PlatformRevenue` or of `PlatformOverview`: both send the same buckets. */
export function RevenueChart({
  revenue,
  metric,
}: {
  revenue: Pick<PlatformRevenue, 'series' | 'granularity'>;
  metric: RevenueMetric;
}) {
  const points = revenue.series;
  if (points.every((point) => !point[metric])) {
    return (
      <div className="mt-4 flex h-40 flex-col items-center justify-center gap-2 rounded-lg bg-muted/50 text-center">
        <ChartNoAxesColumn
          size={22}
          className="text-muted-foreground"
          aria-hidden
        />
        <p className="text-sm text-muted-foreground">
          Chưa có {revenueMetrics[metric].label.toLowerCase()} trong kỳ này.
        </p>
      </div>
    );
  }

  const config = {
    [metric]: { label: revenueMetrics[metric].label, color: 'var(--chart-1)' },
  } satisfies ChartConfig;
  const byStart = new Map(points.map((point) => [point.periodStart, point]));
  const isMoney = metric !== 'bookings';

  return (
    <>
      <ChartContainer config={config} className="mt-4 aspect-auto h-72 w-full">
        <BarChart
          data={points}
          margin={{ top: 8, right: 4, left: 4, bottom: 0 }}
        >
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="periodStart"
            tickLine={false}
            axisLine={false}
            minTickGap={16}
            // Label a tick from its own value: the index recharts passes counts the ticks it kept after `minTickGap`
            // skipped some, so reading `points[index]` labelled the bar of 01/12 as 14/11.
            tickFormatter={(value: string) => {
              const point = byStart.get(value);
              return point ? bucketLabel(point, revenue.granularity) : value;
            }}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={isMoney ? 72 : 40}
            tickFormatter={(value: number) =>
              isMoney ? axisAmount(value) : countFormat.format(value)
            }
          />
          <ChartTooltip
            content={
              <ChartTooltipContent
                labelFormatter={(_, payload) => {
                  const point = payload?.[0]?.payload as Point | undefined;
                  return point
                    ? bucketLabel(point, revenue.granularity, true)
                    : null;
                }}
                formatter={(value, _name, item) => (
                  <div className="flex w-full items-center justify-between gap-4">
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                      <span
                        className="size-2.5 rounded-xs"
                        style={{ backgroundColor: item.color }}
                      />
                      {revenueMetrics[metric].label}
                    </span>
                    <span className="font-medium tabular-nums text-foreground">
                      {revenueMetrics[metric].format(value as number)}
                    </span>
                  </div>
                )}
              />
            }
          />
          <Bar
            dataKey={metric}
            fill={`var(--color-${metric})`}
            radius={[4, 4, 0, 0]}
            maxBarSize={36}
          />
        </BarChart>
      </ChartContainer>
      <p className="mt-2 text-xs text-muted-foreground">
        {revenueMetrics[metric].label} tính {revenueMetrics[metric].basis}.
        {metric === 'commission' &&
          ' Vì vậy cột hoa hồng không thẳng hàng với cột tiền khách đặt: đơn trả tiền hôm nay, trả phòng tuần sau mới có hoa hồng.'}
      </p>
    </>
  );
}
