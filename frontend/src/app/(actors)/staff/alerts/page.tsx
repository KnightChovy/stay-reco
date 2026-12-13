'use client';

import Link from 'next/link';
import { useTranslation } from 'react-i18next';
import i18n from '@/i18n';
import { AlertTriangle, Bell, Check, CheckCheck, ChevronRight, CircleAlert, CircleCheck, Clock, Info, type LucideIcon } from 'lucide-react';
import type { ActionItem, ActionItemSeverity } from '@stayreco/shared';
import { ActionBar, ActionMenu } from '@/components/common/ActionBar';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/StateViews';
import { useNotice } from '@/components/common/NoticeProvider';
import { getApiErrorMessage } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useStaffHotel } from '@/features/staff/components/StaffHotelProvider';
import { useActionItems } from '@/features/staff/api/staff-queries';
import { AlertsQueue } from '@/features/staff/alerts/AlertsQueue';
import { formatCalendarDate, formatDateTime } from '@/features/staff/lib/labels';
import {
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotifications,
  useUnreadNotificationCount,
} from '@/features/notifications/api/notification-queries';
import {
  NOTIFICATION_TYPE_ICON,
  NOTIFICATION_TYPE_LABEL,
  NOTIFICATION_TYPE_TONE,
  notificationTimeAgo,
} from '@/features/notifications/lib/presentation';

const severityStyles: Record<ActionItemSeverity, { icon: LucideIcon; className: string; label: string }> = {
  CRITICAL: { icon: CircleAlert, className: 'text-red-600 bg-red-50', label: 'alerts.severity.critical' },
  WARNING: { icon: AlertTriangle, className: 'text-amber-600 bg-amber-50', label: 'alerts.severity.warning' },
  INFO: { icon: Info, className: 'text-sky-600 bg-sky-50', label: 'alerts.severity.info' },
};

