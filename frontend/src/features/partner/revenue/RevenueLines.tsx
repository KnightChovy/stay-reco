"use client";

import { useState } from "react";
import { ReceiptText, Search } from "lucide-react";
import {
  REVENUE_LINE_TYPES,
  SETTLEMENT_STATUSES,
  type RevenueLine,
  type RevenueLineSort,
  type RevenueLineType,
  type RevenueScope,
  type RevenueTotals,
  type SettlementStatus,
} from "@stayreco/shared";
import { TableCommon, TablePagination, type CommonTableColumn } from "@/components/common/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useDebounce } from "@/hooks/use-debounce";
import { cn } from "@/lib/utils";
import type { RevenueLineParams } from "@/services/partner.service";
import { useRevenueLines } from "../api/partner-queries";
import { EmptyPanel, ErrorPanel, FormField, PartnerPanel, StatusBadge, type PeriodRange } from "../components";
import { formatNumber, formatShortDate } from "../dashboard/format";
import { bookingStatusLabels, formatDate, formatDateTime, formatMoney } from "../lib/labels";
import { recognitionTypeLabels, scopeLabels, settlementLabels } from "./revenue-labels";

const PAGE_SIZE = 20;

const sortLabels: Record<RevenueScope, Record<RevenueLineSort, string>> = {
  RECOGNIZED: {
    "recognizedOn-desc": "Ghi nhận gần nhất",
    "netRevenue-desc": "Thực nhận cao nhất",
    "amountPaid-desc": "Khách trả cao nhất",
  },
  UPCOMING: {
    "recognizedOn-desc": "Trả phòng sớm nhất",
    "netRevenue-desc": "Thực nhận dự kiến cao nhất",
    "amountPaid-desc": "Khách trả cao nhất",
  },
};

function stayLabel(line: RevenueLine) {
  return `${formatShortDate(line.checkInDate)} – ${formatDate(line.checkOutDate)}`;
}

function signedMoney(value: number) {
  return value > 0 ? `−${formatMoney(value)}` : "—";
}

/**
 * The statement booking by booking: the lines of the period (by recognition date) or the paid stays still to be
 * recognised. `meta.totals` sums every line the filters match, so the strip above the table is the filtered statement.
 */
