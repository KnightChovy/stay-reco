'use client';

import { useState } from 'react';
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, RefreshCw } from 'lucide-react';
import {
  defaultGranularity,
  STATS_GRANULARITIES,
  type HotelRevenue,
  type Metric,
  type StatsGranularity,
} from '@stayreco/shared';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { partnerKeys, useHotelRevenue } from '../api/partner-queries';
import {
  CustomRangeFields,
  ErrorPanel,
  fitsSeries,
  LoadingPanel,
  NoHotelPanel,
  PartnerPanel,
  PartnerTitle,
  PeriodPresetButtons,
  SuspendedBanner,
  usePartnerHotel,
  usePeriod,
  type PeriodPreset,
} from '../components';
import { BookingDetailDialog } from '../bookings/BookingDetailDialog';
import { ExportExcelButton } from '../dashboard/ExportExcelButton';
import { Delta, formatNumber, formatPercent } from '../dashboard/format';
import { formatDate, formatDateTime, formatMoney } from '../lib/labels';
import {
  RevenueChart,
  revenueChartMetrics,
  type RevenueChartMetric,
} from './RevenueChart';
import { RevenueLines } from './RevenueLines';
import {
  FrontDeskPanel,
  RecognitionTypePanel,
  SettlementPanel,
} from './RevenueSidePanels';
import { RevenueStatementTable } from './RevenueStatementTable';

const presets: PeriodPreset[] = [
  'today',
  '7d',
  '30d',
  'month',
  'lastMonth',
  'custom',
];

const granularityLabels: Record<StatsGranularity, string> = {
  day: 'Ngày',
  week: 'Tuần',
  month: 'Tháng',
};

/**
 * "Doanh thu" (docs/api/partner-dashboard.md §4.9): the revenue statement of a period, from what guests paid down to
 * what the hotel nets, booking by booking, and how much of it can be withdrawn already. The wallet itself (balances,
 * withdrawals, ledger) is "Ví & rút tiền" (`/partner/wallet`). Owner only, like every money figure.
 */
export default function PartnerRevenue() {
  const { hotel, hotels, isLoading, error, refetch, isSuspended } =
    usePartnerHotel();

  return (
    <div className="space-y-6">
      <PartnerTitle
        title="Doanh thu"
        description="Sao kê doanh thu qua StayReco: từ tiền khách trả đến số khách sạn thực nhận, từng booking."
      />
      {isSuspended && <SuspendedBanner />}
      {isLoading ? (
        <LoadingPanel />
      ) : error ? (
        <ErrorPanel error={error} onRetry={refetch} />
      ) : !hotel || hotels.length === 0 ? (
        <NoHotelPanel />
      ) : (
        <RevenueWorkspace
          key={hotel.id}
          hotelId={hotel.id}
          hotelName={hotel.name}
        />
      )}
    </div>
  );
}

