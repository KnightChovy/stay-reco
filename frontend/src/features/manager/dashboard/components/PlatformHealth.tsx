import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { PlatformOverview } from "@stayreco/shared";
import { ManagerPanel } from "../../components";
import { formatMoney } from "../../lib/labels";
import { Change, formatCount } from "./OverviewKpis";

/**
 * Supply and demand growing or not: new customers, partners approved (with how many signed up, the funnel) and hotels
 * put on sale, each against its stock now.
 */
export function NetworkGrowth({ overview }: { overview: PlatformOverview }) {
  const rows = [
    {
      label: "Khách hàng mới",
      metric: overview.customers.new,
      stock: `${formatCount(overview.customers.total)} khách hàng`,
    },
    {
      label: "Đối tác được duyệt",
      metric: overview.partners.approved,
      stock: `${formatCount(overview.partners.new.value)} đăng ký mới · ${formatCount(overview.partners.active)} đang hoạt động`,
    },
    {
      label: "Khách sạn lên sàn",
      metric: overview.hotels.new,
      stock: `${formatCount(overview.hotels.active)} khách sạn đang bán`,
    },
  ];

  return (
    <ManagerPanel className="flex h-full flex-col gap-4 p-5">
      <div>
        <h2 className="font-bold text-primary">Tăng trưởng mạng lưới</h2>
        <p className="text-xs text-muted-foreground">Mới trong kỳ, so với kỳ trước</p>
      </div>
      <ul className="space-y-4">
        {rows.map((row) => (
          <li key={row.label}>
            <p className="text-xs font-semibold text-muted-foreground">{row.label}</p>
            <p className="flex items-baseline gap-2">
              <strong className="text-xl font-bold tabular-nums text-primary">{formatCount(row.metric.value)}</strong>
              <Change metric={row.metric} />
              {row.metric.previous != null && (
                <span className="text-xs text-muted-foreground">Kỳ trước {formatCount(row.metric.previous)}</span>
              )}
            </p>
            <p className="text-xs text-muted-foreground">{row.stock}</p>
          </li>
        ))}
      </ul>
      <Link
        href="/manager/partners"
        className="mt-auto inline-flex min-h-10 items-center justify-between border-t border-border pt-3 text-sm font-semibold text-primary hover:underline"
      >
        Danh sách khách sạn
        <ArrowRight size={14} aria-hidden />
      </Link>
    </ManagerPanel>
  );
}

/**
 * Money the platform holds or is about to earn, now and whatever the period: paid stays not checked out yet, and the
 * balances of every wallet (what StayReco owes hotels and guests, and its own).
 */
export function MoneyOnPlatform({ overview }: { overview: PlatformOverview }) {
  const { onTheBooks, liabilities } = overview;

  return (
    <ManagerPanel className="flex h-full flex-col gap-4 p-5">
      <div>
        <h2 className="font-bold text-primary">Tiền trên nền tảng</h2>
        <p className="text-xs text-muted-foreground">Tại thời điểm hiện tại, không phụ thuộc kỳ</p>
      </div>

      <div className="rounded-lg bg-muted/50 p-3">
        <p className="text-xs font-semibold text-muted-foreground">Sắp ghi nhận</p>
        <p className="mt-0.5 text-xl font-bold tabular-nums text-primary">{formatMoney(onTheBooks.expectedCommission)}</p>
        <p className="text-xs text-muted-foreground">
          Hoa hồng dự kiến của {formatCount(onTheBooks.bookings)} đơn đã thanh toán, chưa trả phòng · tiền khách đặt {formatMoney(onTheBooks.gmv)}
        </p>
      </div>

      <dl className="space-y-2.5 text-sm">
        <div className="flex justify-between gap-3">
          <dt>
            <span className="block text-foreground">Ví khách sạn</span>
            <span className="block text-xs text-muted-foreground">Khả dụng, đang chờ và tạm giữ; “đang chờ” còn gồm hoa hồng StayReco chưa thu</span>
          </dt>
          <dd className="font-semibold tabular-nums">{formatMoney(liabilities.hotelWallets)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>
            <span className="block text-foreground">Ví khách hàng</span>
            <span className="block text-xs text-muted-foreground">Tiền hoàn và nạp ví chưa dùng</span>
          </dt>
          <dd className="font-semibold tabular-nums">{formatMoney(liabilities.customerWallets)}</dd>
        </div>
        <div className="flex justify-between gap-3 border-t border-border pt-2.5">
          <dt>
            <span className="block font-semibold text-foreground">Ví StayReco</span>
            <span className="block text-xs text-muted-foreground">Chủ yếu là hoa hồng đã thu trừ các khoản StayReco đã chi, cộng dồn đến nay</span>
          </dt>
          <dd className="font-bold tabular-nums text-primary">{formatMoney(liabilities.platformWallet)}</dd>
        </div>
      </dl>

      <Link
        href="/manager/transactions"
        className="mt-auto inline-flex min-h-10 items-center justify-between border-t border-border pt-3 text-sm font-semibold text-primary hover:underline"
      >
        Dòng tiền & đối soát
        <ArrowRight size={14} aria-hidden />
      </Link>
    </ManagerPanel>
  );
}
