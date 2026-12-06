"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { ChevronRight, Scale } from "lucide-react";
import type { BookingDispute } from "@stayreco/shared";
import { buttonVariants } from "@/components/ui/button";
import { answerDueAt, disputeKeys, disputeReasonLabels } from "@/features/disputes";
import { useNotifications } from "@/features/notifications/api/notification-queries";
import { cn } from "@/lib/utils";
import * as disputesService from "@/services/disputes.service";
import { formatDateTime } from "../lib/labels";

/**
 * The hotel's open disputes. There is no list endpoint for partners (`GET /disputes` is the manager's), so the
 * bookings are found from the owner's in-app notifications: each dispute notification (opened, more evidence asked,
 * decided) links to `/partner/bookings?booking=<id>`. Each booking's dispute is then read as usual and only the open
 * ones of this hotel are kept. A dispute whose notifications are older than the last 100 alerts is missed; the
 * decision window is 5 working days, so in practice it is not.
 */
const DISPUTE_LINK = /^\/partner\/bookings\?booking=([0-9a-f-]{36})$/i;

export type DisputeTask = {
  dispute: BookingDispute;
  /** What the hotel has to do, or null when only StayReco has. */
  todo: "answer" | "evidence" | null;
  /** The hotel's deadline, or StayReco's when there is nothing to do. */
  dueAt: Date;
};

function taskOf(dispute: BookingDispute): DisputeTask {
  if (dispute.hotelResponse === null) return { dispute, todo: "answer", dueAt: answerDueAt(dispute) };
  if (dispute.evidenceRequest?.from === "HOTEL")
    return { dispute, todo: "evidence", dueAt: new Date(dispute.evidenceRequest.dueAt) };
  return { dispute, todo: null, dueAt: new Date(dispute.decideBy) };
}

export function useOpenHotelDisputes(hotelId: string, enabled = true) {
  const notifications = useNotifications({ type: ["ALERT"], pageSize: 100 });
  const bookingIds = useMemo(() => {
    if (!enabled) return [];
    const ids = (notifications.data?.notifications ?? [])
      .map((item) => (item.link ? DISPUTE_LINK.exec(item.link)?.[1] : undefined))
      .filter((id): id is string => !!id);
    return [...new Set(ids)];
  }, [enabled, notifications.data]);

  return useQueries({
    queries: bookingIds.map((bookingId) => ({
      queryKey: disputeKeys.ofBooking(bookingId),
      queryFn: () => disputesService.getBookingDispute(bookingId),
    })),
    combine: (results) => {
      const tasks = results
        .map((result) => result.data)
        .filter((dispute): dispute is BookingDispute => !!dispute && dispute.hotelId === hotelId && dispute.status === "OPEN")
        .map(taskOf)
        // What the hotel must do first, the nearest deadline first.
        .sort((a, b) => Number(a.todo === null) - Number(b.todo === null) || a.dueAt.getTime() - b.dueAt.getTime());
      return { tasks, todo: tasks.filter((task) => task.todo !== null).length };
    },
  });
}

const todoLabels = {
  answer: { status: "Cần giải trình", action: "Giải trình" },
  evidence: { status: "StayReco cần thêm bằng chứng", action: "Gửi bổ sung" },
};

/**
 * The open disputes as a short list, the ones waiting on the hotel first with their deadline. `onOpen` opens the
 * booking in place (bookings page); without it each row links to the bookings page with that booking open.
 */
export function DisputeQueue({
  hotelId,
  enabled = true,
  onOpen,
}: {
  hotelId: string;
  enabled?: boolean;
  onOpen?: (bookingId: string) => void;
}) {
  const { tasks, todo } = useOpenHotelDisputes(hotelId, enabled);
  // Read once on mount: render has to stay pure, and a deadline a few minutes stale does not change what to do.
  const [now] = useState(() => Date.now());
  if (!tasks.length) return null;

  return (
    <section
      aria-labelledby="dispute-queue-title"
      className={cn(
        "overflow-hidden rounded-2xl border bg-card",
        todo > 0 ? "border-warning" : "border-border",
      )}
    >
      <div className={cn("flex items-start gap-3 px-5 py-4", todo > 0 && "bg-warning-soft")}>
        <Scale className={cn("mt-0.5 size-5 shrink-0", todo > 0 ? "text-warning" : "text-primary")} aria-hidden />
        <div>
          <h2 id="dispute-queue-title" className="text-sm font-bold text-foreground">
            {todo > 0 ? `Khách khiếu nại: ${todo} đơn cần bạn trả lời` : "Khiếu nại đang chờ StayReco phân xử"}
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Tiền của các đơn này được giữ lại cho tới khi StayReco phân xử. Trả lời quá hạn được tính có lợi cho khách.
          </p>
        </div>
      </div>
      <ul className="divide-y">
        {tasks.map(({ dispute, todo: kind, dueAt }) => {
          const overdue = kind !== null && dueAt.getTime() <= now;
          const label = kind ? todoLabels[kind] : null;
          const actionClass = cn(buttonVariants({ variant: kind ? "default" : "outline", size: "sm" }), "shrink-0");
          const action = (
            <>
              {label?.action ?? "Xem"}
              <ChevronRight aria-hidden />
            </>
          );
          return (
            <li key={dispute.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 text-sm">
                  <strong className="font-mono text-primary">{dispute.bookingCode}</strong>
                  <span className="text-foreground">{disputeReasonLabels()[dispute.reason].label}</span>
                  <span className="text-muted-foreground">· {dispute.customerName}</span>
                </p>
                <p className={cn("mt-0.5 text-xs", overdue ? "font-semibold text-danger" : "text-muted-foreground")}>
                  {label
                    ? `${label.status} · ${overdue ? "đã quá hạn" : "hạn"} ${formatDateTime(dueAt.toISOString())}`
                    : `Đã giải trình · StayReco phân xử trước ${formatDateTime(dispute.decideBy)}`}
                </p>
              </div>
              {onOpen ? (
                <button type="button" className={actionClass} onClick={() => onOpen(dispute.bookingId)}>
                  {action}
                </button>
              ) : (
                <Link href={`/partner/bookings?open=${dispute.bookingId}`} className={actionClass}>
                  {action}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
