import { CircleCheck, TriangleAlert } from "lucide-react";
import type { HotelRevenue, Metric } from "@stayreco/shared";
import { cn } from "@/lib/utils";
import { PartnerPanel } from "../components";
import { Delta, formatPercent } from "../dashboard/format";
import { formatMoney } from "../lib/labels";

type Row = {
  label: string;
  metric: Metric;
  /** `minus`: a deduction (sent as a positive amount, shown with −). `total`: a subtotal line. */
  kind: "plus" | "minus" | "total";
  note?: string;
  good?: "up" | "down";
  /** Hidden when it is 0 in both periods, so a hotel without points or add-ons reads a short statement. */
  optional?: boolean;
};

function amount(value: number | null, kind: Row["kind"]) {
  if (value == null) return "—";
  if (kind === "minus" && value > 0) return `−${formatMoney(value)}`;
  return formatMoney(value);
}

/**
 * The statement of the period, top to bottom: what guests paid for, what came off, what the hotel nets. Every figure is
 * the backend's; the rows only arrange them (the client never recomputes one).
 */
export function RevenueStatementTable({ revenue }: { revenue: HotelRevenue }) {
  const { statement, reconciliation } = revenue;
  const rate = formatPercent(statement.effectiveCommissionRate.value);
  const rows: Row[] = [
    { label: "Tiền phòng", metric: statement.roomRevenue, kind: "plus" },
    { label: "Dịch vụ đặt kèm", metric: statement.addOnRevenue, kind: "plus", optional: true, note: "Trả trước cùng tiền phòng" },
    { label: "Doanh thu gộp", metric: statement.grossRevenue, kind: "total" },
    { label: "Giảm giá của khách sạn", metric: statement.hotelDiscount, kind: "minus", good: "down", optional: true, note: "Chiến dịch và voucher của khách sạn" },
    {
      label: "Giảm giá StayReco tài trợ",
      metric: statement.platformDiscount,
      kind: "minus",
      optional: true,
      note: "StayReco bù lại qua hoa hồng nền tảng, không làm giảm thực nhận",
    },
    { label: "Điểm StayMiles khách dùng", metric: statement.pointsRedeemed, kind: "minus", good: "down", optional: true },
    { label: "Khách đã trả", metric: statement.amountPaid, kind: "total" },
    { label: "Hoàn tiền cho khách", metric: statement.refunded, kind: "minus", good: "down" },
    { label: `Hoa hồng nền tảng${statement.effectiveCommissionRate.value != null ? ` (${rate})` : ""}`, metric: statement.commission, kind: "minus" },
    {
      label: "Điều chỉnh kỳ trước",
      metric: statement.adjustments,
      kind: "plus",
      optional: true,
      note: "Hoàn tiền do khiếu nại cho booking đã ghi nhận ở kỳ trước",
    },
    { label: "Thực nhận", metric: statement.netRevenue, kind: "total" },
  ];
  const shown = rows.filter((row) => !row.optional || row.metric.value || row.metric.previous);
  const matched = reconciliation.difference === 0;

  return (
    <PartnerPanel className="h-full overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-4">
        <h2 className="font-bold text-primary">Từ doanh thu đến thực nhận</h2>
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
            matched ? "bg-success-soft text-success" : "bg-danger-soft text-danger",
          )}
        >
          {matched ? <CircleCheck size={14} aria-hidden /> : <TriangleAlert size={14} aria-hidden />}
          {matched ? "Khớp với sổ ví" : `Lệch ${formatMoney(reconciliation.difference)} so với sổ ví`}
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="sr-table-statement w-full text-sm">
          <caption className="sr-only">Sao kê doanh thu của kỳ, so với kỳ trước</caption>
          <thead>
            <tr className="text-left text-muted-foreground">
              <th scope="col" className="font-semibold">Khoản</th>
              <th scope="col" className="text-right font-semibold">Kỳ này</th>
              <th scope="col" className="hidden text-right font-semibold sm:table-cell">Kỳ trước</th>
              <th scope="col" className="text-right font-semibold">Thay đổi</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => {
              const isNet = row.label === "Thực nhận";
              return (
                <tr
                  key={row.label}
                  className={cn(
                    "border-t border-border",
                    row.kind === "total" && "bg-muted/40",
                    isNet && "bg-primary/5",
                  )}
                >
                  <th scope="row" className={cn("text-left", row.kind === "total" ? "font-bold text-foreground" : "font-normal text-foreground")}>
                    {row.label}
                    {row.note && <span className="block text-xs font-normal text-muted-foreground">{row.note}</span>}
                  </th>
                  <td
                    className={cn(
                      "text-right tabular-nums",
                      row.kind === "total" && "font-bold",
                      isNet && "text-base text-primary",
                      row.kind === "minus" && row.metric.value ? "text-foreground" : undefined,
                    )}
                  >
                    {amount(row.metric.value, row.kind)}
                  </td>
                  <td className="hidden text-right tabular-nums text-muted-foreground sm:table-cell">
                    {amount(row.metric.previous, row.kind)}
                  </td>
                  <td className="text-right">
                    {row.label.startsWith("Hoa hồng") ? (
                      // Commission follows revenue: its change is not good or bad by itself, so it is not coloured.
                      <span className="text-xs text-muted-foreground">
                        {row.metric.deltaPercent == null ? "" : `${row.metric.deltaPercent > 0 ? "+" : ""}${row.metric.deltaPercent.toLocaleString("vi-VN")}%`}
                      </span>
                    ) : (
                      <Delta metric={row.metric} good={row.good} />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!matched && (
        <p role="alert" className="border-t bg-danger-soft px-5 py-3 text-sm text-danger">
          Sao kê không khớp với sổ ví. Đây là lỗi phía hệ thống, không phải sai sót của khách sạn: hãy báo bộ phận hỗ trợ
          StayReco kèm kỳ đang xem.
        </p>
      )}
    </PartnerPanel>
  );
}
