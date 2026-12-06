"use client";

import Link from "next/link";
import {
  ArrowLeftRight,
  CalendarClock,
  ArrowRight,
  BadgeCheck,
  Banknote,
  CircleCheck,
  Flag,
  ReceiptText,
  Scale,
  ShieldAlert,
  UserX,
  type LucideIcon,
} from "lucide-react";
import type { PlatformOverview } from "@stayreco/shared";
import { cn } from "@/lib/utils";
import { useOverdueCommissions } from "../../api/manager-queries";
import { ManagerPanel } from "../../components";
import { formatMoney, formatWaiting } from "../../lib/labels";

/** `danger`: past its deadline or critical. `warning`: waiting. `clear`: nothing to do. */
type Tone = "clear" | "warning" | "danger";

type QueueItem = {
  title: string;
  count: number;
  detail: string;
  icon: LucideIcon;
  tone: Tone;
  /** No list for it on the manager portal (it waits for the admin or for a hotel): the card says who acts. */
  href?: string;
  /** The link's words; "Xử lý ngay" by default. */
  action?: string;
  owner?: string;
};

const toneClasses: Record<Tone, { icon: string; count: string; ring: string }> = {
  clear: { icon: "bg-success-soft text-success", count: "text-muted-foreground", ring: "" },
  warning: { icon: "bg-warning-soft text-warning", count: "text-foreground", ring: "" },
  danger: { icon: "bg-danger-soft text-danger", count: "text-danger", ring: "ring-1 ring-danger/40" },
};

const order: Record<Tone, number> = { danger: 0, warning: 1, clear: 2 };

function waitedFor(iso: string | null) {
  return iso ? `Cũ nhất đã chờ ${formatWaiting(iso)}` : "";
}

type Overdue = { count: number; amount: number; complete: boolean };

function itemsOf(queue: PlatformOverview["queue"], overdue: Overdue): QueueItem[] {
  const { verifications, payouts, disputes, contentReports, complianceCases, suspensionRequests, refundsPending, unmatched } =
    queue;
  return [
    {
      // Not in the overview: read from the commission list (still EXPECTED after the planned check-out).
      title: "Quá ngày trả phòng – chưa chốt",
      count: overdue.count,
      detail: `${overdue.complete ? "" : "Ít nhất "}${formatMoney(overdue.amount)} hoa hồng chưa thu · khách sạn chưa bấm trả phòng`,
      icon: CalendarClock,
      tone: overdue.count > 0 ? "danger" : "clear",
      href: "/manager/transactions?view=commissions&status=overdue",
    },
    {
      title: "Khiếu nại đặt phòng",
      count: disputes.open,
      detail:
        disputes.overdue > 0
          ? `${disputes.overdue} quá hạn 5 ngày làm việc`
          : disputes.awaitingEvidence > 0
            ? `${disputes.awaitingEvidence} đang chờ bổ sung bằng chứng · ${waitedFor(disputes.oldestCreatedAt)}`
            : waitedFor(disputes.oldestCreatedAt),
      icon: Scale,
      tone: disputes.overdue > 0 ? "danger" : disputes.open > 0 ? "warning" : "clear",
      href: "/manager/disputes",
    },
    {
      title: "Yêu cầu rút tiền",
      count: payouts.pending,
      detail: `${formatMoney(payouts.amount)}${payouts.overdue > 0 ? ` · ${payouts.overdue} quá hạn 2 ngày làm việc` : ""}`,
      icon: Banknote,
      tone: payouts.overdue > 0 ? "danger" : payouts.pending > 0 ? "warning" : "clear",
      href: "/manager/payouts",
    },
    {
      title: "Hồ sơ xác minh",
      count: verifications.pending,
      detail: waitedFor(verifications.oldestSubmittedAt),
      icon: BadgeCheck,
      tone: verifications.pending > 0 ? "warning" : "clear",
      href: "/manager/verifications",
    },
    {
      title: "Hồ sơ vi phạm",
      count: complianceCases.open,
      detail: complianceCases.critical > 0 ? `${complianceCases.critical} hồ sơ nghiêm trọng` : "Không có hồ sơ nghiêm trọng",
      icon: ShieldAlert,
      tone: complianceCases.critical > 0 ? "danger" : complianceCases.open > 0 ? "warning" : "clear",
      href: "/manager/compliance",
    },
    {
      title: "Báo cáo nội dung",
      count: contentReports.open,
      detail: waitedFor(contentReports.oldestCreatedAt),
      icon: Flag,
      tone: contentReports.open > 0 ? "warning" : "clear",
      href: "/manager/compliance?view=reports",
    },
    {
      title: "Chuyển khoản chưa khớp",
      count: unmatched.count,
      detail: `${formatMoney(unmatched.amount)} cần hoàn tay cho khách`,
      icon: ArrowLeftRight,
      tone: unmatched.count > 0 ? "warning" : "clear",
      href: "/manager/transactions#unmatched",
    },
    {
      title: "Hoàn tiền khách sạn chưa duyệt",
      count: refundsPending.count,
      detail: waitedFor(refundsPending.oldestRequestedAt),
      icon: ReceiptText,
      tone: refundsPending.count > 0 ? "warning" : "clear",
      // No manager list of these exists: the card says plainly that nothing is asked of the manager.
      owner: "Chỉ theo dõi: khách sạn duyệt hoàn tiền, bạn không cần thao tác",
    },
    {
      title: "Đề nghị tạm ngưng",
      count: suspensionRequests.pending,
      detail: "Admin quyết định; đề nghị nằm trong hồ sơ vi phạm đã gửi",
      icon: UserX,
      tone: suspensionRequests.pending > 0 ? "warning" : "clear",
      // Each request was sent from a compliance case, whose dialog shows it.
      href: "/manager/compliance",
      action: "Xem hồ sơ vi phạm",
    },
  ];
}

