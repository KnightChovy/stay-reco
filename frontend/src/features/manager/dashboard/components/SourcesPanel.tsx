import { Bot, Headset } from "lucide-react";
import type { BookingSource, PlatformOverview } from "@stayreco/shared";
import { ManagerPanel } from "../../components";
import { formatMoney } from "../../lib/labels";
import { Change, formatCount, formatRate } from "./OverviewKpis";

/**
 * Categorical slots for the three sources, in the fixed order of `BOOKING_SOURCES` (never cycled). The theme's chart
 * tokens fail the chroma floor (they read grey), so this chart carries its own validated trio: same hues, more chroma.
 * `validate_palette.js "#3d5cba,#c5862a,#23896a" --mode light`: all checks pass, worst adjacent CVD ΔE 9.6.
 */
const sourceColors: Record<BookingSource, string> = {
  AI_RECOMMENDATION: "#3d5cba",
  PROMOTION: "#c5862a",
  DIRECT: "#23896a",
};

const sourceLabels: Record<BookingSource, { label: string; hint: string }> = {
  AI_RECOMMENDATION: { label: "Gợi ý AI", hint: "Khách đặt từ danh sách gợi ý" },
  PROMOTION: { label: "Khuyến mãi", hint: "Có dùng chiến dịch hoặc voucher" },
  DIRECT: { label: "Tự tìm và đặt", hint: "Không qua gợi ý hay khuyến mãi" },
};

/**
 * Where the bookings paid in the period came from, and what the AI assistant brought: StayReco's own levers.
 * A segmented bar for the shares (2px surface gaps), and the legend with each value, so colour is never alone.
 */
export function SourcesPanel({ overview }: { overview: PlatformOverview }) {
  const { bySource, assistant } = overview;
  const total = bySource.reduce((sum, row) => sum + row.bookings, 0);

  return (
    <ManagerPanel className="flex h-full flex-col gap-4 p-5">
      <div>
        <h2 className="font-bold text-primary">Nguồn booking & trợ lý AI</h2>
        <p className="text-xs text-muted-foreground">Booking đã thanh toán trong kỳ theo nguồn</p>
      </div>

      {total > 0 ? (
        <div className="flex h-3 gap-0.5 overflow-hidden rounded-full" role="img" aria-label="Tỷ lệ booking theo nguồn, chi tiết ở danh sách bên dưới">
          {bySource
            .filter((row) => row.bookings > 0)
            .map((row) => (
              <span
                key={row.source}
                className="h-full first:rounded-l-full last:rounded-r-full"
                style={{ width: `${(row.bookings / total) * 100}%`, backgroundColor: sourceColors[row.source] }}
              />
            ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Chưa có booking nào trong kỳ.</p>
      )}

      <ul className="space-y-2.5">
        {bySource.map((row) => (
          <li key={row.source} className="flex items-start justify-between gap-3">
            <span className="flex items-start gap-2">
              <span className="mt-1.5 size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: sourceColors[row.source] }} aria-hidden />
              <span>
                <span className="block text-sm font-semibold text-foreground">{sourceLabels[row.source].label}</span>
                <span className="block text-xs text-muted-foreground">{sourceLabels[row.source].hint}</span>
              </span>
            </span>
            <span className="shrink-0 text-right">
              <span className="block text-sm font-semibold tabular-nums text-foreground">
                {formatCount(row.bookings)} · {formatRate(row.sharePercent)}
              </span>
              <span className="block text-xs text-muted-foreground">{formatMoney(row.gmv)}</span>
            </span>
          </li>
        ))}
      </ul>

      {/* Side by side when the card is wide; stacked in the three-column row (xl), where half a card is too narrow. */}
      <div className="mt-auto grid gap-3 border-t border-border pt-4 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
        <div className="flex items-start gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-info-soft text-info">
            <Bot size={16} aria-hidden />
          </span>
          <span>
            <span className="block text-xs font-semibold text-muted-foreground">Chốt qua trợ lý AI</span>
            <span className="flex items-baseline gap-2">
              <strong className="text-base tabular-nums text-foreground">{formatCount(assistant.bookings.value)}</strong>
              <Change metric={assistant.bookings} />
            </span>
            <span className="block text-xs text-muted-foreground">booking</span>
          </span>
        </div>
        <div className="flex items-start gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
            <Headset size={16} aria-hidden />
          </span>
          <span>
            <span className="block text-xs font-semibold text-muted-foreground">Chuyển cho nhân viên</span>
            <span className="flex items-baseline gap-2">
              <strong className="text-base tabular-nums text-foreground">{formatCount(assistant.handoffs.value)}</strong>
              <Change metric={assistant.handoffs} good="down" />
            </span>
            <span className="block text-xs text-muted-foreground">cuộc hội thoại AI chưa tự xử lý được</span>
          </span>
        </div>
      </div>
    </ManagerPanel>
  );
}