/** Staff-facing action items only; owner-only types are skipped. */
function present(item: ActionItem): { title: string; detail?: string; href: string } | null {
  switch (item.type) {
    case 'OVERDUE_CHECKOUTS':
      return { title: i18n.t('staff:alerts.items.overdue', { count: item.count }), detail: i18n.t('staff:alerts.items.overdueDetail'), href: '/staff/check-out' };
    case 'DEPARTURES_NEEDED_FOR_ARRIVALS':
      return {
        title: i18n.t('staff:alerts.items.departuresNeeded', { count: item.count }),
        detail: i18n.t('staff:alerts.items.departuresNeededDetail'),
        href: '/staff/check-out',
      };
    case 'BOOKINGS_SHORT_OF_ROOMS':
      return {
        title: i18n.t('staff:alerts.items.shortOfRooms', { count: item.count }),
        detail: item.params.dates.length
          ? i18n.t('staff:alerts.items.shortOfRoomsDetail', { date: formatCalendarDate([...item.params.dates].sort()[0]) })
          : undefined,
        href: '/staff/rooms',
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

function ActionItemsSection({ hotelId }: { hotelId: string }) {
  const { t } = useTranslation('staff');
  const query = useActionItems(hotelId);
  const entries = (query.data?.items ?? [])
    .map((item) => ({ item, view: present(item) }))
    .filter((entry): entry is { item: ActionItem; view: NonNullable<ReturnType<typeof present>> } => !!entry.view);

  return (
    <section aria-labelledby="alerts-actions" className="space-y-3">
      <h2 id="alerts-actions" className="text-base font-bold text-foreground">{t('alerts.actions.title')}</h2>
      {query.isLoading ? (
        <LoadingState rows={2} label={t('alerts.actions.loading')} />
      ) : query.isError ? (
        <ErrorState title={t('alerts.actions.loadError')} error={query.error} onRetry={() => void query.refetch()} />
      ) : entries.length === 0 ? (
        <EmptyState icon={CircleCheck} title={t('alerts.actions.empty')} description={t('alerts.actions.emptyDescription')} />
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {entries.map(({ item, view }) => {
            const severity = severityStyles[item.severity];
            const Icon = severity.icon;
            return (
              <li key={item.type}>
                <Link href={view.href} className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/60">
                  <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', severity.className)}>
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-foreground">{view.title}</span>
                    {view.detail && <span className="block text-xs text-muted-foreground">{view.detail}</span>}
                  </span>
                  <span className="shrink-0 text-xs font-semibold text-muted-foreground">{t(severity.label)}</span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function NotificationsSection() {
  const { t } = useTranslation('staff');
  const query = useNotifications({ page: 1, pageSize: 20 });
  const unread = useUnreadNotificationCount();
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead();
  const { showNotice } = useNotice();
  const readAll = () =>
    markAll.mutate(undefined, {
      onSuccess: () => showNotice(t('staffOps:toast.allRead')),
      onError: (error) => showNotice(getApiErrorMessage(error), 'error'),
    });
  const notifications = query.data?.notifications ?? [];

  return (
    <section aria-labelledby="alerts-notifications" className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 id="alerts-notifications" className="text-base font-bold text-foreground">{t('alerts.notifications.title')}</h2>
        {(unread.data ?? 0) > 0 && (
          <ActionBar
            primary={
              <Button variant="outline" className="h-10 gap-1.5 text-xs" disabled={markAll.isPending} onClick={readAll}>
                <CheckCheck className="size-4" aria-hidden /> {t('alerts.notifications.readAll')}
              </Button>
            }
          />
        )}
      </div>
      {query.isLoading ? (
        <LoadingState rows={3} label={t('alerts.notifications.loading')} />
      ) : query.isError ? (
        <ErrorState title={t('alerts.notifications.loadError')} error={query.error} onRetry={() => void query.refetch()} />
      ) : notifications.length === 0 ? (
        <EmptyState icon={Bell} title={t('alerts.notifications.empty')} description={t('alerts.notifications.emptyDescription')} />
      ) : (
        <ul className="space-y-2">
          {notifications.map((notification) => {
            const Icon = NOTIFICATION_TYPE_ICON[notification.type];
            const title = notification.title ?? NOTIFICATION_TYPE_LABEL[notification.type];
            const body = (
              <>
                <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', NOTIFICATION_TYPE_TONE[notification.type])}>
                  <Icon className="size-4" aria-hidden />
                </span>
                <span className="min-w-0 flex-1 space-y-0.5">
                  <span className="flex items-start justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      {!notification.isRead && (
                        <>
                          <span className="size-2 shrink-0 rounded-full bg-primary" aria-hidden />
                          <span className="sr-only">{t('alerts.notifications.unread')} </span>
                        </>
                      )}
                      {title}
                    </span>
                    <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                      <Clock className="size-3" aria-hidden /> {notificationTimeAgo(notification.createdAt)}
                    </span>
                  </span>
                  <span className="block text-sm text-muted-foreground">{notification.message}</span>
                </span>
              </>
            );
            const rowClass = 'flex min-w-0 flex-1 items-start gap-3 rounded-xl p-3 text-left';
            return (
              <li
                key={notification.id}
                className={cn(
                  'flex items-start gap-1 rounded-xl border',
                  notification.isRead ? 'border-border bg-card' : 'border-primary/20 bg-primary/5',
                )}
              >
                {notification.link ? (
                  <Link
                    href={notification.link}
                    onClick={() => {
                      if (!notification.isRead) markRead.mutate(notification.id);
                    }}
                    className={cn(rowClass, 'transition-colors hover:bg-muted/60')}
                  >
                    {body}
                  </Link>
                ) : (
                  <div className={rowClass}>{body}</div>
                )}
                {!notification.isRead && (
                  <div className="p-1.5">
                    <ActionMenu
                      variant="icon"
                      label={t('alerts.notifications.menu', { title })}
                      items={[
                        { label: t('alerts.notifications.markRead'), description: t('alerts.notifications.markReadDescription'), icon: Check, disabled: markRead.isPending, onSelect: () => markRead.mutate(notification.id) },
                      ]}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default function StaffAlertsPage() {
  const { t } = useTranslation('staff');
  const { hotel } = useStaffHotel();
  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 font-sans antialiased text-foreground">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-primary">{t('alerts.title')}</h1>
        <p className="text-sm text-muted-foreground">
          {t('alerts.subtitle')}
        </p>
      </header>
      {hotel && <AlertsQueue hotelId={hotel.summary.id} />}
      {hotel && <ActionItemsSection hotelId={hotel.summary.id} />}
      <NotificationsSection />
    </div>
  );
}