/**
 * "Việc cần xử lý": what waits for the platform, the late and critical first. Queues with nothing in them are listed on
 * one line instead of a wall of zero cards, so the cards on screen are the work.
 */
export function ActionQueue({ queue }: { queue: PlatformOverview["queue"] }) {
  const overdue = useOverdueCommissions();
  const items = itemsOf(queue, overdue);
  const open = items.filter((item) => item.count > 0).sort((a, b) => order[a.tone] - order[b.tone]);
  const clear = items.filter((item) => item.count === 0);

  return (
    <section aria-labelledby="queue-heading" className="space-y-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id="queue-heading" className="font-bold text-primary">
          Việc cần xử lý
        </h2>
        <span className="text-sm text-muted-foreground">
          {open.length === 0 ? "Không có việc nào đang chờ" : `${open.length} hàng đợi có việc`}
        </span>
      </div>

      {/* The "nothing to do" block takes the columns the cards leave on their last row, so the row never has a hole. */}
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {open.map((item) => (
          <li key={item.title}>
            <QueueCard item={item} />
          </li>
        ))}
        {clear.length > 0 && (
          <li className={cn(clearSpan.sm[open.length % 2], clearSpan.xl[open.length % 4])}>
            <ManagerPanel className="flex h-full flex-col gap-2 p-4">
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-success">
                <CircleCheck size={16} aria-hidden />
                Không có việc
              </span>
              <span className="flex flex-wrap gap-x-4 gap-y-1.5">
                {clear.map((item) =>
                  item.href ? (
                    <Link
                      key={item.title}
                      href={item.href}
                      className="text-sm text-muted-foreground hover:text-primary hover:underline"
                    >
                      {item.title}
                    </Link>
                  ) : (
                    <span key={item.title} className="text-sm text-muted-foreground">
                      {item.title}
                    </span>
                  ),
                )}
              </span>
            </ManagerPanel>
          </li>
        )}
      </ul>
    </section>
  );
}

/** Columns left on the cards' last row (index = cards modulo the column count; 0 = a full row of its own). */
const clearSpan = {
  sm: ["sm:col-span-2", "sm:col-span-1"],
  xl: ["xl:col-span-4", "xl:col-span-3", "xl:col-span-2", "xl:col-span-1"],
} as const;

function QueueCard({ item }: { item: QueueItem }) {
  const Icon = item.icon;
  const tone = toneClasses[item.tone];
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", tone.icon)}>
          <Icon size={20} aria-hidden />
        </span>
        <strong className={cn("text-3xl font-bold tabular-nums", tone.count)}>{item.count}</strong>
      </div>
      <p className="mt-3 text-sm font-semibold text-foreground">{item.title}</p>
      {item.detail && (
        <p className={cn("text-xs", item.tone === "danger" ? "font-semibold text-danger" : "text-muted-foreground")}>
          {item.tone === "danger" && <span className="sr-only">Quá hạn hoặc nghiêm trọng: </span>}
          {item.detail}
        </p>
      )}
      {item.href ? (
        <span className="mt-auto inline-flex items-center gap-1 pt-3 text-xs font-semibold text-primary">
          {item.action ?? "Xử lý ngay"}
          <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
        </span>
      ) : (
        <span className="mt-auto block pt-3 text-xs font-medium text-muted-foreground">{item.owner}</span>
      )}
    </>
  );

  if (item.href) {
    return (
      <Link
        href={item.href}
        className="group block h-full rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ManagerPanel className={cn("flex h-full flex-col p-4 transition-shadow group-hover:shadow-md", tone.ring)}>
          {body}
        </ManagerPanel>
      </Link>
    );
  }
  return <ManagerPanel className={cn("flex h-full flex-col p-4", tone.ring)}>{body}</ManagerPanel>;
}
