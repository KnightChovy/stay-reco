"use client";

import type { AiBudget } from "@stayreco/shared";
import { Skeleton } from "@/components/ui/skeleton";
import { useAiBudget } from "@/features/staff/api/marketing-queries";
import { cn } from "@/lib/utils";
import { PartnerPanel } from "../components";

export const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** Share of the month's AI budget already spent, 0–100. */
export function budgetUsed(budget: AiBudget | undefined) {
  return budget && budget.limitUsd > 0 ? Math.min(100, (budget.spentUsd / budget.limitUsd) * 100) : 0;
}

/** The hotel's AI spend this month: when it runs out, the AI stops writing until next month. */
export function AiBudgetPanel({ hotelId, className = "p-4" }: { hotelId: string; className?: string }) {
  const budget = useAiBudget(hotelId);
  const data = budget.data;
  const used = budgetUsed(data);

  return (
    <PartnerPanel className={className}>
      <h2 className="font-bold text-primary">Ngân sách AI tháng này</h2>
      {budget.isLoading ? (
        <Skeleton className="mt-3 h-10 w-full" />
      ) : !data ? (
        <p className="mt-2 text-xs text-muted-foreground">Không tải được ngân sách.</p>
      ) : (
        <div className="mt-2 space-y-2">
          <p className="text-sm tabular-nums text-foreground">
            <strong>{usd.format(data.spentUsd)}</strong>
            <span className="text-muted-foreground"> / {usd.format(data.limitUsd)}</span>
          </p>
          <div
            className="h-2 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-label="Ngân sách AI đã dùng"
            aria-valuenow={Math.round(used)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className={cn("h-full rounded-full", used >= 90 ? "bg-danger" : "bg-primary")}
              style={{ width: `${used}%` }}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Còn {usd.format(data.remainingUsd)}. Hết ngân sách thì AI tạm ngừng viết đến tháng sau.
          </p>
        </div>
      )}
    </PartnerPanel>
  );
}