export function RevenueLines({
  hotelId,
  range,
  onOpenBooking,
}: {
  hotelId: string;
  range: PeriodRange | undefined;
  onOpenBooking: (bookingId: string) => void;
}) {
  const [scope, setScope] = useState<RevenueScope>("RECOGNIZED");
  const [type, setType] = useState<RevenueLineType | "">("");
  const [settlement, setSettlement] = useState<SettlementStatus | "">("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<RevenueLineSort>("recognizedOn-desc");
  const [page, setPage] = useState(1);
  const debouncedSearch = useDebounce(search.trim());
  const recognized = scope === "RECOGNIZED";
  const filtered = !!debouncedSearch || (recognized && (!!type || !!settlement));

  // The upcoming stays do not depend on the period; the recognised lines wait for a valid one.
  const params: RevenueLineParams | undefined =
    recognized && !range
      ? undefined
      : {
          scope,
          ...(recognized ? { from: range!.from, to: range!.to } : {}),
          recognitionType: recognized && type ? [type] : undefined,
          settlement: recognized && settlement ? [settlement] : undefined,
          search: debouncedSearch || undefined,
          sort,
          page,
          pageSize: PAGE_SIZE,
        };
  const query = useRevenueLines(hotelId, params);
  const lines = query.data?.lines ?? [];
  const meta = query.data?.meta;

  function update(apply: () => void) {
    apply();
    setPage(1);
  }

  function clearFilters() {
    update(() => {
      setType("");
      setSettlement("");
      setSearch("");
    });
  }

  const columns: CommonTableColumn<RevenueLine>[] = [
    {
      id: "booking",
      header: "Booking",
      cell: (line) => (
        <div>
          <button
            type="button"
            className="font-semibold text-primary hover:underline"
            onClick={(event) => {
              event.stopPropagation();
              onOpenBooking(line.booking.id);
            }}
          >
            {line.booking.code}
          </button>
          <span className="block text-xs text-muted-foreground">{line.guestName}</span>
        </div>
      ),
    },
    {
      id: "stay",
      header: "Lưu trú",
      cell: (line) => (
        <div>
          <span className="whitespace-nowrap">{stayLabel(line)}</span>
          <span className="block text-xs text-muted-foreground">{line.roomTypes.join(", ")}</span>
        </div>
      ),
    },
    recognized
      ? {
          id: "recognized",
          header: "Ghi nhận",
          cell: (line) =>
            line.recognitionType ? (
              <div className="space-y-1">
                <StatusBadge tone={recognitionTypeLabels[line.recognitionType].tone}>
                  {recognitionTypeLabels[line.recognitionType].label}
                </StatusBadge>
                <span className="block text-xs text-muted-foreground">
                  {line.adjusts
                    ? `Cho ghi nhận ${formatDate(line.adjusts.recognizedOn)}`
                    : line.recognizedOn
                      ? formatDate(line.recognizedOn)
                      : ""}
                </span>
              </div>
            ) : null,
        }
      : {
          id: "status",
          header: "Trạng thái",
          cell: (line) => (
            <StatusBadge tone={bookingStatusLabels[line.booking.status].tone}>
              {bookingStatusLabels[line.booking.status].label}
            </StatusBadge>
          ),
        },
    {
      id: "paid",
      header: "Khách trả",
      align: "right",
      cell: (line) => {
        const discounts = line.hotelDiscount + line.platformDiscount + line.pointsRedeemed;
        return (
          <div>
            <span className="tabular-nums">{formatMoney(line.amountPaid)}</span>
            {discounts > 0 && (
              <span className="block text-xs text-muted-foreground">Đã giảm {formatMoney(discounts)}</span>
            )}
          </div>
        );
      },
    },
    { id: "refunded", header: "Hoàn", align: "right", cell: (line) => <span className="tabular-nums">{signedMoney(line.refunded)}</span> },
    {
      id: "commission",
      header: recognized ? "Hoa hồng nền tảng" : "Hoa hồng nền tảng dự kiến",
      align: "right",
      cell: (line) => (
        <div>
          <span className="tabular-nums">{signedMoney(line.commission)}</span>
          {line.commission > 0 && (
            <span className="block text-xs text-muted-foreground">{line.commissionRate.toLocaleString("vi-VN")}%</span>
          )}
        </div>
      ),
    },
    {
      id: "net",
      header: recognized ? "Thực nhận" : "Thực nhận dự kiến",
      align: "right",
      cell: (line) => (
        <strong className={cn("tabular-nums", line.netRevenue < 0 ? "text-danger" : "text-primary")}>
          {formatMoney(line.netRevenue)}
        </strong>
      ),
    },
    ...(recognized
      ? [
          {
            id: "settlement",
            header: "Tiền",
            cell: (line: RevenueLine) =>
              line.settlement ? (
                <div className="space-y-1">
                  <StatusBadge tone={settlementLabels[line.settlement.status].tone}>
                    {settlementLabels[line.settlement.status].label}
                  </StatusBadge>
                  <span className="block text-xs text-muted-foreground">
                    {line.settlement.status === "SETTLED" && line.settlement.settledAt
                      ? formatDateTime(line.settlement.settledAt)
                      : line.settlement.status === "HOLDING" && line.settlement.expectedSettledAt
                        ? `Dự kiến ${formatDateTime(line.settlement.expectedSettledAt)}`
                        : ""}
                  </span>
                </div>
              ) : (
                <span className="text-muted-foreground">—</span>
              ),
          } satisfies CommonTableColumn<RevenueLine>,
        ]
      : []),
  ];

  return (
    <PartnerPanel className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
        <div>
          <h2 id="revenue-lines" className="font-bold text-primary">
            Sao kê từng booking
          </h2>
          <p className="text-xs text-muted-foreground">
            {recognized
              ? "Booking được ghi nhận trong kỳ đang xem, kèm điều chỉnh do khiếu nại."
              : "Booking đã thanh toán nhưng chưa trả phòng: số dự kiến, không phụ thuộc kỳ đang xem."}
          </p>
        </div>
        <div role="tablist" aria-label="Phạm vi sao kê" className="flex gap-1 rounded-lg bg-muted p-1">
          {(["RECOGNIZED", "UPCOMING"] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={scope === value}
              onClick={() => update(() => setScope(value))}
              className={cn(
                "h-9 rounded-md px-3 text-sm font-semibold text-muted-foreground transition-colors",
                scope === value && "bg-card text-foreground shadow-sm",
              )}
            >
              {scopeLabels[value]}
            </button>
          ))}
        </div>
      </div>

      <div className={cn("grid gap-3 border-b px-5 py-4 sm:grid-cols-2", recognized ? "lg:grid-cols-4" : "lg:grid-cols-2")}>
        <FormField label="Tìm booking">
          <span className="relative">
            <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => update(() => setSearch(event.target.value))}
              placeholder="Mã booking, tên hoặc SĐT khách"
              className="pl-8"
              maxLength={100}
            />
          </span>
        </FormField>
        {recognized && (
          <FormField label="Loại ghi nhận">
            <NativeSelect
              value={type}
              onChange={(event) => update(() => setType(event.target.value as RevenueLineType | ""))}
              className="w-full"
            >
              <NativeSelectOption value="">Tất cả</NativeSelectOption>
              {REVENUE_LINE_TYPES.map((value) => (
                <NativeSelectOption key={value} value={value}>
                  {recognitionTypeLabels[value].label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FormField>
        )}
        {recognized && (
          <FormField label="Trạng thái tiền">
            <NativeSelect
              value={settlement}
              onChange={(event) => update(() => setSettlement(event.target.value as SettlementStatus | ""))}
              className="w-full"
            >
              <NativeSelectOption value="">Tất cả</NativeSelectOption>
              {SETTLEMENT_STATUSES.map((value) => (
                <NativeSelectOption key={value} value={value}>
                  {settlementLabels[value].label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FormField>
        )}
        <FormField label="Sắp xếp">
          <NativeSelect
            value={sort}
            onChange={(event) => update(() => setSort(event.target.value as RevenueLineSort))}
            className="w-full"
          >
            {(Object.keys(sortLabels[scope]) as RevenueLineSort[]).map((value) => (
              <NativeSelectOption key={value} value={value}>
                {sortLabels[scope][value]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </FormField>
      </div>

      {meta && meta.totals.lines > 0 && <TotalsStrip totals={meta.totals} recognized={recognized} filtered={filtered} />}

      {query.error ? (
        <div className="p-5">
          <ErrorPanel error={query.error} onRetry={() => void query.refetch()} />
        </div>
      ) : (
        <div className={cn("overflow-x-auto", query.isFetching && !query.isLoading && "opacity-60 transition-opacity")}>
          <TableCommon
            data={lines}
            columns={columns}
            getRowId={(line, index) => `${line.booking.id}-${line.recognitionType ?? "upcoming"}-${index}`}
            onRowClick={(line) => onOpenBooking(line.booking.id)}
            isLoading={query.isLoading || !params}
            className="rounded-none border-0"
            tableClassName="min-w-[960px]"
            empty={
              <div className="p-5">
                <EmptyPanel
                  icon={ReceiptText}
                  title={
                    filtered
                      ? "Không có booking nào khớp bộ lọc"
                      : recognized
                        ? "Chưa có booking nào được ghi nhận trong kỳ"
                        : "Không có booking nào sắp ghi nhận"
                  }
                  description={
                    filtered
                      ? "Thử bỏ bớt điều kiện lọc hoặc chọn kỳ khác."
                      : recognized
                        ? "Doanh thu được ghi nhận khi khách trả phòng, khi khách không đến, hoặc khi khách huỷ mà khách sạn giữ lại phí."
                        : "Các booking đã thanh toán và chưa trả phòng sẽ hiện ở đây."
                  }
                  action={
                    filtered ? (
                      <Button variant="outline" size="sm" onClick={clearFilters}>
                        Xoá bộ lọc
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            }
          />
        </div>
      )}
      {meta && meta.total > meta.pageSize && (
        <TablePagination page={meta.page} pageSize={meta.pageSize} total={meta.total} onPageChange={setPage} />
      )}
    </PartnerPanel>
  );
}

/** The filtered statement in one line: what the table's every page adds up to. */
function TotalsStrip({ totals, recognized, filtered }: { totals: RevenueTotals; recognized: boolean; filtered: boolean }) {
  const items: [string, string][] = [
    ["Khách trả", formatMoney(totals.amountPaid)],
    ["Hoàn", signedMoney(totals.refunded)],
    [recognized ? "Hoa hồng nền tảng" : "Hoa hồng nền tảng dự kiến", signedMoney(totals.commission)],
  ];
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b bg-muted/40 px-5 py-3 text-sm">
      <span className="font-semibold text-foreground">
        {formatNumber(totals.lines)} dòng{filtered ? " khớp bộ lọc" : ""}
      </span>
      {items.map(([label, value]) => (
        <span key={label} className="text-muted-foreground">
          {label} <span className="font-semibold tabular-nums text-foreground">{value}</span>
        </span>
      ))}
      <span className="ml-auto text-muted-foreground">
        {recognized ? "Thực nhận" : "Thực nhận dự kiến"}{" "}
        <strong className="tabular-nums text-primary">{formatMoney(totals.netRevenue)}</strong>
      </span>
    </div>
  );
}
