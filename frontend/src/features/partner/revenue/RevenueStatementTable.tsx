import { CircleCheck, TriangleAlert } from 'lucide-react';
import type { HotelRevenue, Metric } from '@stayreco/shared';
import { cn } from '@/lib/utils';
import { PartnerPanel } from '../components';
import { Delta, formatPercent } from '../dashboard/format';
import { formatMoney } from '../lib/labels';

type Row = {
  label: string;
  metric: Metric;
  /** `minus`: a deduction (sent as a positive amount, shown with −). `total`: a subtotal line. */
  kind: 'plus' | 'minus' | 'total';
  note?: string;
  good?: 'up' | 'down';
  /** Hidden when it is 0 in both periods, so a hotel without points or add-ons reads a short statement. */
  optional?: boolean;
  /** The last line, what the hotel nets: always shown and highlighted. */
  isNet?: boolean;
};

/**
 * One sign style for the whole statement: a deduction always reads −X whichever sign the API sends it with (refunds
 * come positive, commission negative), and any other negative amount uses the same minus, not a hyphen.
 */
function amount(value: number | null, kind: Row['kind']) {
  if (value == null) return '—';
  if (kind === 'minus')
    return value === 0 ? formatMoney(0) : `−${formatMoney(Math.abs(value))}`;
  return value < 0 ? `−${formatMoney(-value)}` : formatMoney(value);
}

/** What the line does to the running figure, before its name; subtotals stand out by their bold row instead. */
const operator: Record<Row['kind'], string | null> = {
  plus: '+',
  minus: '−',
  total: null,
};

/**
 * The rows worth reading: an optional line that is 0 in both periods goes, and so does a subtotal equal to the line
 * just above it in both periods (nothing was added or taken off in between, so it would only repeat that line).
 * The net line always stays.
 */
function visibleRows(rows: Row[]): Row[] {
  const shown: Row[] = [];
  for (const row of rows) {
    if (row.optional && !row.metric.value && !row.metric.previous) continue;
    const above = shown.at(-1);
    const repeats =
      row.kind === 'total' &&
      !row.isNet &&
      above !== undefined &&
      above.metric.value === row.metric.value &&
      above.metric.previous === row.metric.previous;
    if (!repeats) shown.push(row);
  }
  return shown;
}

/**
 * The statement of the period, top to bottom: what guests paid for, what came off, what the hotel nets. Every figure is
 * the backend's; the rows only arrange them (the client never recomputes one).
 */
