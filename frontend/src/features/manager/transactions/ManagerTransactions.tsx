"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, TriangleAlert, WalletCards, X } from "lucide-react";
import { COMMISSION_STATUSES, type CommissionRow, type CommissionStatus } from "@stayreco/shared";
import { TableCommon, TablePagination, type CommonTableColumn } from "@/components/common/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDebounce } from "@/hooks/use-debounce";
import {
  OVERDUE_LOOKBACK_DAYS,
  overdueCommissionRange,
  useCommissions,
  useOverdueCommissions,
  usePlatformRevenue,
} from "../api/manager-queries";
import { CashflowReport } from "../cashflow/ManagerCashflow";
import { ErrorPanel, ExportReportButton, ManagerPanel, ManagerTitle, StatusBadge, TableEmpty } from "../components";
import { addDays, formatShortDate, todayInVietnam } from "../lib/dates";
import { commissionStatusLabels, formatDateTime, formatMoney } from "../lib/labels";
import { useUrlSearch } from "../lib/use-url-search";

const PAGE_SIZE = 20;
const percentFormat = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });

type Period = "past30" | "month" | "next30" | "past90";

// MGR-08: same words and order as the other manager screens (30 ngày, 90 ngày, Tháng này); the forward-looking
// period for expected commissions comes last.
const periodLabels: Record<Period, string> = {
  past30: "30 ngày",
  past90: "90 ngày",
  month: "Tháng này",
  next30: "30 ngày tới",
};

function periodRange(period: Period) {
  const today = todayInVietnam();
  switch (period) {
    case "past30":
      return { from: addDays(today, -29), to: today };
    case "month":
      return { from: `${today.slice(0, 7)}-01`, to: today };
    case "next30":
      return { from: today, to: addDays(today, 29) };
    case "past90":
      return { from: addDays(today, -89), to: today };
  }
}

/** `overdue`: expected commissions whose planned check-out has passed (`?status=overdue`, from the dashboard queue). */
type StatusTab = "all" | CommissionStatus | "overdue";
type FinanceView = "commissions" | "cashflow";

/**
 * "Hoa hồng & đối soát": the cashflow / bank reconciliation (first, since a mismatch blocks payouts) and the platform
 * commission per booking, one page with two tabs (`?view=commissions`; `/manager/cashflow` redirects here). The
 * header search (`?search=`) lands on the commission tab, the only one with a search box.
 */
export default function ManagerTransactions() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const view: FinanceView =
    params.get("view") === "commissions" || (params.has("search") && params.get("view") !== "cashflow")
      ? "commissions"
      : "cashflow";

  function changeView(next: FinanceView) {
    router.replace(next === "commissions" ? `${pathname}?view=commissions` : pathname, { scroll: false });
  }

  return (
    <div className="space-y-6">
      <ManagerTitle
        title="Hoa hồng & đối soát"
        description="Số dư ngân hàng có khớp các ví hay không, tiền khách chuyển qua SePay đang nằm ở đâu, và hoa hồng thu từ từng đơn."
      />

      <Tabs value={view} onValueChange={(value) => changeView(value as FinanceView)}>
        <TabsList>
          <TabsTrigger value="cashflow">Dòng tiền & đối soát</TabsTrigger>
          <TabsTrigger value="commissions">Hoa hồng nền tảng</TabsTrigger>
        </TabsList>
      </Tabs>

      {view === "cashflow" ? <CashflowReport /> : <CommissionList />}
    </div>
  );
}

