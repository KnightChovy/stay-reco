'use client';

import Link from 'next/link';
import { useTranslation } from 'react-i18next';
import i18n from '@/i18n';
import { format } from 'date-fns';
import { enUS, vi } from 'date-fns/locale';
import {
  AlertTriangle,
  BedDouble,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Info,
  LogIn,
  LogOut,
  QrCode,
  Search,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import type { ActionItem, ActionItemSeverity, HotelTodayStats, TodayArrival } from '@stayreco/shared';
import { ActionBar, type ActionMenuItem } from '@/components/common/ActionBar';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/StateViews';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { useStaffHotel } from '@/features/staff/components/StaffHotelProvider';
import { useActionItems, useOccupancyForecast, useTodayStats } from '@/features/staff/api/staff-queries';
import {
  bookingStatusLabels,
  formatCalendarDate,
  formatDateTime,
  paymentStatusLabels,
  roomStatusLabels,
  toneClasses,
} from '@/features/staff/lib/labels';

const FORECAST_DAYS = 14;

const headerMenu = (): ActionMenuItem[] => [
  { label: 'Check-out', description: i18n.t('staff:dashboard.menu.checkOutDescription'), icon: LogOut, href: '/staff/check-out' },
  { label: i18n.t('staff:dashboard.menu.bookings'), description: i18n.t('staff:dashboard.menu.bookingsDescription'), icon: Search, href: '/staff/bookings' },
];

export default function StaffDashboardPage() {
  const { t } = useTranslation('staff');
  const { hotel, isLoading: hotelLoading } = useStaffHotel();
  const hotelId = hotel?.summary.id;
  const today = useTodayStats(hotelId);

  return (
    <div className="font-sans antialiased text-foreground">
      <div>
        <div className="space-y-6 pb-8">
          {/* Header & quick actions */}
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 tracking-wide">
                  <span className="size-1.5 rounded-full bg-emerald-600 animate-pulse" />
                  {today.data ? t('dashboard.todayWithDate', { date: formatCalendarDate(today.data.date) }) : t('dashboard.today')}
                </span>
                {today.data && (
                  <span className="text-muted-foreground text-xs font-mono">
                    {t('dashboard.updated', { time: formatDateTime(today.data.generatedAt) })}
                  </span>
                )}
              </div>
              <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-primary">
                {t('dashboard.title')}
              </h1>
              <p className="text-xs lg:text-sm text-muted-foreground max-w-2xl leading-relaxed">
                {hotel ? t('dashboard.subtitleAt', { hotel: hotel.summary.name }) : t('dashboard.subtitle')}
              </p>
            </div>

            <ActionBar
              primary={
                <Link href="/staff/check-in">
                  <Button className="h-11 w-full px-4 text-xs font-bold gap-2 shadow-xs">
                    <QrCode className="size-4" aria-hidden />
                    <span>{t('dashboard.checkInScan')}</span>
                  </Button>
                </Link>
              }
              menu={headerMenu()}
              menuLabel={t('dashboard.moreActions')}
            />
          </div>

          {hotelId && <ActionItemsCard hotelId={hotelId} />}

          {hotelLoading || today.isLoading ? (
            <LoadingState rows={2} label={t('dashboard.statsLoading')} />
          ) : !hotelId ? (
            <EmptyState title={t('dashboard.noHotel')} description={t('dashboard.noHotelDescription')} />
          ) : today.isError || !today.data ? (
            <ErrorState
              title={t('dashboard.statsError')}
              error={today.error}
              onRetry={() => void today.refetch()}
            />
          ) : (
            <TodayKpis stats={today.data} />
          )}

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            <div className="xl:col-span-2 space-y-6">
              {today.data && <UpcomingArrivals arrivals={today.data.upcomingArrivals} />}
              {hotelId && <OccupancyStrip hotelId={hotelId} />}
            </div>
            <div className="space-y-6">
              {today.data && <RoomStatusCard stats={today.data} />}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function percentOf(part: number, total: number) {
  return total > 0 ? Math.min(100, Math.round((part / total) * 100)) : 0;
}

function TodayKpis({ stats }: { stats: HotelTodayStats }) {
  const { t } = useTranslation('staff');
  const occupancy = stats.tonight.occupancyRate;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      <KpiCard
        title={t('dashboard.kpi.arrivals')}
        icon={LogIn}
        iconClass="bg-primary/10 text-primary"
        value={stats.arrivals.expected}
        unit={t('dashboard.kpi.expected')}
        progress={percentOf(stats.arrivals.checkedIn, stats.arrivals.expected)}
        barClass="bg-primary"
        left={[t('dashboard.kpi.checkedIn'), stats.arrivals.checkedIn]}
        right={[t('dashboard.kpi.waitingIn'), Math.max(0, stats.arrivals.expected - stats.arrivals.checkedIn)]}
      />
      <KpiCard
        title={t('dashboard.kpi.departures')}
        icon={LogOut}
        iconClass="bg-orange-100 text-amber-700"
        value={stats.departures.expected}
        unit={t('dashboard.kpi.today')}
        progress={percentOf(stats.departures.checkedOut, stats.departures.expected)}
        barClass="bg-emerald-600"
        left={[t('dashboard.kpi.checkedOut'), stats.departures.checkedOut]}
        right={[t('dashboard.kpi.waitingOut'), Math.max(0, stats.departures.expected - stats.departures.checkedOut)]}
      />
      <KpiCard
        title={t('dashboard.kpi.inHouse')}
        icon={UsersRound}
        iconClass="bg-sky-50 text-sky-700"
        value={stats.inHouse.bookings}
        unit="booking"
        left={[t('dashboard.kpi.guests'), stats.inHouse.guests]}
        right={[t('dashboard.kpi.holds'), stats.holds.active]}
      />
      <KpiCard
        title={t('dashboard.kpi.occupancy')}
        icon={BedDouble}
        iconClass="bg-emerald-50 text-emerald-700"
        value={occupancy == null ? '—' : `${occupancy}%`}
        unit=""
        progress={occupancy ?? 0}
        barClass="bg-emerald-600"
        left={[t('dashboard.kpi.sold'), stats.tonight.roomsSold]}
        right={[t('dashboard.kpi.available'), stats.tonight.roomsAvailable]}
      />
    </div>
  );
}

function KpiCard({
  title,
  icon: Icon,
  iconClass,
  value,
  unit,
  progress,
  barClass,
  left,
  right,
}: {
  title: string;
  icon: LucideIcon;
  iconClass: string;
  value: number | string;
  unit: string;
  progress?: number;
  barClass?: string;
  left: [string, number];
  right: [string, number];
}) {
  return (
    <Card className="p-5 bg-card border border-border rounded-xl shadow-2xs space-y-3">
      <div className="flex items-start justify-between">
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{title}</span>
        <div className={cn('size-8 rounded-lg flex items-center justify-center', iconClass)}>
          <Icon className="size-4" />
        </div>
      </div>
      <div className="flex items-baseline gap-2">
        <span className="text-3xl font-bold text-foreground">{value}</span>
        {unit && <span className="text-xs text-muted-foreground font-medium">{unit}</span>}
      </div>
      {progress !== undefined && (
        <div className="w-full bg-muted rounded-full h-1.5 overflow-hidden">
          <div className={cn('h-1.5 rounded-full', barClass)} style={{ width: `${progress}%` }} />
        </div>
      )}
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>
          {left[0]}: <strong className="text-foreground">{left[1]}</strong>
        </span>
        <span>
          {right[0]}: <strong className="text-amber-700">{right[1]}</strong>
        </span>
      </div>
    </Card>
  );
}

function UpcomingArrivals({ arrivals }: { arrivals: TodayArrival[] }) {
  const { t } = useTranslation('staff');
  return (
    <Card className="bg-card border border-border rounded-xl shadow-2xs overflow-hidden">
      <div className="flex items-center justify-between px-5 py-4 border-b border-border">
        <div>
          <h2 className="text-sm font-bold text-foreground">{t('dashboard.arrivals.title')}</h2>
          <p className="text-xs text-muted-foreground">{t('dashboard.arrivals.sorted')}</p>
        </div>
        <Link href="/staff/check-in" className="text-xs font-semibold text-primary hover:underline flex items-center gap-1 min-h-10 px-1">
          {t('dashboard.arrivals.open')} <ChevronRight className="size-3.5" />
        </Link>
      </div>
      {arrivals.length === 0 ? (
        <p className="px-5 py-8 text-center text-xs text-muted-foreground">{t('dashboard.arrivals.empty')}</p>
      ) : (
        <ul className="divide-y divide-border">
          {arrivals.map((arrival) => {
            const status = bookingStatusLabels[arrival.status];
            const payment = paymentStatusLabels[arrival.paymentStatus];
            return (
              <li key={arrival.bookingId}>
                <Link
                  href={`/staff/bookings/${arrival.bookingId}`}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-5 py-3.5 hover:bg-muted/60 transition-colors"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-foreground">{arrival.guestName}</span>
                      <span className="text-xs font-mono text-muted-foreground">{arrival.code}</span>
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      {arrival.roomTypeName} • {t('dashboard.arrivals.rooms', { count: arrival.rooms })} • {t('dashboard.arrivals.nights', { count: arrival.nights })}
                      {arrival.numGuests ? ` • ${t('dashboard.arrivals.guests', { count: arrival.numGuests })}` : ''}
                      {arrival.roomNumbers.length > 0 ? ` • ${t('dashboard.arrivals.roomNumbers', { rooms: arrival.roomNumbers.join(', ') })}` : ''}
                    </p>
                    {arrival.specialRequests && (
                      <p className="text-xs text-amber-700 truncate">{t('dashboard.arrivals.requests', { text: arrival.specialRequests })}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-semibold text-foreground">{arrival.arrivalTime ?? '—'}</span>
                    <Badge variant="outline" className={cn('text-xs', toneClasses[payment.tone])}>
                      {status.label} · {payment.label}
                    </Badge>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function RoomStatusCard({ stats }: { stats: HotelTodayStats }) {
  const { t } = useTranslation('staff');
  const statuses = ['AVAILABLE', 'OCCUPIED', 'CLEANING', 'MAINTENANCE'] as const;
  return (
    <Card className="p-5 bg-card border border-border rounded-xl shadow-2xs space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold text-foreground">{t('dashboard.roomStatus')}</h2>
        <span className="text-xs text-muted-foreground">{t('dashboard.arrivals.rooms', { count: stats.rooms.total })}</span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {statuses.map((status) => {
          const label = roomStatusLabels[status];
          return (
            <div key={status} className={cn('rounded-lg border px-3 py-2.5', toneClasses[label.tone])}>
              <span className="text-xs font-semibold block">{label.label}</span>
              <span className="text-xl font-bold">{stats.rooms[status]}</span>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

const severityStyles: Record<ActionItemSeverity, { icon: LucideIcon; className: string }> = {
  CRITICAL: { icon: CircleAlert, className: 'text-red-600 bg-red-50' },
  WARNING: { icon: AlertTriangle, className: 'text-amber-600 bg-amber-50' },
  INFO: { icon: Info, className: 'text-sky-600 bg-sky-50' },
};

/** Items a front-desk staff member can act on; owner-only items (setup, verification, pricing…) are skipped. */
function present(item: ActionItem): { title: string; detail?: string; href: string } | null {
  // Added by the room-shortage API; not in the shared `ActionItem` union yet.
  if ((item.type as string) === 'BOOKINGS_SHORT_OF_ROOMS') {
    const { dates = [] } = (item as { params?: { dates?: string[] } }).params ?? {};
    return {
      title: i18n.t('staff:alerts.items.shortOfRooms', { count: item.count }),
      detail: dates.length ? i18n.t('staff:alerts.items.shortOfRoomsDetail', { date: formatCalendarDate([...dates].sort()[0]) }) : undefined,
      href: '/staff/rooms',
    };
  }
  switch (item.type) {
    case 'OVERDUE_CHECKOUTS':
      return {
        title: i18n.t('staff:alerts.items.overdue', { count: item.count }),
        detail: i18n.t('staff:alerts.items.overdueDetail'),
        href: '/staff/check-out',
      };
    case 'DEPARTURES_NEEDED_FOR_ARRIVALS':
      return {
        title: i18n.t('staff:alerts.items.departuresNeeded', { count: item.count }),
        detail: i18n.t('staff:alerts.items.departuresNeededDetail'),
        href: '/staff/check-out',
      };
    case 'REFUND_REQUESTS_PENDING':
      return {
        title: i18n.t('staff:alerts.items.refunds', { count: item.count }),
        detail: i18n.t('staff:alerts.items.oldest', { time: formatDateTime(item.params.oldestAt) }),
        href: '/staff/refunds',
      };
    case 'CHANGE_REQUESTS_PENDING':
      return {
        title: i18n.t('staff:alerts.items.changes', { count: item.count }),
        detail: i18n.t('staff:alerts.items.oldest', { time: formatDateTime(item.params.oldestAt) }),
        href: '/staff/bookings',
      };
    case 'HIGH_DEMAND_DATES':
      return {
        title: i18n.t('staff:alerts.items.highDemand', { count: item.count, threshold: item.params.threshold }),
        detail: i18n.t('staff:alerts.items.highDemandDetail', { date: formatCalendarDate(item.params.firstDate) }),
        href: '/staff/availability',
      };
    default:
      return null;
  }
}

function ActionItemsCard({ hotelId }: { hotelId: string }) {
  const { t } = useTranslation('staff');
  const query = useActionItems(hotelId);
  const items = (query.data?.items ?? [])
    .map((item) => ({ item, view: present(item) }))
    .filter((entry): entry is { item: ActionItem; view: NonNullable<ReturnType<typeof present>> } => !!entry.view);

  return (
    <Card className="bg-card border border-border rounded-xl shadow-2xs overflow-hidden">
      <div className="px-5 py-4 border-b border-border">
        <h2 className="text-sm font-bold text-foreground">{t('dashboard.actions.title')}</h2>
        <p className="text-xs text-muted-foreground">{t('dashboard.actions.autoRefresh')}</p>
      </div>
      {query.isLoading ? (
        <LoadingState rows={1} className="p-4" label={t('alerts.actions.loading')} />
      ) : query.isError ? (
        <ErrorState
          className="m-4"
          title={t('alerts.actions.loadError')}
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      ) : items.length === 0 ? (
        <div className="px-5 py-6 flex items-center gap-2 text-xs text-emerald-700">
          <CircleCheck className="size-4" /> {t('dashboard.actions.empty')}
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {items.map(({ item, view }) => {
            const severity = severityStyles[item.severity];
            const Icon = severity.icon;
            return (
              <li key={item.type}>
                <Link href={view.href} className="flex min-h-14 items-center gap-3 px-5 py-3 hover:bg-muted/60 transition-colors">
                  <span className={cn('size-7 rounded-lg flex items-center justify-center shrink-0', severity.className)}>
                    <Icon className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="text-xs font-semibold text-foreground block">{view.title}</span>
                    {view.detail && <span className="text-xs text-muted-foreground block">{view.detail}</span>}
                  </span>
                  <ChevronRight className="size-4 text-muted-foreground shrink-0" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function occupancyClass(rate: number | null) {
  if (rate == null) return 'bg-muted text-muted-foreground';
  if (rate >= 90) return 'bg-red-100 text-red-800';
  if (rate >= 70) return 'bg-amber-100 text-amber-800';
  if (rate >= 40) return 'bg-emerald-100 text-emerald-800';
  return 'bg-muted/50 text-muted-foreground';
}

function OccupancyStrip({ hotelId }: { hotelId: string }) {
  const { t, i18n: i18nInstance } = useTranslation('staff');
  const query = useOccupancyForecast(hotelId, FORECAST_DAYS);
  return (
    <Card className="p-5 bg-card border border-border rounded-xl shadow-2xs space-y-4">
      <div>
        <h2 className="text-sm font-bold text-foreground">{t('dashboard.forecast.title', { count: FORECAST_DAYS })}</h2>
        <p className="text-xs text-muted-foreground">{t('dashboard.forecast.subtitle')}</p>
      </div>
      {query.isLoading ? (
        <LoadingState rows={1} label={t('dashboard.forecast.loading')} />
      ) : query.isError || !query.data ? (
        <ErrorState title={t('dashboard.forecast.error')} error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
          {query.data.days.map((day) => (
            <div
              key={day.date}
              className={cn('rounded-lg px-2 py-2 text-center', occupancyClass(day.occupancyRate))}
              title={t('dashboard.forecast.cellTitle', { date: formatCalendarDate(day.date), booked: day.booked, held: day.held, free: day.free })}
            >
              <span className="text-xs font-semibold block">{format(new Date(`${day.date}T00:00:00`), 'EEEEEE', { locale: i18nInstance.language.startsWith('en') ? enUS : vi })}</span>
              <span className="text-xs block">{formatCalendarDate(day.date).slice(0, 5)}</span>
              <span className="text-sm font-bold block">{day.occupancyRate == null ? '—' : `${day.occupancyRate}%`}</span>
              <span className="text-xs block">{t('dashboard.forecast.free', { count: day.free })}</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
