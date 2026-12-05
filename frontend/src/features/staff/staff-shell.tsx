'use client';

import type { ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  BadgePercent,
  BedDouble,
  CalendarDays,
  CalendarRange,
  ConciergeBell,
  Headset,
  Inbox,
  KeyRound,
  LayoutDashboard,
  LineChart,
  LogOut,
  Megaphone,
  ReceiptText,
  Sparkles,
  Tag,
} from 'lucide-react';
import Navbar from '@/components/common/navbar/Navbar';
import Sidebar, { SidebarProvider, type SidebarItem } from '@/components/common/sidebar/Sidebar';
import type { LucideIcon } from 'lucide-react';
import { SidebarInset } from '@/components/ui/sidebar';
import { useAuthStore } from '@/lib/auth-store';
import { useUnreadNotificationCount } from '@/features/notifications/api/notification-queries';
import { NotificationBell } from '@/features/notifications/components/NotificationBell';
import { useActionItems } from './api/staff-queries';
import { useAlertSettings } from './api/care-queries';
import { useWaitingCount } from './api/inbox-queries';
import { useStaffHotel } from './components/StaffHotelProvider';
import { hotelStatusLabels } from './lib/labels';

/** Sidebar dropdowns, in display order (translation key and icon); "Tổng quan" has no section, so it stays on top. */
const sections: { key: string; icon: LucideIcon }[] = [
  { key: 'shell.section.frontDesk', icon: ConciergeBell },
  { key: 'shell.section.inventory', icon: BedDouble },
  { key: 'shell.section.care', icon: Headset },
  { key: 'shell.section.marketing', icon: Megaphone },
];

const navigation: (Omit<SidebarItem, 'isActive' | 'label' | 'section'> & { labelKey: string; sectionKey?: string })[] = [
  { href: '/staff/dashboard', labelKey: 'shell.nav.dashboard', icon: LayoutDashboard },
  { href: '/staff/bookings', labelKey: 'shell.nav.bookings', icon: ReceiptText, sectionKey: 'shell.section.frontDesk' },
  { href: '/staff/check-in', labelKey: 'shell.nav.checkIn', icon: KeyRound, sectionKey: 'shell.section.frontDesk' },
  { href: '/staff/check-out', labelKey: 'shell.nav.checkOut', icon: LogOut, sectionKey: 'shell.section.frontDesk' },
  { href: '/staff/refunds', labelKey: 'shell.nav.refunds', icon: BadgePercent, sectionKey: 'shell.section.frontDesk' },
  { href: '/staff/rooms', labelKey: 'shell.nav.rooms', icon: BedDouble, sectionKey: 'shell.section.inventory' },
  { href: '/staff/availability', labelKey: 'shell.nav.availability', icon: CalendarRange, sectionKey: 'shell.section.inventory' },
  { href: '/staff/promotions', labelKey: 'shell.nav.promotions', icon: Tag, sectionKey: 'shell.section.inventory' },
  // Alerts are real (action items + notifications); the inbox lists the conversations handed to the hotel.
  { href: '/staff/alerts', labelKey: 'shell.nav.alerts', icon: AlertTriangle, sectionKey: 'shell.section.care' },
  { href: '/staff/inbox', labelKey: 'shell.nav.inbox', icon: Inbox, sectionKey: 'shell.section.care' },
  { href: '/staff/marketing/content', labelKey: 'shell.nav.marketingContent', icon: Sparkles, sectionKey: 'shell.section.marketing' },
  { href: '/staff/marketing/calendar', labelKey: 'shell.nav.marketingCalendar', icon: CalendarDays, sectionKey: 'shell.section.marketing' },
  { href: '/staff/marketing/analytics', labelKey: 'shell.nav.marketingAnalytics', icon: LineChart, sectionKey: 'shell.section.marketing' },
];

export function StaffShell({ children }: Readonly<{ children: ReactNode }>) {
  const { t } = useTranslation('staffOps');
  const pathname = usePathname();
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const { hotel } = useStaffHotel();
  const actionItems = useActionItems(hotel?.summary.id);
  const unread = useUnreadNotificationCount();
  // Alerts the detection job raised and nobody closed yet (3.8.4); staff without the permission get 403 and no badge.
  const alertCounts = useAlertSettings(hotel?.summary.id);
  // Conversations waiting for someone to take them; nothing for staff without CUSTOMER_CARE (403).
  const waitingChats = useWaitingCount(hotel?.summary.id);
  const countOf = (type: string) => actionItems.data?.items.find((item) => item.type === type)?.count;
  // Real counts from GET /hotels/:id/action-items, refreshed with the dashboard.
  const badges: Record<string, number | undefined> = {
    '/staff/refunds': countOf('REFUND_REQUESTS_PENDING'),
    '/staff/check-out': countOf('OVERDUE_CHECKOUTS'),
    '/staff/bookings': countOf('CHANGE_REQUESTS_PENDING'),
    '/staff/alerts':
      (alertCounts.data ? alertCounts.data.open + alertCounts.data.inProgress : 0) + (unread.data ?? 0) || undefined,
    '/staff/inbox': waitingChats.data || undefined,
  };
  const items = navigation.map(({ labelKey, sectionKey, ...item }) => ({
    ...item,
    label: t(labelKey),
    section: sectionKey ? t(sectionKey) : undefined,
    badge: badges[item.href] || item.badge,
    isActive: pathname === item.href || pathname.startsWith(`${item.href}/`),
  }));
  const hotelName = hotel?.summary.name ?? t('shell.noHotel');
  const hotelMeta = hotel
    ? [hotel.summary.starRating ? t('shell.stars', { count: hotel.summary.starRating }) : null, hotel.summary.city]
        .filter(Boolean)
        .join(' · ')
    : undefined;

  return (
    <SidebarProvider>
      {/* The hotel is shown in the header, so the sidebar has no context block. Logout is in the account menu. */}
      <Sidebar
        items={items}
        collapsibleSections={Object.fromEntries(sections.map(({ key, icon }) => [t(key), icon]))}
        collapsibleToIcon
        showLogout={false}
      />
      <SidebarInset className="min-w-0 bg-background">
        <Navbar
          // Stays on top while the page scrolls, as in the partner portal.
          className="sticky top-0 z-30"
          context={
            hotel
              ? {
                  name: hotelName,
                  meta: hotelMeta,
                  status: hotelStatusLabels[hotel.summary.status].label,
                }
              : undefined
          }
          user={{
            name: user?.name ?? t('shell.staff'),
            role: t('shell.role'),
            avatarUrl: user?.avatarUrl,
          }}
          notifications={<NotificationBell allHref="/staff/alerts" />}
          // The bookings list is the searchable list (code, guest name or phone), so the header search opens it.
          searchPlaceholder={t('shell.searchPlaceholder')}
          onSearch={(query) => {
            if (query) router.push(`/staff/bookings?search=${encodeURIComponent(query)}`);
          }}
          showSidebarTrigger
          profileHref="/staff/dashboard"
        />
        <main className="min-h-[calc(100dvh-5rem)] bg-background p-3 sm:p-4 lg:p-5">
          <div className="sr-dense-ui mx-auto min-h-[calc(100dvh-8rem)] max-w-[1480px] rounded-3xl bg-card p-4 shadow-sm ring-1 ring-border/70 md:p-5 xl:p-6">
            {children}
          </div>
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
