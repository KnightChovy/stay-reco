"use client";

import Link from "next/link";
import { CircleAlert, CircleCheck, ExternalLink, RotateCcw } from "lucide-react";
import { DuplicateMatch, type PossibleDuplicate } from "@stayreco/shared";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { getManagerErrorMessage, usePossibleDuplicates } from "../api/manager-queries";
import { StatusBadge } from "../components";
import { duplicateMatchLabels, hotelStatusLabels } from "../lib/labels";

/** The same tax code or representative points at the same business or person; an address alone may be a neighbour. */
const isStrong = (hotel: PossibleDuplicate) =>
  hotel.matchedOn.some((match) => match !== DuplicateMatch.ADDRESS);

/**
 * Hotels of other partners that may be the same place or business as the one under review
 * (`GET /verification-requests/:id/possible-duplicates`). A warning for the manager: the decision buttons stay usable.
 */
export function PossibleDuplicates({ requestId }: { requestId: string }) {
  const query = usePossibleDuplicates(requestId);

  if (query.isLoading) {
    return <Skeleton className="h-12 w-full" aria-label="Đang kiểm tra khách sạn trùng" />;
  }
  if (query.error) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-muted p-3 text-sm">
        <CircleAlert size={16} className="shrink-0 text-warning" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          Chưa kiểm tra được khách sạn trùng: {getManagerErrorMessage(query.error)}
        </span>
        <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
          <RotateCcw />
          Thử lại
        </Button>
      </div>
    );
  }

  const hotels = query.data ?? [];
  if (hotels.length === 0) {
    return (
      <p className="flex items-start gap-2 rounded-lg bg-success-soft p-3 text-sm text-success">
        <CircleCheck size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        Không thấy khách sạn nào của đối tác khác trùng địa chỉ, mã số thuế hay CCCD người đại diện.
      </p>
    );
  }

  return (
    <section aria-labelledby="possible-duplicates-title" className="rounded-xl border border-warning/40 bg-warning-soft/50 p-4">
      <h3 id="possible-duplicates-title" className="flex items-start gap-2 text-sm font-bold text-warning">
        <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        Có thể trùng với {hotels.length} khách sạn của đối tác khác
      </h3>
      <p className="mt-1 text-xs text-muted-foreground">
        Chỉ là cảnh báo để đối chiếu trước khi quyết định. Trùng mã số thuế hoặc CCCD thường là cùng một doanh nghiệp
        hay người đứng tên; trùng địa chỉ có thể chỉ là cơ sở cạnh nhau.
      </p>
      <ul className="mt-3 space-y-2">
        {hotels.map((hotel) => {
          const status = hotelStatusLabels[hotel.status];
          const strong = isStrong(hotel);
          return (
            <li
              key={hotel.hotelId}
              className={cn(
                "flex flex-col gap-2 rounded-lg bg-card p-3 ring-1 sm:flex-row sm:items-start",
                strong ? "ring-danger/40" : "ring-warning/40",
              )}
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-sm text-primary">{hotel.hotelName}</strong>
                  <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                </div>
                <p className="text-xs text-muted-foreground">
                  Đối tác <span className="text-foreground">{hotel.partnerName}</span> · {hotel.address}, {hotel.city}
                </p>
                <ul className="flex flex-wrap gap-1.5" aria-label="Điểm trùng">
                  {hotel.matchedOn.map((match) => (
                    <li
                      key={match}
                      className={cn(
                        "rounded-full px-2 py-0.5 text-xs font-semibold",
                        match === DuplicateMatch.ADDRESS ? "bg-warning-soft text-warning" : "bg-danger-soft text-danger",
                      )}
                    >
                      {duplicateMatchLabels[match]}
                    </li>
                  ))}
                </ul>
              </div>
              {/* The partners list holds hotels past the draft stage only; a new tab keeps this review open. */}
              {hotel.status !== "DRAFT" && (
                <Link
                  href={`/manager/partners?search=${encodeURIComponent(hotel.hotelName)}`}
                  target="_blank"
                  rel="noopener"
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 self-start rounded-lg border bg-card px-3 text-xs font-semibold text-primary hover:bg-primary/5"
                >
                  <ExternalLink size={14} aria-hidden="true" />
                  Xem khách sạn
                  <span className="sr-only"> (mở thẻ mới)</span>
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
