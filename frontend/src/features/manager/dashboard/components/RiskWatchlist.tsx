import Link from 'next/link';
import {
  CalendarX2,
  MessageSquareWarning,
  Scale,
  Star,
  type LucideIcon,
} from 'lucide-react';
import type { PlatformOverview } from '@stayreco/shared';
import { cn } from '@/lib/utils';
import { ManagerPanel } from '../../components';
import { regionLabels } from '../../lib/labels';
import { formatCount, formatRate } from './OverviewKpis';

type Risks = PlatformOverview['risks'];
type HotelRef = Risks['dormant']['items'][number]['hotel'];

type Row = { hotel: HotelRef; value: string; detail: string };

type ListSpec = {
  title: string;
  rule: string;
  icon: LucideIcon;
  tone: 'danger' | 'warning';
  count: number;
  rows: Row[];
};

/** The partners list reads `?search=`: a hotel name opens its row there, with every action of the manager. */
const hotelHref = (hotel: HotelRef) =>
  `/manager/partners?search=${encodeURIComponent(hotel.name)}`;

function specs(risks: Risks): ListSpec[] {
  return [
    {
      title: 'Tỷ lệ huỷ tăng vọt',
      rule: 'Từ 20%, tăng 10 điểm so với kỳ trước, từ 5 đơn',
      icon: CalendarX2,
      tone: 'danger',
      count: risks.cancellationSpike.count,
      rows: risks.cancellationSpike.items.map((item) => ({
        hotel: item.hotel,
        value: formatRate(item.rate),
        detail: `Kỳ trước ${formatRate(item.previousRate)} · ${formatCount(item.bookings)} đơn`,
      })),
    },
    {
      title: 'Nhiều khiếu nại',
      rule: 'Từ 2 khiếu nại trong kỳ',
      icon: Scale,
      tone: 'danger',
      count: risks.disputes.count,
      rows: risks.disputes.items.map((item) => ({
        hotel: item.hotel,
        value: `${formatCount(item.disputes)} khiếu nại`,
        detail: '',
      })),
    },
    {
      title: 'Đánh giá thấp',
      rule: 'Trung bình dưới 3,5★, từ 3 đánh giá',
      icon: Star,
      tone: 'warning',
      count: risks.lowRating.count,
      rows: risks.lowRating.items.map((item) => ({
        hotel: item.hotel,
        value: `${item.average.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}★`,
        detail: `${formatCount(item.reviews)} đánh giá`,
      })),
    },
    {
      title: 'Không có đơn nào',
      rule: 'Đang bán nhưng 0 đơn trong kỳ',
      icon: MessageSquareWarning,
      tone: 'warning',
      count: risks.dormant.count,
      rows: risks.dormant.items.map((item) => ({
        hotel: item.hotel,
        value: '0 đơn',
        detail: `Kỳ trước ${formatCount(item.previousBookings)}`,
      })),
    },
  ];
}

/**
 * "Khách sạn cần chú ý": four watchlists from the overview (top 5 each, with how many match in all). Every hotel opens
 * its row in the partners list; a list with no hotel says so instead of disappearing, so the manager knows it was checked.
 */
export function RiskWatchlist({ risks }: { risks: Risks }) {
  const lists = specs(risks);
  const flagged = lists.reduce((sum, list) => sum + list.count, 0);

  return (
    <section aria-labelledby="risk-heading" className="space-y-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id="risk-heading" className="font-bold text-primary">
          Khách sạn cần chú ý
        </h2>
        <span className="text-sm text-muted-foreground">
          {flagged === 0
            ? 'Không có khách sạn nào chạm ngưỡng'
            : 'Theo dõi trước khi thành khiếu nại hoặc vi phạm'}
        </span>
      </div>
      <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-4">
        {lists.map((list) => (
          <WatchList key={list.title} list={list} />
        ))}
      </div>
    </section>
  );
}

function WatchList({ list }: { list: ListSpec }) {
  const Icon = list.icon;
  const active = list.count > 0;
  return (
    <ManagerPanel className="flex h-full flex-col gap-3 p-4">
      <div className="flex items-start gap-3">
        <span
          className={cn(
            'grid size-9 shrink-0 place-items-center rounded-lg',
            !active
              ? 'bg-muted text-muted-foreground'
              : list.tone === 'danger'
                ? 'bg-danger-soft text-danger'
                : 'bg-warning-soft text-warning',
          )}
        >
          <Icon size={18} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center justify-between gap-2 text-sm font-semibold text-foreground">
            {list.title}
            <span
              className={cn(
                'rounded-full px-2 py-0.5 text-xs font-bold tabular-nums',
                active
                  ? list.tone === 'danger'
                    ? 'bg-danger-soft text-danger'
                    : 'bg-warning-soft text-warning'
                  : 'bg-muted text-muted-foreground',
              )}
            >
              {formatCount(list.count)}
            </span>
          </p>
          <p className="text-xs text-muted-foreground">{list.rule}</p>
        </div>
      </div>
      {list.rows.length === 0 ? (
        <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
          Không có khách sạn nào.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {list.rows.map((row) => (
            <li
              key={row.hotel.id}
              className="flex items-start justify-between gap-3 py-2 first:pt-0 last:pb-0"
            >
              <span className="min-w-0">
                <Link
                  href={hotelHref(row.hotel)}
                  className="block truncate text-sm font-semibold text-primary hover:underline"
                >
                  {row.hotel.name}
                </Link>
                <span className="block truncate text-xs text-muted-foreground">
                  {row.hotel.city} · {regionLabels[row.hotel.region]}
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block text-sm font-semibold tabular-nums text-foreground">
                  {row.value}
                </span>
                {row.detail && (
                  <span className="block text-xs text-muted-foreground">
                    {row.detail}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {list.count > list.rows.length && (
        <Link
          href="/manager/partners"
          className="mt-auto text-xs font-semibold text-primary hover:underline"
        >
          Và {formatCount(list.count - list.rows.length)} khách sạn khác
        </Link>
      )}
    </ManagerPanel>
  );
}