export function RevenueStatementTable({ revenue }: { revenue: HotelRevenue }) {
  const { statement, reconciliation } = revenue;
  const rate = formatPercent(statement.effectiveCommissionRate.value);
  const rows: Row[] = [
    { label: 'Tiền phòng', metric: statement.roomRevenue, kind: 'plus' },
    {
      label: 'Dịch vụ đặt kèm',
      metric: statement.addOnRevenue,
      kind: 'plus',
      optional: true,
      note: 'Trả trước cùng tiền phòng',
    },
    { label: 'Tổng doanh thu', metric: statement.grossRevenue, kind: 'total' },
    {
      label: 'Giảm giá của khách sạn',
      metric: statement.hotelDiscount,
      kind: 'minus',
      good: 'down',
      optional: true,
      note: 'Chiến dịch và voucher của khách sạn',
    },
    {
      label: 'Giảm giá StayReco tài trợ',
      metric: statement.platformDiscount,
      kind: 'minus',
      optional: true,
      note: 'StayReco bù lại qua hoa hồng nền tảng, không làm giảm thực nhận',
    },
    {
      label: 'Điểm StayMiles khách dùng',
      metric: statement.pointsRedeemed,
      kind: 'minus',
      good: 'down',
      optional: true,
    },
    { label: 'Khách đã trả', metric: statement.amountPaid, kind: 'total' },
    {
      label: 'Hoàn tiền cho khách',
      metric: statement.refunded,
      kind: 'minus',
      good: 'down',
    },
    {
      label: `Hoa hồng nền tảng${statement.effectiveCommissionRate.value != null ? ` (${rate})` : ''}`,
      metric: statement.commission,
      kind: 'minus',
    },
    {
      label: 'Điều chỉnh kỳ trước',
      metric: statement.adjustments,
      kind: 'plus',
      optional: true,
      note: 'Hoàn tiền do khiếu nại cho booking đã ghi nhận ở kỳ trước',
    },
    {
      label: 'Thực nhận',
      metric: statement.netRevenue,
      kind: 'total',
      isNet: true,
    },
  ];
  const shown = visibleRows(rows);
  const matched = reconciliation.difference === 0;

  return (
    <PartnerPanel className="h-full overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-4">
        <h2 className="font-bold text-primary">Từ doanh thu đến thực nhận</h2>
        <span
          title="So số thực nhận trong bảng với số tiền đã thật sự ghi vào ví khách sạn cho các booking của kỳ này."
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold',
            matched
              ? 'bg-success-soft text-success'
              : 'bg-danger-soft text-danger',
          )}
        >
          {matched ? (
            <CircleCheck size={14} aria-hidden />
          ) : (
            <TriangleAlert size={14} aria-hidden />
          )}
          {matched
            ? 'Thực nhận khớp với tiền đã vào ví'
            : `Thực nhận lệch ${formatMoney(Math.abs(reconciliation.difference))} so với tiền đã vào ví`}
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="sr-table-statement w-full text-sm">
          <caption className="sr-only">
            Sao kê doanh thu của kỳ, so với kỳ trước
          </caption>
          <thead>
            <tr className="text-left text-muted-foreground">
              <th scope="col" className="font-semibold">
                Khoản
              </th>
              <th scope="col" className="text-right font-semibold">
                Kỳ này
              </th>
              <th
                scope="col"
                className="hidden text-right font-semibold sm:table-cell"
              >
                Kỳ trước
              </th>
              <th scope="col" className="text-right font-semibold">
                Thay đổi
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row, index) => {
              const isNet = row.isNet === true;
              // The first line starts the sum, so it carries no operator.
              const op = index === 0 ? null : operator[row.kind];
              return (
                <tr
                  key={row.label}
                  className={cn(
                    'border-t border-border',
                    row.kind === 'total' && 'bg-muted/40',
                    isNet && 'bg-primary/5',
                  )}
                >
                  <th
                    scope="row"
                    className={cn(
                      'text-left',
                      row.kind === 'total'
                        ? 'font-bold text-foreground'
                        : 'font-normal text-foreground',
                    )}
                  >
                    {op && (
                      <span
                        aria-hidden
                        className="mr-1.5 inline-block w-3 text-center text-muted-foreground"
                      >
                        {op}
                      </span>
                    )}
                    {row.label}
                    {row.note && (
                      <span className="block text-xs font-normal text-muted-foreground">
                        {row.note}
                      </span>
                    )}
                  </th>
                  <td
                    className={cn(
                      'text-right tabular-nums',
                      row.kind === 'total' && 'font-bold',
                      isNet && 'text-base text-primary',
                      row.kind === 'minus' && row.metric.value
                        ? 'text-foreground'
                        : undefined,
                    )}
                  >
                    {amount(row.metric.value, row.kind)}
                  </td>
                  <td className="hidden text-right tabular-nums text-muted-foreground sm:table-cell">
                    {amount(row.metric.previous, row.kind)}
                  </td>
                  <td className="text-right">
                    {row.label.startsWith('Hoa hồng') ? (
                      // Commission follows revenue: its change is not good or bad by itself, so it is not coloured.
                      <span
                        className="text-xs text-muted-foreground"
                        title="Hoa hồng tăng giảm theo doanh thu, không tốt hay xấu tự nó."
                      >
                        {row.metric.deltaPercent == null
                          ? ''
                          : `${row.metric.deltaPercent > 0 ? '+' : ''}${row.metric.deltaPercent.toLocaleString('vi-VN')}%`}
                        {row.metric.deltaPercent != null && (
                          <span className="block">theo doanh thu</span>
                        )}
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
        <p
          role="alert"
          className="border-t bg-danger-soft px-5 py-3 text-sm text-danger"
        >
          Sao kê không khớp với sổ ví. Đây là lỗi phía hệ thống, không phải sai
          sót của khách sạn: hãy báo bộ phận hỗ trợ StayReco kèm kỳ đang xem.
        </p>
      )}
    </PartnerPanel>
  );
}
