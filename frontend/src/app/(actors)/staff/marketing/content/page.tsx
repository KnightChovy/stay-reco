"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { useQueries } from "@tanstack/react-query";
import { Clock, ImageIcon, Lightbulb, Loader2, PenLine, RefreshCw, Search, Sparkles } from "lucide-react";
import type { ContentStatus, MarketingContent } from "@stayreco/shared";
import Pagination from "@/components/common/pagination/Pagination";
import { EmptyState } from "@/components/common/StateViews";
import { buttonVariants, Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import * as marketingService from "@/services/marketing.service";
import { useStaffHotel } from "@/features/staff/components/StaffHotelProvider";
import { marketingKeys, useBrandVoice, useContentIdeas, useContents } from "@/features/staff/api/marketing-queries";
import { toneClasses } from "@/features/staff/lib/labels";
import { contentTypeLabels, ideaKindLabels } from "@/features/staff/lib/marketing-labels";
import { getMarketingErrorMessage, isMissingMarketingPermission } from "@/features/staff/lib/marketing-errors";
import { formatDateTime } from "@/features/stays/lib/format";
import {
  AiBudgetCard,
  ContentStatusPill,
  MarketingErrorPanel,
  MarketingHeader,
  Pill,
  useAiBudgetState,
} from "@/features/staff/marketing/MarketingParts";
import { GenerateContentDialog } from "@/features/staff/marketing/GenerateContentDialog";

const PAGE_SIZE = 9;

const TABS: Array<{ id: string; label: string; status?: ContentStatus[] }> = [
  { id: "all", label: "marketingContent.tabs.all" },
  { id: "draft", label: "marketingContent.tabs.draft", status: ["DRAFT"] },
  { id: "pending", label: "marketingContent.tabs.pending", status: ["PENDING_APPROVAL"] },
  { id: "approved", label: "marketingContent.tabs.approved", status: ["APPROVED", "SCHEDULED"] },
  { id: "published", label: "marketingContent.tabs.published", status: ["PUBLISHED"] },
  { id: "rejected", label: "marketingContent.tabs.rejected", status: ["REJECTED"] },
];

/** The one thing to do with a piece, by status. */
function CardAction({ content }: { content: MarketingContent }) {
  const { t } = useTranslation("staff");
  const href = `/staff/marketing/content/${content.id}`;
  const cls = "h-10 w-full justify-center whitespace-nowrap";
  switch (content.status) {
    case "DRAFT":
    case "REJECTED":
      return (
        <Link href={href} className={cn(buttonVariants(), cls)}>
          <PenLine className="size-4" aria-hidden /> {t("marketingContent.edit")}
        </Link>
      );
    case "APPROVED":
      return (
        <Link href={href} className={cn(buttonVariants(), cls)}>
          {t("marketingContent.schedule")}
        </Link>
      );
    case "PENDING_APPROVAL":
      return (
        <p className="flex h-10 items-center justify-center gap-1.5 rounded-lg bg-muted px-3 text-xs font-medium text-muted-foreground">
          <Clock className="size-3.5" aria-hidden /> {t("marketingContent.waiting")}
        </p>
      );
    default:
      return (
        <Link href={href} className={cn(buttonVariants({ variant: "outline" }), cls)}>
          {t("marketingContent.view")}
        </Link>
      );
  }
}

function ContentCard({ content }: { content: MarketingContent }) {
  const { t } = useTranslation("staff");
  return (
    <div className="group flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xs transition hover:border-primary/40 hover:shadow-sm">
      <Link href={`/staff/marketing/content/${content.id}`} className="flex flex-1 flex-col" aria-label={content.title || t("marketingContent.open")}>
        <div className="relative h-36 bg-muted">
          {content.mediaUrl ? (
            // Uploaded pictures live on the storage provider; the URL is the one Meta will fetch.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={content.mediaUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full items-center justify-center text-muted-foreground">
              <ImageIcon className="size-8" aria-hidden />
            </div>
          )}
          <span className="absolute left-2 top-2 rounded-md bg-card">
            <ContentStatusPill status={content.status} />
          </span>
        </div>
        <div className="flex flex-1 flex-col gap-2 p-4">
          <span className="text-xs font-semibold uppercase text-primary">{contentTypeLabels[content.contentType]}</span>
          <h3 className="line-clamp-2 text-sm font-bold text-foreground group-hover:text-primary">
            {content.title || t("marketingContent.untitled")}
          </h3>
          <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">{content.body}</p>
          {content.status === "REJECTED" && content.rejectedReason && (
            <p className="line-clamp-2 text-xs font-medium text-destructive">{t("marketingContent.feedback", { text: content.rejectedReason })}</p>
          )}
          <p className="mt-auto pt-2 text-xs text-muted-foreground">
            {content.authorName ?? t("marketingContent.owner")} · {formatDateTime(content.createdAt)}
          </p>
        </div>
      </Link>
      <div className="px-4 pb-4">
        <CardAction content={content} />
      </div>
    </div>
  );
}

export default function StaffMarketingContentPage() {
  const { t } = useTranslation("staff");
  const { hotel, isLoading: hotelLoading } = useStaffHotel();
  const hotelId = hotel?.summary.id;
  const [tab, setTab] = useState("all");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<{ open: boolean; brief: string; key: number }>({ open: false, brief: "", key: 0 });

  const status = TABS.find((item) => item.id === tab)?.status;
  const contentsQuery = useContents(hotelId, { page, pageSize: PAGE_SIZE, status });
  const forbidden = isMissingMarketingPermission(contentsQuery.error);
  const ideasQuery = useContentIdeas(hotelId);
  const voice = useBrandVoice(hotelId).data;
  const loaded = contentsQuery.data?.contents;
  // The API has no text search, so this narrows the page on screen only.
  const needle = search.trim().toLowerCase();
  const contents = useMemo(() => {
    const all = loaded ?? [];
    return needle ? all.filter((item) => `${item.title ?? ""} ${item.body}`.toLowerCase().includes(needle)) : all;
  }, [loaded, needle]);
  const { exhausted } = useAiBudgetState(hotelId);
  // One cheap request per tab for its count (page size 1: only `meta.total` is read).
  const counts = useQueries({
    queries: TABS.map((item) => ({
      queryKey: marketingKeys.contents(hotelId ?? "", { page: 1, pageSize: 1, status: item.status }),
      queryFn: () => marketingService.getContents(hotelId!, { page: 1, pageSize: 1, status: item.status }),
      enabled: !!hotelId && !forbidden,
      retry: false,
    })),
  });
  const meta = contentsQuery.data?.meta;

  const openWriter = (brief = "") => setDialog((prev) => ({ open: true, brief, key: prev.key + 1 }));

  return (
    <div className="space-y-5">
      <MarketingHeader
        title={t("marketingContent.title")}
        icon={<Sparkles className="size-7 shrink-0 text-primary" aria-hidden />}
        crumbs={[{ label: t("marketingContent.crumb") }]}
        description={
          <>
            {t("marketingContent.descriptionBefore")} <strong>{t("marketingContent.descriptionStrong")}</strong>.
            {t("marketingContent.descriptionAfter")}
          </>
        }
        actions={
          !forbidden && (
            <Button onClick={() => openWriter()} disabled={!hotelId || exhausted} className="h-10 gap-1.5 whitespace-nowrap">
              <PenLine className="size-4" aria-hidden /> {t("marketingContent.write")}
            </Button>
          )
        }
      />

      {forbidden ? (
        <MarketingErrorPanel error={contentsQuery.error} />
      ) : (
        <>
          <div className="grid gap-3 lg:grid-cols-3">
            <AiBudgetCard hotelId={hotelId} />
            <div className="rounded-xl border border-border bg-card p-4 shadow-2xs lg:col-span-2">
              <p className="text-xs font-semibold uppercase text-muted-foreground">{t("marketingContent.voice.title")}</p>
              {voice?.summary ? (
                <div className="mt-1 space-y-1 text-xs text-muted-foreground">
                  <p className="font-semibold text-foreground">{voice.summary}</p>
                  {voice.audience && <p>{t("marketingContent.voice.audience", { text: voice.audience })}</p>}
                  {voice.highlights && <p>{t("marketingContent.voice.highlights", { text: voice.highlights })}</p>}
                  {voice.forbiddenWords && <p>{t("marketingContent.voice.forbidden", { text: voice.forbiddenWords })}</p>}
                </div>
              ) : (
                <p className="mt-1 text-xs text-muted-foreground">
                  {t("marketingContent.voice.notSet")}
                </p>
              )}
            </div>
          </div>

          <section className="rounded-xl border border-border bg-card p-4 shadow-2xs">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
                <Lightbulb className="size-4 text-amber-500" aria-hidden /> {t("marketingContent.ideas.title")}
              </h2>
              <Button
                variant="ghost"
                size="sm"
                className="h-10 gap-1.5"
                onClick={() => void ideasQuery.refetch()}
                disabled={ideasQuery.isFetching}
              >
                <RefreshCw className={cn("size-3.5", ideasQuery.isFetching && "animate-spin")} /> {t("marketingContent.ideas.refresh")}
              </Button>
            </div>
            {ideasQuery.isLoading ? (
              <div className="grid gap-3 md:grid-cols-3">
                {[0, 1, 2].map((key) => (
                  <Skeleton key={key} className="h-24 rounded-lg" />
                ))}
              </div>
            ) : ideasQuery.error ? (
              <p className="text-xs text-muted-foreground">{getMarketingErrorMessage(ideasQuery.error)}</p>
            ) : (ideasQuery.data ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {t("marketingContent.ideas.empty")}
              </p>
            ) : (
              <ul className="grid gap-3 md:grid-cols-3">
                {ideasQuery.data!.map((idea, index) => (
                  <li key={`${idea.kind}-${index}`} className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3">
                    <Pill className={cn("self-start", toneClasses[ideaKindLabels[idea.kind].tone])}>
                      {ideaKindLabels[idea.kind].label}
                    </Pill>
                    <p className="text-xs font-semibold text-foreground">{idea.brief}</p>
                    <p className="text-xs text-muted-foreground">{idea.detail}</p>
                    <Button
                      variant="outline"
                      disabled={exhausted}
                      className="mt-auto h-10 gap-1.5 self-start whitespace-nowrap"
                      onClick={() => openWriter(idea.brief)}
                    >
                      <Sparkles className="size-3.5" aria-hidden /> {t("marketingContent.ideas.write")}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label={t("marketingContent.filter")}>
                {TABS.map((item, index) => {
                  const count = counts[index]?.data?.meta.total;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={tab === item.id}
                      onClick={() => {
                        setTab(item.id);
                        setPage(1);
                      }}
                      className={cn(
                        "h-10 shrink-0 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition",
                        tab === item.id ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-muted/70",
                      )}
                    >
                      {t(item.label)}
                      {count !== undefined && <span className="ml-1.5 tabular-nums opacity-80">{count}</span>}
                    </button>
                  );
                })}
              </div>
              <div className="relative sm:ml-auto sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={t("marketingContent.searchPlaceholder")}
                  aria-label={t("marketingContent.searchLabel")}
                  className="h-10 pl-9 text-sm"
                />
              </div>
              {contentsQuery.isFetching && !contentsQuery.isLoading && (
                <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label={t("marketingContent.updating")} />
              )}
            </div>

            {hotelLoading || contentsQuery.isLoading ? (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {[0, 1, 2].map((key) => (
                  <Skeleton key={key} className="h-72 rounded-xl" />
                ))}
              </div>
            ) : contentsQuery.error ? (
              <MarketingErrorPanel error={contentsQuery.error} onRetry={() => void contentsQuery.refetch()} />
            ) : contents.length === 0 ? (
              <EmptyState
                icon={Sparkles}
                title={needle ? t("marketingContent.emptySearch") : t("marketingContent.empty")}
                description={
                  needle
                    ? t("marketingContent.emptySearchDescription")
                    : t("marketingContent.emptyDescription")
                }
                action={
                  needle ? (
                    <Button variant="outline" className="h-10" onClick={() => setSearch("")}>
                      {t("marketingContent.clearSearch")}
                    </Button>
                  ) : (
                    <Button onClick={() => openWriter()} disabled={exhausted} className="h-10 gap-1.5">
                      <PenLine className="size-4" aria-hidden /> {t("marketingContent.write")}
                    </Button>
                  )
                }
              />
            ) : (
              <div className={cn("grid gap-4 sm:grid-cols-2 xl:grid-cols-3", contentsQuery.isPlaceholderData && "opacity-60")}>
                {contents.map((content) => (
                  <ContentCard key={content.id} content={content} />
                ))}
              </div>
            )}

            {meta && meta.totalPages > 1 && (
              <Pagination currentPage={meta.page} totalPages={meta.totalPages} onPageChange={setPage} />
            )}
          </section>
        </>
      )}

      {hotelId && (
        <GenerateContentDialog
          key={dialog.key}
          hotelId={hotelId}
          open={dialog.open}
          initialBrief={dialog.brief}
          onOpenChange={(open) => setDialog((prev) => ({ ...prev, open }))}
        />
      )}
    </div>
  );
}
