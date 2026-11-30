'use client';

import type { ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  AlertTriangle,
  BadgePercent,
  BedDouble,
  CalendarDays,
  CalendarRange,
  Inbox,
  KeyRound,
  LayoutDashboard,
  LineChart,
  LogOut,
  ReceiptText,
  Sparkles,
  Tag,
} from 'lucide-react';
import Navbar from '@/components/common/navbar/Navbar';
import Sidebar, { SidebarProvider, type SidebarItem } from '@/components/common/sidebar/Sidebar';
import { SidebarInset } from '@/components/ui/sidebar';
import { useAuthStore } from '@/lib/auth-store';
import { useUnreadNotificationCount } from '@/features/notifications/api/notification-queries';
import { NotificationBell } from '@/features/notifications/components/NotificationBell';
import { useActionItems } from './api/staff-queries';
import { useAlertSettings } from './api/care-queries';
import { useWaitingCount } from './api/inbox-queries';
import { useStaffHotel } from './components/StaffHotelProvider';
import { hotelStatusLabels } from './lib/labels';

const navigation: Omit<SidebarItem, 'isActive'>[] = [
  { href: '/staff/dashboard', label: 'Tổng quan ca làm', icon: LayoutDashboard, section: 'TÁC VỤ VẬN HÀNH' },
  { href: '/staff/bookings', label: 'Danh sách đặt phòng', icon: ReceiptText, section: 'TÁC VỤ VẬN HÀNH' },
  { href: '/staff/check-in', label: 'Check-in & Gán phòng', icon: KeyRound, section: 'TÁC VỤ VẬN HÀNH' },
  { href: '/staff/check-out', label: 'Check-out', icon: LogOut, section: 'TÁC VỤ VẬN HÀNH' },
  { href: '/staff/rooms', label: 'Tình trạng phòng', icon: BedDouble, section: 'TÁC VỤ VẬN HÀNH' },
  { href: '/staff/availability', label: 'Phòng trống & Giá', icon: CalendarRange, section: 'TÁC VỤ VẬN HÀNH' },
  { href: '/staff/promotions', label: 'Ưu đãi của khách sạn', icon: Tag, section: 'TÁC VỤ VẬN HÀNH' },
  { href: '/staff/refunds', label: 'Hoàn tiền & Chính sách', icon: BadgePercent, section: 'TÁC VỤ VẬN HÀNH' },
  // Alerts are real (action items + notifications); the inbox lists the conversations handed to the hotel.
  { href: '/staff/alerts', label: 'Thông báo & cảnh báo', icon: AlertTriangle, section: 'TÁC VỤ VẬN HÀNH' },
  { href: '/staff/inbox', label: 'Hộp thư khách', icon: Inbox, section: 'TÁC VỤ VẬN HÀNH' },
  { href: '/staff/marketing/content', label: 'Thư viện nội dung AI', icon: Sparkles, section: 'NỘI DUNG & MARKETING' },
  { href: '/staff/marketing/calendar', label: 'Lịch đăng & Kết nối kênh', icon: CalendarDays, section: 'NỘI DUNG & MARKETING' },
  { href: '/staff/marketing/analytics', label: 'Hiệu quả tiếp thị', icon: LineChart, section: 'NỘI DUNG & MARKETING' },
];

export function StaffShell({ children }: Readonly<{ children: ReactNode }>) {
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
  const items = navigation.map((item) => ({
    ...item,
    badge: badges[item.href] || item.badge,
    isActive: pathname === item.href || pathname.startsWith(`${item.href}/`),
  }));
  const hotelName = hotel?.summary.name ?? 'Chưa có khách sạn';
  const hotelMeta = hotel
    ? [hotel.summary.starRating ? `${hotel.summary.starRating} sao` : null, hotel.summary.city]
        .filter(Boolean)
        .join(' · ')
    : undefined;

  return (
    <SidebarProvider>
      <Sidebar items={items} roleLabel="Staff Operations" contextName={hotelName} />
      <SidebarInset className="min-w-0 bg-background">
        <Navbar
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
            name: user?.name ?? 'Nhân viên',
            role: 'Nhân viên khách sạn',
            avatarUrl: user?.avatarUrl,
          }}
          notifications={<NotificationBell allHref="/staff/alerts" />}
          // The bookings list is the searchable list (code or guest name), so the header search opens it.
          searchPlaceholder="Tìm mã booking hoặc tên khách"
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
