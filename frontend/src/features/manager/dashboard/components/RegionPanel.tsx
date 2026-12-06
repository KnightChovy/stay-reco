import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { PlatformOverview } from "@stayreco/shared";
import { ManagerPanel } from "../../components";
import { formatMoney, regionLabels } from "../../lib/labels";
import { Change, formatCount } from "./OverviewKpis";

/**
 * GMV by region: one hue for magnitude (a bar per region against the largest), the value, its change and the bookings
 * as text beside it, so the bar is never the only carrier of the figure.
 */
export function RegionPanel({ overview }: { overview: PlatformOverview }) {
  const max = Math.max(...overview.byRegion.map((row) => row.gmv.value ?? 0), 0);

  return (
    <ManagerPanel className="flex h-full flex-col gap-4 p-5">
      <div>
        <h2 className="font-bold text-primary">Theo miền</h2>
        <p className="text-xs text-muted-foreground">Tổng tiền khách đặt trong kỳ, so với kỳ trước</p>
      </div>
      <ul className="space-y-4">
        {overview.byRegion.map((row) => {
          const gmv = row.gmv.value ?? 0;
          return (
            <li key={row.region}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm font-semibold text-foreground">{regionLabels[row.region]}</span>
                <span className="flex items-baseline gap-2">
                  <strong className="text-sm tabular-nums text-foreground">{formatMoney(gmv)}</strong>
                  <Change metric={row.gmv} />
                </span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                <div className="h-full rounded-full bg-chart-1" style={{ width: max > 0 ? `${(gmv / max) * 100}%` : "0%" }} />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {formatCount(row.bookings.value)} đơn · {formatCount(row.hotels)} khách sạn đang bán
              </p>
            </li>
          );
        })}
      </ul>
      <Link
        href="/manager/revenue"
        className="mt-auto inline-flex min-h-10 items-center justify-between border-t border-border pt-3 text-sm font-semibold text-primary hover:underline"
      >
        Doanh thu theo khách sạn
        <ArrowRight size={14} aria-hidden />
      </Link>
    </ManagerPanel>
  );
}
