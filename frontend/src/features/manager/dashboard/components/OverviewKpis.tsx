import { Info } from 'lucide-react';
import type { Metric, PlatformOverview, RateMetric } from '@stayreco/shared';
import { cn } from '@/lib/utils';
import { ManagerPanel, MetricDelta } from '../../components';
import { formatMoney } from '../../lib/labels';

const countFormat = new Intl.NumberFormat('vi-VN');
const percentFormat = new Intl.NumberFormat('vi-VN', {
  maximumFractionDigits: 1,
});

export function formatCount(value: number | null) {
  return value == null ? '—' : countFormat.format(value);
}

export function formatRate(value: number | null) {
  return value == null ? '—' : `${percentFormat.format(value)}%`;
}

/** Amounts, counts and averages change in percent; rates in percentage points. */
export function Change({
  metric,
  good = 'up',
}: {
  metric: Metric | RateMetric;
  good?: 'up' | 'down';
}) {
  return 'deltaPoints' in metric ? (
    <MetricDelta value={metric.deltaPoints} good={good} unit=" điểm" />
  ) : (
    <MetricDelta value={metric.deltaPercent} good={good} />
  );
}

type Card = {
  label: string;
  metric: Metric | RateMetric;
  format: (value: number | null) => string;
  hint: string;
  good?: 'up' | 'down';
};

/**
 * "Hiệu quả kinh doanh": four headline figures of the bookings paid in the period, then the secondary ones on one strip.
 * Commission is compared through `takeRate` (expected commission of the same bookings / GMV): the charged commission
 * follows check-out dates, so set against GMV it would read as a rate change that is only timing.
 */
export function OverviewKpis({ overview }: { overview: PlatformOverview }) {
  const { revenue } = overview;
  // Platform revenue is the commission charged minus the platform wallet's debits (docs/api/manager.md): the debits
  // are not sent on their own here, so they are read back from the two figures.
  const debits =
    overview.commission.value != null && revenue.platformRevenue.value != null
      ? overview.commission.value - revenue.platformRevenue.value
      : null;
  const headline: Card[] = [
    {
      label: 'Tổng tiền khách đặt phòng',
      metric: overview.gmv,
      format: formatMoney,
      hint: 'Đơn thanh toán trong kỳ, tính theo ngày thanh toán (GMV)',
    },
    {
      label: 'Doanh thu nền tảng',
      metric: revenue.platformRevenue,
      format: formatMoney,
      hint: `= Hoa hồng đã thu ${formatMoney(overview.commission.value)} − Chi từ ví StayReco ${formatMoney(debits)}`,
    },
    {
      label: 'Đơn đã thanh toán',
      metric: overview.bookings,
      format: formatCount,
      hint: `Tỷ lệ huỷ sau đó ${formatRate(revenue.cancellationRate.value)}`,
    },
    {
      label: 'Tỷ lệ hoa hồng thực thu',
      metric: revenue.takeRate,
      format: formatRate,
      hint: `Hoa hồng dự kiến ${formatMoney(revenue.expectedCommission.value)} ÷ tổng tiền khách đặt, cùng nhóm đơn`,
    },
  ];
  const secondary: Card[] = [
    {
      label: 'Giá trị TB mỗi đơn',
      metric: revenue.avgBookingValue,
      format: formatMoney,
      hint: '',
    },
    {
      label: 'Tỷ lệ huỷ',
      metric: revenue.cancellationRate,
      format: formatRate,
      hint: 'Trong số đơn thanh toán trong kỳ',
      good: 'down',
    },
    {
      label: 'Hoàn tiền',
      metric: revenue.refunds,
      format: formatMoney,
      hint: 'Theo ngày duyệt hoàn',
      good: 'down',
    },
    {
      label: 'Hoa hồng đã thu',
      metric: overview.commission,
      format: formatMoney,
      hint: 'Theo ngày thu: trả phòng, không đến, huỷ còn giữ phí',
    },
    {
      label: 'Giảm giá StayReco tài trợ',
      metric: revenue.platformDiscounts,
      format: formatMoney,
      hint: 'StayReco trả từ hoa hồng nên đã nằm trong hoa hồng đã thu, không trừ thêm',
    },
  ];
  // GMV counts on the payment day, the commission on the check-out day: in a growing month the first climbs while
  // the second has not caught up yet, which reads as revenue falling. Say why, with the commission those bookings bring.
  const diverging =
    (overview.gmv.deltaPercent ?? 0) > 0 &&
    (revenue.platformRevenue.deltaPercent ?? 0) < 0;

  return (
    <section aria-labelledby="kpi-heading" className="space-y-3">
      <h2 id="kpi-heading" className="font-bold text-primary">
        Hiệu quả kinh doanh
      </h2>
      {/* One column on a phone: two would cut a nine-digit amount. */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {headline.map((card, index) => (
          <ManagerPanel
            key={card.label}
            className={cn('p-4', index === 0 && 'ring-1 ring-primary/25')}
          >
            <p className="text-xs font-semibold text-muted-foreground">
              {card.label}
            </p>
            <strong
              title={card.format(card.metric.value)}
              className="mt-1 block truncate text-xl font-bold tabular-nums text-primary sm:text-2xl"
            >
              {card.format(card.metric.value)}
            </strong>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
              <Change metric={card.metric} good={card.good} />
              {card.metric.previous != null && (
                <span>Kỳ trước {card.format(card.metric.previous)}</span>
              )}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{card.hint}</p>
          </ManagerPanel>
        ))}
      </div>
      {diverging && (
        <p className="flex gap-2 rounded-xl bg-info-soft px-4 py-3 text-sm text-foreground">
          <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden />
          <span>
            <strong>
              Tổng tiền khách đặt tăng nhưng doanh thu giảm không có nghĩa là
              doanh thu đang giảm thật.
            </strong>{' '}
            Tiền khách đặt tính theo ngày thanh toán, còn hoa hồng chỉ được thu
            khi khách trả phòng. Các đơn đã thanh toán trong kỳ sẽ mang về{' '}
            <strong>{formatMoney(revenue.expectedCommission.value)}</strong> hoa
            hồng dự kiến
            {revenue.expectedCommission.deltaPercent != null && (
              <>
                {' '}
                (<MetricDelta
                  value={revenue.expectedCommission.deltaPercent}
                />{' '}
                so với kỳ trước)
              </>
            )}
            .
          </span>
        </p>
      )}
      <ManagerPanel className="grid gap-x-6 gap-y-3 p-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
        {secondary.map((card) => (
          <div key={card.label} className="min-w-0">
            <p className="text-xs font-semibold text-muted-foreground">
              {card.label}
            </p>
            <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
              <strong className="text-base font-bold tabular-nums text-foreground">
                {card.format(card.metric.value)}
              </strong>
              <Change metric={card.metric} good={card.good} />
            </p>
            {card.hint && (
              <p className="text-xs text-muted-foreground">{card.hint}</p>
            )}
          </div>
        ))}
      </ManagerPanel>
    </section>
  );
}
