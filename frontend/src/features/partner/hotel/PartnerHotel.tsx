"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Hotel } from "@stayreco/shared";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useHotel } from "../api/partner-queries";
import {
  ErrorPanel,
  LoadingPanel,
  NoHotelPanel,
  PartnerPanel,
  PartnerTitle,
  StatusBadge,
  SuspendedBanner,
  useConfirmDiscard,
  usePartnerHotel,
} from "../components";
import { formatDateTime, hotelStatusLabels } from "../lib/labels";
import { HotelAddOnsManager } from "./HotelAddOnsManager";
import { HotelAmenitiesForm } from "./HotelAmenitiesForm";
import { AlertSettingsForm } from "./AlertSettingsForm";
import { CancellationPolicyForm } from "./CancellationPolicyForm";
import { HotelImagesManager } from "./HotelImagesManager";
import { HotelInfoForm } from "./HotelInfoForm";
import { HotelPoliciesForm } from "./HotelPoliciesForm";
import { LateCheckoutPolicyForm } from "./LateCheckoutPolicyForm";
import { OnboardingStrip } from "./OnboardingProgress";

const tabs = [
  { value: "info", label: "Thông tin chung" },
  { value: "amenities", label: "Tiện ích & dịch vụ" },
  { value: "policies", label: "Chính sách" },
  { value: "images", label: "Hình ảnh" },
] as const;
type HotelTab = (typeof tabs)[number]["value"];

/** Tabs of the former nine-tab layout, kept so old links and bookmarks still open the right place. */
const legacyTabs: Record<string, { tab: HotelTab; section: string }> = {
  cancellation: { tab: "policies", section: "policy-cancellation" },
  "late-checkout": { tab: "policies", section: "policy-late-checkout" },
  alerts: { tab: "policies", section: "policy-alerts" },
  "add-ons": { tab: "amenities", section: "add-ons" },
};

/** The partner navbar is sticky with `min-h-20`; the tab bar sticks right below it (`top-20`). */
const NAVBAR_HEIGHT = 80;

/** The room config moved to the rooms screen, next to the room types and rooms it limits. */
const ROOM_CONFIG_HREF = "/partner/rooms?focus=room-config";

/** `?tab=` (or a former tab name), and `?section=` to scroll to one section of it, such as `policy-rules`. */
function resolveTab(value: string | null, section: string | null): { tab: HotelTab; section?: string } {
  if (value && value in legacyTabs) return legacyTabs[value];
  const tab = tabs.find((item) => item.value === value);
  return { tab: tab?.value ?? "info", section: section ?? undefined };
}

export default function PartnerHotel() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const movedToRooms = searchParams.get("tab") === "room-config";
  const {
    hotels,
    hotel: summary,
    isLoading,
    error,
    refetch,
    isSuspended,
  } = usePartnerHotel();
  const hotelQuery = useHotel(summary?.id);

  useEffect(() => {
    if (movedToRooms) router.replace(ROOM_CONFIG_HREF);
  }, [movedToRooms, router]);

  return (
    <div className="space-y-6">
      <PartnerTitle
        title="Khách sạn & cơ sở"
        description="Thông tin hiển thị, tiện ích, dịch vụ thêm, chính sách và hình ảnh của khách sạn."
      />
      {isSuspended && <SuspendedBanner />}

      {isLoading || movedToRooms ? (
        <LoadingPanel />
      ) : error ? (
        <ErrorPanel error={error} onRetry={refetch} />
      ) : hotels.length === 0 ? (
        // New hotels are added from "Hồ sơ & xác minh", where their verification starts.
        <NoHotelPanel />
      ) : hotelQuery.isLoading ? (
        <LoadingPanel rows={5} />
      ) : hotelQuery.error || !hotelQuery.data ? (
        <ErrorPanel
          error={hotelQuery.error}
          onRetry={() => void hotelQuery.refetch()}
        />
      ) : (
        <HotelDetail key={hotelQuery.data.id} hotel={hotelQuery.data} />
      )}
    </div>
  );
}

