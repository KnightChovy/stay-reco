'use client';

import type { ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  BedDouble,
  BookOpenCheck,
  Briefcase,
  Building,
  Building2,
  CalendarDays,
  ChartNoAxesCombined,
  FolderKanban,
  LayoutDashboard,
  Megaphone,
  Percent,
  ShieldCheck,
  Sparkles,
  Tags,
  UsersRound,
  WalletCards,
} from 'lucide-react';
import Navbar from '@/components/common/navbar/Navbar';
import Sidebar, {
  SidebarProvider,
  type SidebarItem,
} from '@/components/common/sidebar/Sidebar';
import { SidebarInset } from '@/components/ui/sidebar';
import { NotificationBell } from '@/features/notifications/components/NotificationBell';
import { useAuthStore } from '@/lib/auth-store';
import { useRefundQueueCount } from '../api/partner-queries';
import { useConfirmDiscard, usePartnerHotel } from '../components';
import { usePendingContentCount } from '../content-approvals/approval-queries';
import { hotelStatusLabels } from '../lib/labels';

/** Sidebar dropdowns, in display order; "Tổng quan" has no section, so it stays on top as a plain link. */
const sections = {
  'Kinh doanh': Briefcase,
  'Vận hành cơ sở': Building,
  Marketing: Megaphone,
  'Quản trị': FolderKanban,
};

const navigation: Omit<SidebarItem, 'isActive'>[] = [
  {
    href: '/partner/dashboard',
    label: 'Tổng quan',
    icon: LayoutDashboard,
  },
  {
    href: '/partner/bookings',
    label: 'Đặt phòng',
    icon: BookOpenCheck,
    section: 'Kinh doanh',
  },
  {
    href: '/partner/revenue',
    label: 'Doanh thu',
    icon: ChartNoAxesCombined,
    section: 'Kinh doanh',
  },
  {
    href: '/partner/wallet',
    label: 'Ví & rút tiền',
    icon: WalletCards,
    section: 'Kinh doanh',
  },
  {
    href: '/partner/hotel',
    label: 'Thông tin khách sạn',
    icon: Building2,
    section: 'Vận hành cơ sở',
  },
  {
    href: '/partner/rooms',
    label: 'Phòng & loại phòng',
    icon: BedDouble,
    section: 'Vận hành cơ sở',
  },
  {
    href: '/partner/availability',
    label: 'Lịch phòng trống',
    icon: CalendarDays,
    section: 'Vận hành cơ sở',
  },
  {
    href: '/partner/pricing',
    label: 'Giá phòng',
    icon: Tags,
    section: 'Vận hành cơ sở',
  },
  {
    href: '/partner/promotions',
    label: 'Khuyến mãi',
    icon: Percent,
    section: 'Marketing',
  },
  {
    href: '/partner/loyalty',
    label: 'Tích điểm StayMiles',
    icon: UsersRound,
    section: 'Marketing',
  },
  {
    // One item for AI posts: the approval queue, with the AI settings in a sheet on the same page.
    href: '/partner/content-approvals',
    label: 'Duyệt bài đăng',
    icon: Sparkles,
    section: 'Marketing',
  },
  {
    href: '/partner/staff',
    label: 'Nhân viên & phân quyền',
    icon: UsersRound,
    section: 'Quản trị',
  },
  {
    href: '/partner/verification',
    label: 'Hồ sơ pháp lý',
    icon: ShieldCheck,
    section: 'Quản trị',
  },
];

export function PartnerShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const { hotel, hotels, selectHotel } = usePartnerHotel();
  const confirmDiscard = useConfirmDiscard();
  // Refund requests wait for the partner's decision, so they are the bookings badge.
  const { count: refundQueue } = useRefundQueueCount(hotel?.id);
  const pendingContent = usePendingContentCount(
    hotel?.myRole === 'OWNER' ? hotel.id : undefined,
  );
  const badges: Record<string, number> = {
    '/partner/bookings': refundQueue,
    '/partner/content-approvals': pendingContent,
  };
  const items = navigation.map((item) => ({
    ...item,
    isActive: pathname === item.href,
    badge: badges[item.href] ? badges[item.href] : item.badge,
  }));
  const hotelMeta = hotel
    ? [hotel.starRating ? `${hotel.starRating}-Star` : null, hotel.city]
        .filter(Boolean)
        .join(' · ')
    : undefined;

  return (
    <SidebarProvider>
      <a
        href="#partner-main"
        className="sr-only z-50 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Bỏ qua điều hướng
      </a>
      {/* The hotel is shown and picked in the header, so the sidebar has no context block. Logout is in the account menu. */}
      <Sidebar
        items={items}
        collapsibleSections={sections}
        collapsibleToIcon
        showLogout={false}
      />
      <SidebarInset className="min-w-0 bg-background">
        <Navbar
          // Stays on top while the page scrolls: the hotel picker and the notifications remain at hand.
          className="sticky top-0 z-30"
          context={
            hotel
              ? {
                  name: hotel.name,
                  meta: hotelMeta,
                  status: hotelStatusLabels[hotel.status].label,
                  // The one hotel picker of the portal: every hotel-scoped screen follows the selection.
                  options: hotels.map((item) => ({
                    id: item.id,
                    name: item.name,
                    meta: `${item.city} · ${hotelStatusLabels[item.status].label}`,
                  })),
                  selectedId: hotel.id,
                  // Every screen follows the selected hotel, so unsaved edits of the current one would be lost.
                  onSelect: (id) => {
                    if (id === hotel.id) return;
                    void confirmDiscard().then(
                      (proceed) => proceed && selectHotel(id),
                    );
                  },
                }
              : undefined
          }
          user={{
            name: user?.name ?? 'Đối tác',
            role: 'Chủ cơ sở',
            avatarUrl: user?.avatarUrl,
          }}
          // The bookings list is the one searchable list (code, guest name or phone), so the header search opens it.
          searchPlaceholder="Tìm mã booking, tên hoặc SĐT khách"
          onSearch={(query) => {
            if (query)
              router.push(
                `/partner/bookings?search=${encodeURIComponent(query)}`,
              );
          }}
          notifications={<NotificationBell allHref={null} />}
          showSidebarTrigger
          profileHref="/partner/profile"
        />
        <main
          id="partner-main"
          tabIndex={-1}
          className="min-h-[calc(100dvh-5rem)] bg-background p-3 outline-none sm:p-4 lg:p-5"
        >
          {/* No max width: zoomed out (a wider viewport in CSS px) the workspace still fills the space beside the sidebar. */}
          <div className="sr-dense-ui min-h-[calc(100dvh-8rem)] w-full rounded-3xl bg-card p-4 shadow-[0_1px_2px_rgb(32_43_54/4%),0_18px_48px_rgb(32_43_54/6%)] ring-1 ring-border/70 md:p-5 xl:p-6">
            {children}
          </div>
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
