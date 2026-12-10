"use client";

import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { ChartNoAxesCombined, RefreshCw } from "lucide-react";
import type { HotelStatus } from "@stayreco/shared";
import { Button } from "@/components/ui/button";
import { useAuthStore } from "@/lib/auth-store";
import { partnerKeys, useHotel, useTodayStats } from "../api/partner-queries";
import {
  EmptyPanel,
  ErrorPanel,
  LoadingPanel,
  NoHotelPanel,
  PartnerTitle,
  SuspendedBanner,
  usePartnerHotel,
} from "../components";
import { DisputeQueue } from "../bookings/DisputeQueue";
import { OnboardingStrip } from "../hotel/OnboardingProgress";
import { ActionItems } from "./ActionItems";
import { formatTime } from "./format";
import { OccupancyHeatmap } from "./OccupancyHeatmap";
import { PeriodStats } from "./PeriodStats";
import { TodaySummary, UpcomingArrivals } from "./TodayStats";

const vietnamHour = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Ho_Chi_Minh",
  hour: "numeric",
  hourCycle: "h23",
});

/** By the hour in Asia/Ho_Chi_Minh, like every "today" of the dashboard. */
function greeting() {
  const hour = Number(vietnamHour.format(new Date()));
  if (hour >= 5 && hour < 11) return "Chào buổi sáng";
  if (hour >= 11 && hour < 13) return "Chào buổi trưa";
  if (hour >= 13 && hour < 18) return "Chào buổi chiều";
  return "Chào buổi tối";
}

/** A hotel that has never sold has no figures yet: the dashboard then shows the way to opening instead. */
function isPreLaunch(status: HotelStatus) {
  return status === "DRAFT" || status === "PENDING_VERIFICATION";
}

/** Partner dashboard (docs/api/partner-dashboard.md): every figure comes from the stats endpoints. */
export default function PartnerDashboard() {
  const { hotel, hotels, isLoading, error, refetch, isSuspended } =
    usePartnerHotel();
  const userName = useAuthStore((state) => state.user?.name);

  return (
    <div className="space-y-6">
      <PartnerTitle
        title={userName ? `${greeting()}, ${userName}!` : `${greeting()}!`}
        description={
          !hotel
            ? "Chúc bạn một ngày làm việc hiệu quả."
            : isPreLaunch(hotel.status)
              ? `Hoàn tất các bước dưới đây để ${hotel.name} bắt đầu nhận khách.`
              : `Chúc bạn một ngày làm việc hiệu quả. Đây là tình hình hôm nay của ${hotel.name}.`
        }
        action={
          hotel &&
          !isPreLaunch(hotel.status) && <RefreshStats hotelId={hotel.id} />
        }
      />
      {isSuspended && <SuspendedBanner />}
      {isLoading ? (
        <LoadingPanel />
      ) : error ? (
        <ErrorPanel error={error} onRetry={refetch} />
      ) : !hotel || hotels.length === 0 ? (
        <NoHotelPanel />
      ) : (
        <DashboardContent
          key={hotel.id}
          hotelId={hotel.id}
          hotelName={hotel.name}
          isOwner={hotel.myRole === "OWNER"}
        />
      )}
    </div>
  );
}

/** "Cập nhật lúc HH:mm" from `generatedAt` (figures are computed on each request) and a button to refetch them all. */
function RefreshStats({ hotelId }: { hotelId: string }) {
  const queryClient = useQueryClient();
  const today = useTodayStats(hotelId);
  const fetching =
    useIsFetching({ queryKey: partnerKeys.statsOf(hotelId) }) > 0;

  return (
    <div className="flex items-center gap-3">
      {today.data && (
        <span className="text-xs text-muted-foreground">
          Cập nhật lúc {formatTime(today.data.generatedAt)}
        </span>
      )}
      <Button
        className="h-9"
        variant="outline"
        disabled={fetching}
        onClick={() => {
          void queryClient.invalidateQueries({ queryKey: partnerKeys.statsOf(hotelId) });
          void queryClient.invalidateQueries({ queryKey: partnerKeys.portfolioOf() });
        }}
      >
        <RefreshCw className={fetching ? "animate-spin" : undefined} />
        Làm mới
      </Button>
    </div>
  );
}

function DashboardContent({
  hotelId,
  hotelName,
  isOwner,
}: {
  hotelId: string;
  hotelName: string;
  isOwner: boolean;
}) {
  const hotelQuery = useHotel(hotelId);
  const hotel = hotelQuery.data;

  if (hotel && isPreLaunch(hotel.status)) {
    // Before selling, every figure would be 0 or "—": show only what moves the hotel towards opening.
    return (
      <div className="space-y-6">
        {hotel.status === "DRAFT" && <OnboardingStrip hotel={hotel} />}
        <ActionItems hotelId={hotelId} />
        <EmptyPanel
          icon={ChartNoAxesCombined}
          title="Số liệu kinh doanh sẽ hiện tại đây"
          description={
            hotel.status === "DRAFT"
              ? "Doanh thu, tỉ lệ lấp đầy phòng và khách sắp đến hiển thị khi khách sạn được duyệt và bắt đầu nhận booking."
              : "Hồ sơ đang chờ thẩm định. Doanh thu, tỉ lệ lấp đầy phòng và khách sắp đến hiển thị khi khách sạn được duyệt và bắt đầu nhận booking."
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* ① What needs the partner now: a dispute first, it has a 48-hour answer window. */}
      <DisputeQueue hotelId={hotelId} enabled={isOwner} />
      <ActionItems hotelId={hotelId} />

      <TodaySummary hotelId={hotelId} />

      {/* Money and period KPIs (and their Excel export) are owner only: the API answers 403 to staff. */}
      {isOwner && <PeriodStats hotelId={hotelId} hotelName={hotelName} />}

      <section className="grid items-start gap-6 xl:grid-cols-2">
        <OccupancyHeatmap hotelId={hotelId} />
        <UpcomingArrivals hotelId={hotelId} />
      </section>
    </div>
  );
}