function HotelDetail({ hotel }: { hotel: Hotel }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const requested = resolveTab(searchParams.get("tab"), searchParams.get("section"));
  const status = hotelStatusLabels[hotel.status];
  const confirmDiscard = useConfirmDiscard();
  const anchorRef = useRef<HTMLDivElement>(null);

  // The tab is local state so the bar and the panel change in the same click; the URL follows (other screens link to a
  // tab) and a link that changes it, such as the onboarding strip, is followed back here.
  const [tab, setTab] = useState<HotelTab>(requested.tab);
  const [urlTab, setUrlTab] = useState<HotelTab>(requested.tab);
  if (requested.tab !== urlTab) {
    setUrlTab(requested.tab);
    setTab(requested.tab);
  }

  // A section link (or a former tab name) scrolls to that section once, then the URL keeps only the tab.
  const section = requested.section;
  useEffect(() => {
    if (!section) return;
    document.getElementById(section)?.scrollIntoView({ block: "start" });
    writeTabToUrl(pathname, requested.tab);
  }, [section, pathname, requested.tab]);

  async function switchTab(value: HotelTab) {
    if (value === tab || !(await confirmDiscard())) return;
    setTab(value);
    // The History API updates useSearchParams without a server round trip (router.replace would refetch the page).
    writeTabToUrl(pathname, value);
    // When the bar is stuck under the navbar (80px), the new panel starts at the top instead of mid-way down.
    const anchor = anchorRef.current;
    if (anchor && anchor.getBoundingClientRect().top < NAVBAR_HEIGHT) anchor.scrollIntoView({ block: "start" });
  }

  return (
    // One column: the save bar of a long form stays at the bottom of the viewport with nothing below it.
    <section className="space-y-5">
      {hotel.status === "DRAFT" && <OnboardingStrip hotel={hotel} />}
      {/* Card clips its content by default, which would also pin the sticky bars inside it. */}
      <PartnerPanel className="min-w-0 overflow-visible! p-5">
        <div className="mb-2 flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-bold text-primary">{hotel.name}</h2>
          <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
          <span className="text-xs text-muted-foreground">
            Tạo lúc {formatDateTime(hotel.createdAt)}
          </span>
        </div>
        {/* Where a tab switch scrolls back to: just above the bar, below the sticky navbar (h-20). */}
        <div ref={anchorRef} className="scroll-mt-20" aria-hidden />
        <Tabs value={tab} onValueChange={(value) => void switchTab(value as HotelTab)}>
          <HotelTabBar active={tab} />
          <TabsContent value="info" className="pt-5">
            <HotelInfoForm hotel={hotel} />
          </TabsContent>
          <TabsContent value="amenities" className="space-y-8 pt-5">
            <HotelSection
              id="amenities-list"
              title="Tiện ích"
              description="Khách lọc khách sạn theo tiện ích khi tìm kiếm, nên hãy chọn đủ những gì khách sạn có."
            >
              <HotelAmenitiesForm hotel={hotel} />
            </HotelSection>
            <HotelSection id="add-ons" title="Dịch vụ thêm">
              <HotelAddOnsManager hotelId={hotel.id} />
            </HotelSection>
          </TabsContent>
          <TabsContent value="policies" className="space-y-8 pt-5">
            <PolicySectionLinks />
            <HotelSection
              id="policy-cancellation"
              title="Huỷ phòng"
              description={`Quy tắc dùng để tính tiền hoàn khi khách huỷ, cũng là nội dung khách thấy trên trang khách sạn. Quy tắc được ghi cố định vào từng booking lúc đặt, nên thay đổi chỉ áp dụng cho booking mới. Mốc giờ là giờ nhận phòng (${hotel.checkInTime ?? "14:00"}).`}
            >
              <CancellationPolicyForm hotel={hotel} />
            </HotelSection>
            <HotelSection
              id="policy-late-checkout"
              title="Trả phòng muộn"
              description={`Phí thu tại quầy, không qua ví StayReco và không tính hoa hồng nền tảng. Chính sách đang áp dụng lúc khách trả phòng được dùng, kể cả với booking đặt trước đó. Mốc giờ là giờ trả phòng (${hotel.checkOutTime ?? "12:00"}).`}
            >
              <LateCheckoutPolicyForm hotel={hotel} />
            </HotelSection>
            <HotelSection
              id="policy-rules"
              title="Quy định lưu trú"
              description="Trẻ em, thú cưng, hút thuốc, thanh toán… hiển thị nguyên văn trên trang khách sạn."
            >
              <HotelPoliciesForm hotel={hotel} />
            </HotelSection>
            <HotelSection
              id="policy-alerts"
              title="Cảnh báo vận hành"
              description="Chỉ dùng nội bộ, khách không thấy. Bạn và nhân viên có quyền Đặt phòng hoặc Chăm sóc khách hàng được báo khi có điều bất thường; nhân viên nhận và xử lý từng cảnh báo."
            >
              <AlertSettingsForm hotelId={hotel.id} />
            </HotelSection>
          </TabsContent>
          <TabsContent value="images" className="pt-5">
            <HotelImagesManager hotel={hotel} />
          </TabsContent>
        </Tabs>
      </PartnerPanel>
    </section>
  );
}

