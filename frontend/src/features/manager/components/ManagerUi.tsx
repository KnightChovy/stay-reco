"use client";

import type { ReactNode } from "react";
import { Inbox, RefreshCw, SearchX, TriangleAlert, X, type LucideIcon } from "lucide-react";
import { EmptyState } from "@/components/common/StateViews";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { getManagerErrorMessage } from "../api/manager-queries";
import { toneClasses, type StatusTone } from "../lib/labels";
import { ManagerPanel } from "./ManagerPanel";

export function StatusBadge({ tone, children, className }: { tone: StatusTone; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex w-fit items-center rounded-full px-2.5 py-1 text-xs font-semibold", toneClasses[tone], className)}>
      {children}
    </span>
  );
}

/**
 * MGR-14: the empty state of a manager table (`TableCommon` `empty`). With `onClearFilters` it says the filters hid
 * everything and offers to clear them; otherwise it says why the list is empty and where its rows come from.
 */
export function TableEmpty({
  icon = Inbox,
  title,
  description,
  onClearFilters,
}: {
  icon?: LucideIcon;
  title: string;
  description?: ReactNode;
  onClearFilters?: () => void;
}) {
  return (
    <EmptyState
      icon={onClearFilters ? SearchX : icon}
      title={onClearFilters ? "Không có kết quả khớp bộ lọc" : title}
      description={onClearFilters ? "Thử từ khoá khác hoặc bỏ bớt điều kiện lọc." : description}
      action={
        onClearFilters && (
          <Button type="button" variant="outline" size="sm" onClick={onClearFilters}>
            <X />
            Xoá bộ lọc
          </Button>
        )
      }
      className="rounded-none border-0 border-t"
    />
  );
}

export function ErrorPanel({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <ManagerPanel className="flex flex-col items-start gap-3 p-5 sm:flex-row sm:items-center">
      <TriangleAlert className="shrink-0 text-danger" size={20} />
      <p className="flex-1 text-sm text-muted-foreground">{getManagerErrorMessage(error)}</p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RefreshCw />
          Thử lại
        </Button>
      )}
    </ManagerPanel>
  );
}
