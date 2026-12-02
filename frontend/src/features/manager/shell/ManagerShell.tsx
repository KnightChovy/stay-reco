"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  BadgeCheck,
  Banknote,
  Building2,
  ChartNoAxesCombined,
  Handshake,
  Landmark,
  LayoutDashboard,
  ShieldAlert,
  Wallet,
  WalletCards,
} from "lucide-react";

import Sidebar, {
  SidebarProvider,
  type SidebarItem,
} from "@/components/common/sidebar/Sidebar";
import { SidebarInset } from "@/components/ui/sidebar";
import Navbar from "@/components/common/navbar/Navbar";
import { NotificationBell } from "@/features/notifications/components/NotificationBell";
import { useAuthStore } from "@/lib/auth-store";
import { usePendingPayoutCount, usePendingVerificationCount } from "../api/manager-queries";

/**
 * Sidebar dropdowns, in display order, as in the partner portal; "Tổng quan điều hành" has no section, so it stays on
 * top as a plain link. A closed dropdown shows the sum of its items' badges (pending verifications, payouts).
 */
const sections = {
  "Đối tác & rủi ro": Handshake,
  "Tài chính nền tảng": Wallet,
};

const navigation: Omit<SidebarItem, "isActive">[] = [
  {
    href: "/manager/dashboard",
    label: "Tổng quan điều hành",
    icon: LayoutDashboard,
  },
  {
    href: "/manager/partners",
    label: "Đối tác khách sạn",
    icon: Building2,
    section: "Đối tác & rủi ro",
  },
  {
    href: "/manager/verifications",
    label: "Xác minh đối tác",
    icon: BadgeCheck,
    section: "Đối tác & rủi ro",
  },
  {
    href: "/manager/compliance",
    label: "Tuân thủ & chất lượng",
    icon: ShieldAlert,
    section: "Đối tác & rủi ro",
  },
  {
    href: "/manager/revenue",
    label: "Doanh thu nền tảng",
    icon: ChartNoAxesCombined,
    section: "Tài chính nền tảng",
  },
  {
    href: "/manager/cashflow",
    label: "Dòng tiền & đối soát",
    icon: Landmark,
    section: "Tài chính nền tảng",
  },
  {
    href: "/manager/payouts",
    label: "Rút tiền đối tác",
    icon: Banknote,
    section: "Tài chính nền tảng",
  },
  {
    href: "/manager/transactions",
    label: "Hoa hồng nền tảng",
    icon: WalletCards,
    section: "Tài chính nền tảng",
  },
];

/**
 * MGR-05: where the header search looks. Each of these pages reads `?search=` into its own search box
 * (`useUrlSearch`); the first one is used from every other page.
 */
const headerSearch: { path: string; placeholder: string; hash?: string }[] = [
  { path: "/manager/verifications", placeholder: "Tìm hồ sơ xác minh theo tên khách sạn" },
  { path: "/manager/partners", placeholder: "Tìm khách sạn hoặc đối tác" },
  // The hotel table is below the totals and the chart, so the link scrolls to it.
  { path: "/manager/revenue", placeholder: "Tìm doanh thu theo khách sạn hoặc đối tác", hash: "#hotels" },
  { path: "/manager/payouts", placeholder: "Tìm yêu cầu rút tiền theo khách sạn hoặc đối tác" },
  { path: "/manager/transactions", placeholder: "Tìm hoa hồng theo mã booking (SR-…)" },
];

export function ManagerShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const { count: pendingVerifications } = usePendingVerificationCount();
  const { count: pendingPayouts } = usePendingPayoutCount();
  const counts: Record<string, number> = {
    "/manager/verifications": pendingVerifications,
    "/manager/payouts": pendingPayouts,
  };
  // MGR-01: a new manager page starts at the top. Without this the window kept the previous page's scroll position
  // (e.g. the bottom of /manager/revenue opened /manager/cashflow at its bottom too).
  // A link to a section (`#unmatched`) is left to the page, which scrolls there once its data is in.
  useEffect(() => {
    if (window.location.hash) return;
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [pathname]);

  const search = headerSearch.find((target) => target.path === pathname) ?? headerSearch[0];

  const items = navigation.map((item) => ({
    ...item,
    isActive: pathname === item.href,
    badge: counts[item.href] ? counts[item.href] : item.badge,
  }));

  return (
    <SidebarProvider>
      <a
        href="#manager-main"
        className="sr-only z-50 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Bỏ qua điều hướng
      </a>
      {/* Same sidebar as the partner portal: no context block, dropdown sections, collapsible to icons (Ctrl/⌘+B).
          Logout is in the account menu of the navbar, so the sidebar does not repeat it. */}
      <Sidebar items={items} collapsibleSections={sections} collapsibleToIcon showLogout={false} />
      <SidebarInset className="min-w-0 bg-background">
        <Navbar
          // Stays on top while the page scrolls, as in the partner portal: search and notifications remain at hand.
          className="sticky top-0 z-30"
          // No context box: its partner count and "system stable" status were sample figures shown as live ones.
          user={{ name: user?.name ?? "Quản lý nền tảng", role: "Quản lý nền tảng", avatarUrl: user?.avatarUrl }}
          // MGR-05: a list page with its own search box is searched where it stands; other pages search the
          // verification queue. The box empties on every page change, so its text always matches the list below.
          searchPlaceholder={search.placeholder}
          searchResetKey={pathname}
          onSearch={(query) => {
            if (query) router.push(`${search.path}?search=${encodeURIComponent(query)}${search.hash ?? ""}`);
          }}
          notifications={<NotificationBell allHref={null} />}
          showSidebarTrigger
          profileHref="/manager/profile"
        />
        <main
          id="manager-main"
          tabIndex={-1}
          className="min-h-[calc(100dvh-5rem)] bg-background p-3 outline-none sm:p-4 lg:p-5"
        >
          {/* No max width, as in the partner portal: zoomed out (a wider viewport in CSS px) the workspace still fills the space beside the sidebar. */}
          <div className="sr-dense-ui min-h-[calc(100dvh-8rem)] w-full rounded-3xl bg-card p-4 shadow-[0_1px_2px_rgb(32_43_54/4%),0_18px_48px_rgb(32_43_54/6%)] ring-1 ring-border md:p-5 xl:p-6">
            {children}
          </div>
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