function RevenueWorkspace({
  hotelId,
  hotelName,
}: {
  hotelId: string;
  hotelName: string;
}) {
  const queryClient = useQueryClient();
  // 30 days, not the month to date: on the first days of a month that would be an almost empty statement.
  const { today, preset, setPreset, custom, setCustom, range, rangeError } =
    usePeriod('30d');
  const [granularity, setGranularity] = useState<StatsGranularity>();
  const [chartMetric, setChartMetric] =
    useState<RevenueChartMetric>('netRevenue');
  const [openBooking, setOpenBooking] = useState<string>();
  // A granularity picked for a shorter period falls back to the default when it no longer fits.
  const effectiveGranularity = range
    ? granularity && fitsSeries(range, granularity)
      ? granularity
      : defaultGranularity(range.from, range.to)
    : undefined;
  const revenueQuery = useHotelRevenue(
    hotelId,
    range && { ...range, granularity: effectiveGranularity },
  );
  const revenue = revenueQuery.data;
  const refreshing =
    useIsFetching({ queryKey: partnerKeys.revenueOf(hotelId) }) > 0;
  // "Hôm nay", or a custom range of one day: compared with the day before, and a chart of one bar says nothing.
  const singleDay = !!range && range.from === range.to;

  return (
    <section className="space-y-5">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <PeriodPresetButtons
            presets={presets}
            value={preset}
            onChange={setPreset}
          />
          <div className="flex items-center gap-2">
            <Button
              size="icon-sm"
              variant="outline"
              aria-label="Làm mới số liệu"
              title="Làm mới số liệu"
              disabled={refreshing}
              onClick={() =>
                void queryClient.invalidateQueries({
                  queryKey: partnerKeys.revenueOf(hotelId),
                })
              }
            >
              <RefreshCw
                className={cn(refreshing && 'animate-spin')}
                aria-hidden
              />
            </Button>
            {/* The dashboard workbook carries the statement sheets of the same period. */}
            <ExportExcelButton
              hotelId={hotelId}
              hotelName={hotelName}
              range={range}
            />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {revenue &&
            (revenue.period.from === revenue.period.to ? (
              <>
                {revenue.period.from === today ? 'Hôm nay' : 'Ngày'}{' '}
                {formatDate(revenue.period.from)}, so với ngày trước{' '}
                {formatDate(revenue.previous.from)} ·{' '}
              </>
            ) : (
              <>
                Kỳ {formatDate(revenue.period.from)} –{' '}
                {formatDate(revenue.period.to)}, so với{' '}
                {formatDate(revenue.previous.from)} –{' '}
                {formatDate(revenue.previous.to)} ·{' '}
              </>
            ))}
          Giá đã gồm VAT
        </p>
      </div>

      {preset === 'custom' && (
        <CustomRangeFields
          value={custom}
          onChange={setCustom}
          today={today}
          error={rangeError}
        />
      )}

      {revenueQuery.error ? (
        <ErrorPanel
          error={revenueQuery.error}
          onRetry={() => void revenueQuery.refetch()}
        />
      ) : !revenue ? (
        rangeError ? null : (
          <RevenueSkeleton />
        )
      ) : (
        <div
          className={cn(
            'space-y-5',
            revenueQuery.isPlaceholderData && 'opacity-60 transition-opacity',
          )}
        >
          <Kpis revenue={revenue} />

          {/* Both cards of a row stretch to the taller one, so neither leaves a hole beside the other. */}
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
            <RevenueStatementTable revenue={revenue} />
            <SettlementPanel revenue={revenue} />
          </div>
          <div
            className={cn(
              'grid gap-5',
              hasFrontDesk(revenue) && 'xl:grid-cols-[minmax(0,1fr)_360px]',
            )}
          >
            <RecognitionTypePanel revenue={revenue} />
            <FrontDeskPanel revenue={revenue} />
          </div>

          {singleDay ? (
            <PartnerPanel className="flex items-start gap-3 p-5 text-sm">
              <CalendarDays
                size={18}
                className="mt-0.5 shrink-0 text-primary"
                aria-hidden
              />
              <p className="text-muted-foreground">
                <strong className="block text-foreground">
                  Kỳ chỉ có một ngày nên không vẽ biểu đồ
                </strong>
                Doanh thu chỉ được ghi nhận khi booking có kết quả (trả phòng,
                không đến, huỷ còn giữ phí), nên đầu ngày số liệu thường bằng 0.
                Các booking đã thanh toán mà chưa trả phòng nằm ở tab “Sắp ghi
                nhận” bên dưới. Chọn “7 ngày” để xem diễn biến.
              </p>
            </PartnerPanel>
          ) : (
            <PartnerPanel className="p-5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <h2 className="mr-auto font-bold text-primary">
                  Diễn biến theo thời gian
                </h2>
                <div
                  role="group"
                  aria-label="Chỉ số hiển thị"
                  className="flex flex-wrap gap-1.5"
                >
                  {(
                    Object.keys(revenueChartMetrics) as RevenueChartMetric[]
                  ).map((value) => (
                    <Button
                      key={value}
                      size="sm"
                      variant={chartMetric === value ? 'outline' : 'ghost'}
                      aria-pressed={chartMetric === value}
                      onClick={() => setChartMetric(value)}
                    >
                      {revenueChartMetrics[value].label}
                    </Button>
                  ))}
                </div>
                <span
                  aria-hidden
                  className="hidden h-5 w-px bg-border sm:block"
                />
                <div
                  role="group"
                  aria-label="Gộp theo"
                  className="flex gap-1.5"
                >
                  {STATS_GRANULARITIES.map((value) => (
                    <Button
                      key={value}
                      size="sm"
                      variant={
                        effectiveGranularity === value ? 'secondary' : 'ghost'
                      }
                      aria-pressed={effectiveGranularity === value}
                      disabled={!range || !fitsSeries(range, value)}
                      onClick={() => setGranularity(value)}
                    >
                      {granularityLabels[value]}
                    </Button>
                  ))}
                </div>
              </div>
              <RevenueChart revenue={revenue} metric={chartMetric} />
            </PartnerPanel>
          )}

          <p className="text-xs text-muted-foreground">
            Mỗi booking được ghi nhận một lần, trọn vẹn, vào ngày có kết quả:
            khi khách trả phòng, khi đánh dấu không đến, hoặc khi việc huỷ có
            hiệu lực mà khách sạn giữ lại phí. Vì vậy số này khác &quot;Doanh
            thu phòng&quot; ở Tổng quan (chia theo từng đêm lưu trú). Cập nhật
            lúc {formatDateTime(revenue.generatedAt)}.
          </p>
        </div>
      )}

      <RevenueLines
        hotelId={hotelId}
        range={range}
        onOpenBooking={setOpenBooking}
      />

      <BookingDetailDialog
        bookingId={openBooking}
        hotelId={hotelId}
        onOpenChange={(open) => !open && setOpenBooking(undefined)}
      />
    </section>
  );
}

