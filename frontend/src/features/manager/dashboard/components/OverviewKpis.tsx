import type { Metric, PlatformOverview, RateMetric } from "@stayreco/shared";
import { cn } from "@/lib/utils";
import { ManagerPanel, MetricDelta } from "../../components";
import { formatMoney } from "../../lib/labels";

const countFormat = new Intl.NumberFormat("vi-VN");
const percentFormat = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });

export function formatCount(value: number | null) {
  return value == null ? "—" : countFormat.format(value);
}

export function formatRate(value: number | null) {
  return value == null ? "—" : `${percentFormat.format(value)}%`;
}

/** Amounts, counts and averages change in percent; rates in percentage points. */
export function Change({ metric, good = "up" }: { metric: Metric | RateMetric; good?: "up" | "down" }) {
  return "deltaPoints" in metric ? (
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
  good?: "up" | "down";
};

/**
 * "Hiệu quả kinh doanh": four headline figures of the bookings paid in the period, then the secondary ones on one strip.
 * Commission is compared through `takeRate` (expected commission of the same bookings / GMV): the charged commission
 * follows check-out dates, so set against GMV it would read as a rate change that is only timing.
 */
export function OverviewKpis({ overview }: { overview: PlatformOverview }) {
  const { revenue } = overview;
  const headline: Card[] = [
    { label: "GMV", metric: overview.gmv, format: formatMoney, hint: "Tiền khách trả cho booking thanh toán trong kỳ" },
    {
      label: "Doanh thu nền tảng",
      metric: revenue.platformRevenue,
      format: formatMoney,
      hint: "Hoa hồng nền tảng đã thu trừ các khoản StayReco chi",
    },
    {
      label: "Booking đã thanh toán",
      metric: overview.bookings,
      format: formatCount,
      hint: `Tỷ lệ huỷ sau đó ${formatRate(revenue.cancellationRate.value)}`,
    },
    {
      label: "Take rate",
      metric: revenue.takeRate,
      format: formatRate,
      hint: `Hoa hồng nền tảng dự kiến ${formatMoney(revenue.expectedCommission.value)} trên GMV`,
    },
  ];
  const secondary: Card[] = [
    { label: "Giá trị booking TB", metric: revenue.avgBookingValue, format: formatMoney, hint: "" },
    { label: "Tỷ lệ huỷ", metric: revenue.cancellationRate, format: formatRate, hint: "", good: "down" },
    { label: "Hoàn tiền", metric: revenue.refunds, format: formatMoney, hint: "", good: "down" },
    {
      label: "Hoa hồng nền tảng đã thu",
      metric: overview.commission,
      format: formatMoney,
      hint: "Gồm trả phòng, không đến và huỷ còn giữ phí",
    },
    {
      label: "Giảm giá StayReco tài trợ",
      metric: revenue.platformDiscounts,
      format: formatMoney,
      hint: "Đã trừ trong hoa hồng nền tảng",
    },
  ];

  return (
    <section aria-labelledby="kpi-heading" className="space-y-3">
      <h2 id="kpi-heading" className="font-bold text-primary">
        Hiệu quả kinh doanh
      </h2>
      {/* One column on a phone: two would cut a nine-digit amount. */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {headline.map((card, index) => (
          <ManagerPanel key={card.label} className={cn("p-4", index === 0 && "ring-1 ring-primary/25")}>
            <p className="text-xs font-semibold text-muted-foreground">{card.label}</p>
            <strong
              title={card.format(card.metric.value)}
              className="mt-1 block truncate text-xl font-bold tabular-nums text-primary sm:text-2xl"
            >
              {card.format(card.metric.value)}
            </strong>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
              <Change metric={card.metric} good={card.good} />
              {card.metric.previous != null && <span>Kỳ trước {card.format(card.metric.previous)}</span>}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{card.hint}</p>
          </ManagerPanel>
        ))}
      </div>
      <ManagerPanel className="grid gap-x-6 gap-y-3 p-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
        {secondary.map((card) => (
          <div key={card.label} className="min-w-0">
            <p className="text-xs font-semibold text-muted-foreground">{card.label}</p>
            <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
              <strong className="text-base font-bold tabular-nums text-foreground">{card.format(card.metric.value)}</strong>
              <Change metric={card.metric} good={card.good} />
            </p>
            {card.hint && <p className="text-xs text-muted-foreground">{card.hint}</p>}
          </div>
        ))}
      </ManagerPanel>
    </section>
  );
}