function writeTabToUrl(pathname: string, tab: HotelTab) {
  const params = new URLSearchParams(window.location.search);
  params.set("tab", tab);
  params.delete("section");
  window.history.replaceState(null, "", `${pathname}?${params.toString()}`);
}

/**
 * Sticky under the navbar (h-20), full width of the card, underlined active tab in the brand colour. On a narrow screen
 * it scrolls sideways and fades the edge that hides more tabs.
 */
function HotelTabBar({ active }: { active: HotelTab }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState({ start: false, end: false });

  // Keep the active tab in sight on a narrow screen (a link may open the last tab). Only the bar scrolls, not the page.
  useEffect(() => {
    const element = scrollRef.current;
    const tab = element?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (!element || !tab) return;
    const left = tab.offsetLeft - element.offsetLeft;
    const right = left + tab.offsetWidth;
    if (left < element.scrollLeft) element.scrollLeft = left;
    else if (right > element.scrollLeft + element.clientWidth) element.scrollLeft = right - element.clientWidth;
  }, [active]);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const measure = () =>
      setFade({
        start: element.scrollLeft > 1,
        end: element.scrollLeft + element.clientWidth < element.scrollWidth - 1,
      });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    element.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", measure);
    };
  }, []);

  const mask =
    fade.start || fade.end
      ? `linear-gradient(to right, ${fade.start ? "transparent, black 2.5rem" : "black"}, ${fade.end ? "black calc(100% - 2.5rem), transparent" : "black"})`
      : undefined;

  return (
    <div className="sticky top-20 z-20 -mx-5 border-b border-border bg-card px-5">
      <div ref={scrollRef} className="overflow-x-auto" style={{ maskImage: mask, WebkitMaskImage: mask }}>
        <TabsList variant="line" aria-label="Mục thông tin khách sạn" className="w-max gap-1 p-0 group-data-horizontal/tabs:h-auto">
          {tabs.map((item) => (
            <TabsTrigger
              key={item.value}
              value={item.value}
              className="h-11 flex-none px-3 font-semibold text-muted-foreground hover:text-foreground data-active:text-primary after:bg-primary group-data-horizontal/tabs:after:bottom-0"
            >
              {item.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
    </div>
  );
}

/** One section of a merged tab; `id` is its anchor (old tab links and the in-page links scroll to it). */
function HotelSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    // Clears the navbar (h-20) and the sticky tab bar (h-11) when scrolled to.
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-36 space-y-4 border-t border-border pt-6 first:border-t-0 first:pt-0">
      <div className="space-y-1">
        <h3 id={`${id}-title`} className="text-base font-bold text-foreground">
          {title}
        </h3>
        {description && <p className="max-w-3xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

const policySections = [
  { id: "policy-cancellation", label: "Huỷ phòng" },
  { id: "policy-late-checkout", label: "Trả phòng muộn" },
  { id: "policy-rules", label: "Quy định lưu trú" },
  { id: "policy-alerts", label: "Cảnh báo vận hành" },
];

function PolicySectionLinks() {
  return (
    <nav aria-label="Các mục chính sách" className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-xs font-semibold text-muted-foreground">Đi tới:</span>
      {policySections.map((section) => (
        <a
          key={section.id}
          href={`#${section.id}`}
          className="inline-flex min-h-10 items-center rounded-full border border-border px-3 font-medium text-foreground hover:border-primary hover:text-primary"
        >
          {section.label}
        </a>
      ))}
    </nav>
  );
}