function hasFrontDesk(revenue: HotelRevenue) {
  return (
    revenue.frontDesk.lateCheckoutFees.count > 0 ||
    revenue.frontDesk.addOns.count > 0
  );
}

function RevenueSkeleton() {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-28 w-full rounded-xl" />
        ))}
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Skeleton className="h-96 w-full rounded-xl" />
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    </div>
  );
}

function Kpi({
  label,
  value,
  metric,
  hint,
  primary,
}: {
  label: string;
  value: string;
  /** With a comparison to the previous period. */
  metric?: Metric;
  hint: string;
  primary?: boolean;
}) {
  return (
    <PartnerPanel className={cn('p-4', primary && 'ring-1 ring-primary/30')}>
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <strong
        title={value}
        className="mt-1 block truncate text-lg tabular-nums text-primary sm:text-xl"
      >
        {value}
      </strong>
      {metric?.previous != null && (
        <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <Delta metric={metric} />
          <span>Kỳ trước {formatMoney(metric.previous)}</span>
        </p>
      )}
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </PartnerPanel>
  );
}

function Kpis({ revenue }: { revenue: HotelRevenue }) {
  const { statement, upcoming, byRecognitionType } = revenue;
  const recognizedBookings = byRecognitionType.reduce(
    (sum, row) => sum + row.bookings,
    0,
  );

  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
      <Kpi
        primary
        label="Thực nhận"
        value={formatMoney(statement.netRevenue.value)}
        metric={statement.netRevenue}
        hint={`${formatNumber(recognizedBookings)} booking ghi nhận, sau giảm giá, hoàn tiền và hoa hồng nền tảng`}
      />
      <Kpi
        label="Tổng doanh thu"
        value={formatMoney(statement.grossRevenue.value)}
        metric={statement.grossRevenue}
        hint="Tiền phòng và dịch vụ đặt kèm, trước giảm giá"
      />
      <Kpi
        label="Hoa hồng nền tảng"
        value={formatMoney(statement.commission.value)}
        hint={`Tỷ lệ thực tế ${formatPercent(statement.effectiveCommissionRate.value)} trên số tiền khách sạn giữ lại (khách trả − đã hoàn)`}
      />
      <Kpi
        label="Sắp ghi nhận"
        value={formatMoney(upcoming.expectedNetRevenue)}
        hint={
          upcoming.refundPending.bookings > 0
            ? `${formatNumber(upcoming.bookings)} booking chưa trả phòng · ${formatNumber(upcoming.refundPending.bookings)} chờ duyệt hoàn tiền`
            : `${formatNumber(upcoming.bookings)} booking đã thanh toán, chưa trả phòng`
        }
      />
    </div>
  );
}