function CommissionList() {
  const params = useSearchParams();
  const today = todayInVietnam();
  const [period, setPeriod] = useState<Period>("past30");
  const [tab, setTab] = useState<StatusTab>(() => (params.get("status") === "overdue" ? "overdue" : "all"));
  const [page, setPage] = useState(1);
  const [search, setSearch] = useUrlSearch(() => setPage(1));
  const debouncedSearch = useDebounce(search.trim());
  const overdue = tab === "overdue";
  const range = overdue ? overdueCommissionRange(today) : periodRange(period);
  const query = useCommissions({
    ...range,
    page,
    pageSize: PAGE_SIZE,
    status: tab === "all" ? undefined : [overdue ? "EXPECTED" : tab],
    search: debouncedSearch || undefined,
  });
  const meta = query.data?.meta;
  const overdueSummary = useOverdueCommissions();
  // The list has no totals of its own; the commission charged in the same days is the revenue report's figure (both
  // count a charged commission on the day it was charged), so the "Đã thu" total needs no adding up page by page.
  const charged = usePlatformRevenue(range);
  const chargedTotal = tab === "all" || tab === "CHARGED" ? charged.data?.totals.commission.value : undefined;

  const update = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value);
    setPage(1);
  };

  const columns: CommonTableColumn<CommissionRow>[] = [
    {
      id: "booking",
      header: "Đơn",
      cell: (row) => (
        <div>
          <span className="block font-mono font-semibold text-primary">{row.booking.code}</span>
          <span className="text-xs text-muted-foreground">{row.hotel.name}</span>
        </div>
      ),
    },
    { id: "checkout", header: "Trả phòng", cell: (row) => formatShortDate(row.checkOutDate) },
    { id: "total", header: "Khách trả", align: "right", cell: (row) => formatMoney(row.total) },
    {
      id: "refunded",
      header: "Đã hoàn",
      align: "right",
      // A cancellation's commission is on what the hotel kept, so its refund explains the amount; elsewhere it is "—".
      cell: (row) =>
        row.refunded > 0 ? (
          <span className="tabular-nums text-muted-foreground">−{formatMoney(row.refunded)}</span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    { id: "rate", header: "Tỷ lệ", align: "right", cell: (row) => `${percentFormat.format(row.rate)}%` },
    {
      id: "amount",
      header: "Hoa hồng",
      align: "right",
      cell: (row) => <strong className="tabular-nums">{formatMoney(row.amount)}</strong>,
    },
    {
      id: "status",
      header: "Trạng thái",
      cell: (row) => (
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            {row.status === "EXPECTED" && row.checkOutDate < today ? (
              <StatusBadge tone="danger" className="whitespace-nowrap">
                Quá ngày trả phòng – chưa chốt
              </StatusBadge>
            ) : (
              <StatusBadge tone={commissionStatusLabels[row.status].tone}>{commissionStatusLabels[row.status].label}</StatusBadge>
            )}
            {row.booking.status === "CANCELLED" && (
              <StatusBadge tone="info" className="whitespace-nowrap">
                Phí huỷ
              </StatusBadge>
            )}
          </div>
          {row.chargedAt && <span className="mt-1 block text-xs text-muted-foreground">{formatDateTime(row.chargedAt)}</span>}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Hoa hồng của từng đơn, theo ngày tính hoa hồng. Hoa hồng “Đã thu” khi khách trả phòng, không đến, hoặc khi huỷ mà
        khách sạn còn giữ phí (tính trên số khách trả trừ số đã hoàn). Hoa hồng “Dự kiến” khi đơn đã xác nhận hoặc khách
        đang ở. Tỷ lệ được chốt lúc khách đặt.
      </p>

      {overdueSummary.count > 0 && !overdue && (
        <div className="flex flex-col gap-2 rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger sm:flex-row sm:items-center">
          <TriangleAlert className="size-4 shrink-0" aria-hidden />
          <p className="flex-1">
            <strong>
              {overdueSummary.count} đơn đã qua ngày trả phòng nhưng hoa hồng vẫn “Dự kiến”
            </strong>{" "}
            ({overdueSummary.complete ? "" : "ít nhất "}
            {formatMoney(overdueSummary.amount)}). Khách sạn chưa bấm trả phòng hoặc chưa báo khách không đến, nên StayReco
            chưa thu được hoa hồng.
          </p>
          <Button size="sm" variant="outline" onClick={() => update(setTab)("overdue")}>
            Xem các đơn này
          </Button>
        </div>
      )}

      <ManagerPanel className="overflow-hidden p-0">
        <div className="border-b px-5 pt-4">
          <Tabs value={tab} onValueChange={(value) => update(setTab)(value as StatusTab)}>
            <TabsList variant="line">
              <TabsTrigger value="all">Tất cả</TabsTrigger>
              {COMMISSION_STATUSES.map((status) => (
                <TabsTrigger key={status} value={status}>
                  {commissionStatusLabels[status].label}
                </TabsTrigger>
              ))}
              <TabsTrigger value="overdue">
                Quá ngày, chưa chốt
                {overdueSummary.count > 0 && (
                  <span className="ml-1 rounded-full bg-danger-soft px-1.5 text-xs font-bold text-danger tabular-nums">
                    {overdueSummary.count}
                  </span>
                )}
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        <div className="flex flex-col gap-3 border-b px-5 py-4 lg:flex-row lg:items-center">
          <label className="relative block lg:w-80">
            <span className="sr-only">Tìm theo mã đơn</span>
            <Search
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={search}
              onChange={(event) => update(setSearch)(event.target.value)}
              placeholder="Tìm theo mã đơn (SR-…)"
              className="h-10 pl-9"
              maxLength={50}
            />
          </label>
          {debouncedSearch && (
            <Button type="button" variant="ghost" size="sm" onClick={() => update(setSearch)("")}>
              <X />
              Xoá tìm kiếm
            </Button>
          )}
          {overdue ? (
            <p className="text-xs text-muted-foreground lg:ml-auto">
              Ngày trả phòng trong {OVERDUE_LOOKBACK_DAYS} ngày qua, đến hết hôm qua
            </p>
          ) : (
            <div role="group" aria-label="Kỳ theo ngày tính hoa hồng" className="flex flex-wrap gap-1.5 lg:ml-auto">
              {(Object.keys(periodLabels) as Period[]).map((value) => (
                <Button
                  key={value}
                  size="sm"
                  variant={period === value ? "default" : "outline"}
                  aria-pressed={period === value}
                  onClick={() => update(setPeriod)(value)}
                >
                  {periodLabels[value]}
                </Button>
              ))}
            </div>
          )}
          <ExportReportButton report="commissions" range={range} />
        </div>

        {/* The total line: how many bookings, and the money they add up to where the API gives it. */}
        <div
          className="flex flex-wrap items-baseline gap-x-6 gap-y-1 border-b px-5 py-3 text-sm text-muted-foreground"
          aria-live="polite"
        >
          {meta ? (
            <span>
              <strong className="text-foreground">{meta.total}</strong> đơn · từ {formatShortDate(range.from)} đến{" "}
              {formatShortDate(range.to)}
            </span>
          ) : (
            <span>Đang tải...</span>
          )}
          {!debouncedSearch && chargedTotal != null && (
            <span>
              Tổng đã thu: <strong className="tabular-nums text-foreground">{formatMoney(chargedTotal)}</strong>
            </span>
          )}
          {overdue && overdueSummary.count > 0 && (
            <span>
              Tổng hoa hồng chưa chốt: {overdueSummary.complete ? "" : "ít nhất "}
              <strong className="tabular-nums text-danger">{formatMoney(overdueSummary.amount)}</strong>
            </span>
          )}
        </div>
        {overdue && (
          <p className="border-b bg-muted/40 px-5 py-2.5 text-xs text-muted-foreground">
            Các đơn này đã qua ngày trả phòng nhưng khách sạn chưa bấm trả phòng (hoặc chưa báo khách không đến). Nhắc khách
            sạn chốt đơn để StayReco thu hoa hồng và tiền của khách sạn được chuyển sang Khả dụng.
          </p>
        )}

        {query.error ? (
          <div className="p-5">
            <ErrorPanel error={query.error} onRetry={() => void query.refetch()} />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <TableCommon
              data={query.data?.commissions ?? []}
              columns={columns}
              getRowId={(row) => row.booking.id}
              isLoading={query.isLoading}
              empty={
                <TableEmpty
                  icon={WalletCards}
                  title={
                    overdue
                      ? "Không có đơn nào quá ngày trả phòng mà chưa chốt"
                      : period === "next30"
                        ? "Chưa có hoa hồng dự kiến trong 30 ngày tới"
                        : "Không có hoa hồng nào trong kỳ"
                  }
                  description={
                    overdue
                      ? "Mọi đơn đã qua ngày trả phòng đều đã được khách sạn chốt."
                      : period === "next30"
                        ? "Hoa hồng dự kiến là của các đơn đã xác nhận có ngày trả phòng trong kỳ."
                        : "Hoa hồng được tính khi khách trả phòng, không đến hoặc huỷ còn giữ phí. Thử chọn kỳ dài hơn."
                  }
                  onClearFilters={debouncedSearch ? () => update(setSearch)("") : undefined}
                />
              }
              className="rounded-none border-0"
              tableClassName="min-w-[880px]"
            />
          </div>
        )}
        {meta && meta.total > 0 && (
          <TablePagination page={meta.page} pageSize={meta.pageSize} total={meta.total} onPageChange={setPage} />
        )}
      </ManagerPanel>
    </div>
  );
}
