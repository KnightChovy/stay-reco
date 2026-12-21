import Link from "next/link";
import { ArrowRight, Store } from "lucide-react";
import type { HotelRevenue, SettlementStatus } from "@stayreco/shared";
import { cn } from "@/lib/utils";
import { PartnerPanel } from "../components";
import { formatNumber } from "../dashboard/format";
import { formatDateTime, formatMoney } from "../lib/labels";
import { recognitionTypeLabels, settlementLabels } from "./revenue-labels";

/** Status fills of the proportion bar; each segment is also listed below with its label and amount. */
const settlementFill: Record<SettlementStatus, string> = {
  SETTLED: "bg-success",
  HOLDING: "bg-info",
  DISPUTE_HOLD: "bg-warning",
};

/**
 * Where the money of the bookings recognised in the period is now: on the available balance (can be withdrawn), still
 * held, or held by a dispute. The bar shows shares; the list carries the labels and amounts, so colour is never alone.
 */
export function SettlementPanel({ revenue }: { revenue: HotelRevenue }) {
  const { settlement } = revenue;
  const parts = (["SETTLED", "HOLDING", "DISPUTE_HOLD"] as const).map((status) => ({
    status,
    ...(status === "SETTLED" ? settlement.settled : status === "HOLDING" ? settlement.holding : settlement.disputeHold),
  }));
  const total = parts.reduce((sum, part) => sum + Math.max(part.amount, 0), 0);

  return (
    // Stretched to the statement's height beside it; the wallet link sits at the foot so the card has no hole.
    <PartnerPanel className="h-full gap-4! p-5">
      <div>
        <h2 className="font-bold text-primary">Tiền đã về ví chưa</h2>
        <p className="text-xs text-muted-foreground">Thực nhận của các booking ghi nhận trong kỳ</p>
      </div>

      {total > 0 ? (
        <div className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          {parts
            .filter((part) => part.amount > 0)
            .map((part) => (
              <span
                key={part.status}
                className={cn("h-full first:rounded-l-full last:rounded-r-full", settlementFill[part.status])}
                style={{ width: `${(part.amount / total) * 100}%` }}
              />
            ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Chưa có tiền nào được ghi nhận trong kỳ.</p>
      )}

      <dl className="space-y-3">
        {parts.map((part) => (
          <div key={part.status} className="flex items-start justify-between gap-3">
            <dt className="flex items-start gap-2">
              <span className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", settlementFill[part.status])} aria-hidden />
              <span>
                <span className="block text-sm font-semibold text-foreground">{settlementLabels[part.status].label}</span>
                <span className="block text-xs text-muted-foreground">
                  {part.status === "HOLDING" && settlement.holding.nextSettlementAt
                    ? `Đợt tiếp theo ${formatDateTime(settlement.holding.nextSettlementAt)}`
                    : settlementLabels[part.status].hint}
                </span>
              </span>
            </dt>
            <dd className="shrink-0 whitespace-nowrap text-right">
              <span className="block text-sm font-semibold tabular-nums text-foreground">{formatMoney(part.amount)}</span>
              <span className="block text-xs text-muted-foreground">{formatNumber(part.bookings)} booking</span>
            </dd>
          </div>
        ))}
        {settlement.nothingToSettle.bookings > 0 && (
          <p className="border-t border-border pt-3 text-xs text-muted-foreground">
            {formatNumber(settlement.nothingToSettle.bookings)} booking không còn tiền để quyết toán (đã hoàn hết do khiếu
            nại).
          </p>
        )}
      </dl>

      <Link
        href="/partner/wallet"
        className="mt-auto inline-flex min-h-10 items-center justify-between gap-2 border-t border-border pt-3 text-sm font-semibold text-primary hover:underline"
      >
        Xem số dư và rút tiền
        <ArrowRight size={14} aria-hidden />
      </Link>
    </PartnerPanel>
  );
}

/**
 * STAY, NO_SHOW and CANCELLATION_FEE side by side (full width under the statement): how many bookings each brought,
 * what the hotel nets from them, and their share of the period's net.
 */
export function RecognitionTypePanel({ revenue }: { revenue: HotelRevenue }) {
  const total = revenue.byRecognitionType.reduce((sum, row) => sum + Math.max(row.netRevenue, 0), 0);

  return (
    <PartnerPanel className="h-full gap-3! p-5">
      <h2 className="font-bold text-primary">Theo loại ghi nhận</h2>
      {/* Always four types: one row when the panel is wide, two rows of two otherwise, never three and an orphan.
          Sized on the panel, not the screen, because the front-desk panel can sit beside it. */}
      <div className="@container">
        <ul className="grid gap-3 @md:grid-cols-2 @3xl:grid-cols-4">
          {revenue.byRecognitionType.map((row) => (
            <li key={row.type} className="rounded-lg border border-border p-3">
              <span className="block text-sm font-semibold text-foreground">{recognitionTypeLabels[row.type].label}</span>
              <span className="mt-1 block text-lg font-bold tabular-nums text-primary">{formatMoney(row.netRevenue)}</span>
              <span className="block text-xs text-muted-foreground">
                {formatNumber(row.bookings)} booking
                {total > 0 && row.netRevenue > 0 ? ` · ${formatNumber((row.netRevenue / total) * 100)}% thực nhận` : ""}
              </span>
              <span className="mt-1 block text-xs text-muted-foreground">{recognitionTypeLabels[row.type].hint}</span>
            </li>
          ))}
        </ul>
      </div>
    </PartnerPanel>
  );
}

/** Money collected at the desk never goes through StayReco: shown apart, for reference, only when there is some. */
export function FrontDeskPanel({ revenue }: { revenue: HotelRevenue }) {
  const { lateCheckoutFees, addOns } = revenue.frontDesk;
  if (lateCheckoutFees.count === 0 && addOns.count === 0) return null;

  return (
    <PartnerPanel className="h-full gap-3! p-5">
      <h2 className="flex items-center gap-2 font-bold text-primary">
        <Store size={16} aria-hidden />
        Thu tại quầy
      </h2>
      <p className="text-xs text-muted-foreground">Ngoài StayReco, không tính vào thực nhận. Chỉ để đối chiếu với sổ quầy.</p>
      <dl className="space-y-2 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">Phí trả phòng muộn ({formatNumber(lateCheckoutFees.count)} booking)</dt>
          <dd className="font-semibold tabular-nums">{formatMoney(lateCheckoutFees.amount)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">Dịch vụ tại quầy ({formatNumber(addOns.count)} booking)</dt>
          <dd className="font-semibold tabular-nums">{formatMoney(addOns.amount)}</dd>
        </div>
      </dl>
    </PartnerPanel>
  );
}
