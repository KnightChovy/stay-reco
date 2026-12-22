"use client";

import { useState } from "react";
import Image from "next/image";
import { useQuery, type QueryKey } from "@tanstack/react-query";
import { FileText, ZoomIn } from "lucide-react";
import type { EvidenceLink } from "@stayreco/shared";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** Receipt links live 5 minutes: ask for a new one a minute before. */
const LINK_REFRESH_MS = 4 * 60_000;

/** A signed download link names the file's format in `format=`; a PDF has no picture to show as a thumbnail. */
function isPdf(url: string) {
  try {
    const parsed = new URL(url);
    const format = parsed.searchParams.get("format") ?? parsed.pathname.split(".").pop();
    return format?.toLowerCase() === "pdf";
  } catch {
    return false;
  }
}

/**
 * A private receipt (photo or PDF) shown as a small thumbnail; a click opens it large in a dialog, never a new tab.
 * `load` returns a 5-minute signed link, refreshed while the thumbnail is on screen.
 */
export function ReceiptPreview({
  queryKey,
  load,
  title = "Bill chuyển khoản",
  className,
}: {
  queryKey: QueryKey;
  load: () => Promise<EvidenceLink>;
  title?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [broken, setBroken] = useState(false);
  const query = useQuery({
    queryKey,
    queryFn: load,
    staleTime: LINK_REFRESH_MS,
    refetchInterval: LINK_REFRESH_MS,
  });

  if (query.isLoading) return <Skeleton className={cn("h-24 w-32 rounded-lg", className)} />;

  if (query.error || !query.data || broken) {
    return (
      <p className={cn("text-xs text-danger", className)}>
        Không tải được bill.{" "}
        <button
          type="button"
          className="font-semibold underline"
          onClick={() => {
            setBroken(false);
            void query.refetch();
          }}
        >
          Thử lại
        </button>
      </p>
    );
  }

  const { url } = query.data;
  const pdf = isPdf(url);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Xem ${title.toLowerCase()} cỡ lớn`}
        className={cn(
          "group relative block h-24 w-32 overflow-hidden rounded-lg border bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          className,
        )}
      >
        {pdf ? (
          <span className="flex size-full flex-col items-center justify-center gap-1 text-xs font-semibold text-muted-foreground">
            <FileText className="size-6" aria-hidden />
            PDF
          </span>
        ) : (
          <Image
            src={url}
            alt={title}
            fill
            sizes="128px"
            unoptimized
            className="object-cover"
            onError={() => setBroken(true)}
          />
        )}
        <span className="absolute inset-0 flex items-center justify-center text-white opacity-0 transition group-hover:bg-black/30 group-hover:opacity-100 group-focus-visible:bg-black/30 group-focus-visible:opacity-100">
          <ZoomIn className="size-5" aria-hidden />
        </span>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>Tệp được lưu riêng tư, chỉ người liên quan xem được.</DialogDescription>
          </DialogHeader>
          {pdf ? (
            <iframe src={url} title={title} className="h-[75vh] w-full rounded-lg border" />
          ) : (
            <div className="relative h-[75vh] w-full">
              <Image
                src={url}
                alt={title}
                fill
                sizes="(min-width: 640px) 768px, 100vw"
                unoptimized
                className="object-contain"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
