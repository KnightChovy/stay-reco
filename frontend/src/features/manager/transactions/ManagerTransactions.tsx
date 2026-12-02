"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, WalletCards, X } from "lucide-react";
import { COMMISSION_STATUSES, type CommissionRow, type CommissionStatus } from "@stayreco/shared";
import { TableCommon, TablePagination, type CommonTableColumn } from "@/components/common/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDebounce } from "@/hooks/use-debounce";
import { useCommissions } from "../api/manager-queries";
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

type StatusTab = "all" | CommissionStatus;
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
        description="Số dư ngân hàng có khớp các ví hay không, tiền khách chuyển qua SePay đang nằm ở đâu, và hoa hồng nền tảng thu từ từng booking."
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
  const [period, setPeriod] = useState<Period>("past30");
  const [tab, setTab] = useState<StatusTab>("all");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useUrlSearch(() => setPage(1));
  const debouncedSearch = useDebounce(search.trim());
  const range = periodRange(period);
  const query = useCommissions({
    ...range,
    page,
    pageSize: PAGE_SIZE,
    status: tab === "all" ? undefined : [tab],
    search: debouncedSearch || undefined,
  });
  const meta = query.data?.meta;

  const update = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value);
    setPage(1);
  };

  const columns: CommonTableColumn<CommissionRow>[] = [
    {
      id: "booking",
      header: "Booking",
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
    { id: "rate", header: "Tỉ lệ", align: "right", cell: (row) => `${percentFormat.format(row.rate)}%` },
    {
      id: "amount",
      header: "Hoa hồng nền tảng",
      align: "right",
      cell: (row) => <strong className="tabular-nums">{formatMoney(row.amount)}</strong>,
    },
    {
      id: "status",
      header: "Trạng thái",
      cell: (row) => (
        <div>
          <div className="flex items-center gap-1.5">
            <StatusBadge tone={commissionStatusLabels[row.status].tone}>{commissionStatusLabels[row.status].label}</StatusBadge>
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
        Hoa hồng nền tảng của từng booking theo ngày trả phòng: đã thu khi khách trả phòng, không đến, hoặc khi huỷ mà
        khách sạn còn giữ phí (tính trên khách trả − đã hoàn); dự kiến khi kỳ nghỉ đã xác nhận hoặc đang diễn ra. Tỉ lệ
        được chốt lúc khách đặt.
      </p>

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
            </TabsList>
          </Tabs>
        </div>

        <div className="flex flex-col gap-3 border-b px-5 py-4 lg:flex-row lg:items-center">
          <label className="relative block lg:w-80">
            <span className="sr-only">Tìm theo mã booking</span>
            <Search
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={search}
              onChange={(event) => update(setSearch)(event.target.value)}
              placeholder="Tìm theo mã booking (SR-…)"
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
          <div role="group" aria-label="Kỳ theo ngày trả phòng" className="flex flex-wrap gap-1.5 lg:ml-auto">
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
          <ExportReportButton report="commissions" range={range} />
        </div>

        <p className="border-b px-5 py-3 text-sm text-muted-foreground" aria-live="polite">
          {meta ? (
            <>
              <strong className="text-foreground">{meta.total}</strong> booking · trả phòng từ {formatShortDate(range.from)}{" "}
              đến {formatShortDate(range.to)}
            </>
          ) : (
            "Đang tải..."
          )}
        </p>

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
                    period === "next30"
                      ? "Chưa có hoa hồng nền tảng dự kiến trong 30 ngày tới"
                      : "Không có hoa hồng nền tảng nào trong kỳ"
                  }
                  description={
                    period === "next30"
                      ? "Hoa hồng nền tảng dự kiến là của các booking đã xác nhận có ngày trả phòng trong kỳ."
                      : "Hoa hồng nền tảng được tính khi khách trả phòng, không đến hoặc huỷ còn giữ phí. Thử chọn kỳ dài hơn."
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
