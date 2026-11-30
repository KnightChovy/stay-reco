"use client";

import Link from "next/link";
import { ExternalLink, Loader2, Newspaper } from "lucide-react";
import type { MarketingContent } from "@stayreco/shared";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/features/stays/lib/format";
import { usePublishToBlog } from "../api/marketing-queries";
import { getMarketingErrorMessage } from "../lib/marketing-errors";

/**
 * Puts an approved BLOG article on the StayReco blog (`POST /marketing-content/:id/publish-blog`), without a social
 * page: the blog is StayReco's own channel and the owner's approval is what lets it out. Once there, says when and
 * links to it. Nothing for other types, or before the owner approves.
 */
export function BlogPublishPanel({ content }: { content: MarketingContent }) {
  const publish = usePublishToBlog();
  if (content.contentType !== "BLOG") return null;
  if (content.status !== "APPROVED" && content.status !== "PUBLISHED") return null;

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-2xs">
      <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <Newspaper className="size-4 text-primary" aria-hidden /> Blog StayReco
      </p>
      {content.blogPublishedAt && content.slug ? (
        <>
          <p className="text-xs text-muted-foreground">
            Đã lên blog lúc {formatDateTime(content.blogPublishedAt)}. Khách đọc được ở trang Blog, kèm thẻ đặt phòng của
            khách sạn.
          </p>
          <Link
            href={`/blog/${content.slug}`}
            target="_blank"
            className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
          >
            Xem bài trên blog <ExternalLink className="size-3.5" aria-hidden />
          </Link>
        </>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            Bài đã được chủ khách sạn duyệt. Đăng lên blog của StayReco để khách đọc, không cần trang mạng xã hội.
          </p>
          {publish.error && (
            <p role="alert" className="text-xs text-destructive">
              {getMarketingErrorMessage(publish.error)}
            </p>
          )}
          <Button className="h-10 w-full" disabled={publish.isPending} onClick={() => publish.mutate(content.id)}>
            {publish.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Newspaper className="size-4" aria-hidden />}
            Đăng lên blog StayReco
          </Button>
        </>
      )}
    </div>
  );
}
