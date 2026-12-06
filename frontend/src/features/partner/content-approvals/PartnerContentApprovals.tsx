"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowLeft, FileCheck2, Settings2 } from "lucide-react";
import type { MarketingContent } from "@stayreco/shared";
import { TablePagination } from "@/components/common/table/TablePagination";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { contentStatusLabels, contentTypeLabels } from "@/features/staff/lib/marketing-labels";
import { cn } from "@/lib/utils";
import {
  EmptyPanel,
  ErrorPanel,
  LoadingPanel,
  NoHotelPanel,
  PartnerPanel,
  PartnerTitle,
  StatusBadge,
  SuspendedBanner,
  useConfirmDiscard,
  usePartnerHotel,
} from "../components";
import { formatDateTime } from "../lib/labels";
import { AiSettingsSheet, AiStatusChips, isSettingsSection, SetupChecklist, type SettingsSection } from "./AiSetup";
import { ApprovalDetail, isPageShortcut } from "./ApprovalDetail";
import {
  APPROVAL_PAGE_SIZE,
  approvalTabs,
  useApprovalContents,
  usePendingContentCount,
  type ApprovalTab,
} from "./approval-queries";

const emptyCopy: Record<ApprovalTab, { title: string; description: string }> = {
  pending: {
    title: "Không có bài nào chờ duyệt",
    description: "Khi nhân viên gửi bài, bài sẽ xuất hiện ở đây để bạn đọc và quyết định.",
  },
  approved: { title: "Chưa duyệt bài nào", description: "Bài bạn đã duyệt, đã lên lịch hoặc đã đăng nằm ở đây." },
  rejected: { title: "Chưa từ chối bài nào", description: "Bài bạn trả về cho nhân viên kèm lý do nằm ở đây." },
};

function isTab(value: string | null): value is ApprovalTab {
  return approvalTabs.some((tab) => tab.id === value);
}

/**
 * "Duyệt bài đăng": the owner's one place for AI posts. The queue to approve is the screen (a daily task); the AI
 * settings (style, Facebook pages, budget: set once, rarely changed) open in a sheet beside it, from the header, a
 * status chip, the "Bắt đầu" checklist or a reject reason, so fixing them never loses the post being reviewed.
 * The URL holds `tab`, `id` and `settings`; it is updated with the History API (no server round trip).
 */
export default function PartnerContentApprovals() {
  const { hotel, hotels, isLoading, error, refetch, isSuspended } = usePartnerHotel();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const confirmDiscard = useConfirmDiscard();
  const requested = searchParams.get("settings");
  const settings: SettingsSection | null = isSettingsSection(requested) ? requested : null;

  function setSettings(section: SettingsSection | null) {
    writeParams(pathname, { settings: section });
  }

  async function closeSettings() {
    // The style form may hold unsaved edits: the same "save, drop or stay" question as every partner form.
    if (await confirmDiscard()) setSettings(null);
  }

  return (
    <div className="space-y-6">
      <PartnerTitle
        title="Duyệt bài đăng"
        description="Nhân viên soạn bài với AI, bạn đọc và duyệt trước khi đăng. Bài được khoá khi duyệt nên lên trang đúng như bạn đã đọc."
        action={
          hotel && (
            <Button variant="outline" onClick={() => setSettings("voice")}>
              <Settings2 />
              Thiết lập AI viết bài
            </Button>
          )
        }
      />
      {isSuspended && <SuspendedBanner />}
      {isLoading ? (
        <LoadingPanel />
      ) : error ? (
        <ErrorPanel error={error} onRetry={refetch} />
      ) : !hotel || hotels.length === 0 ? (
        <NoHotelPanel />
      ) : (
        <div key={hotel.id} className="space-y-4">
          <AiStatusChips hotelId={hotel.id} onOpen={setSettings} />
          <SetupChecklist hotelId={hotel.id} onOpen={setSettings} />
          <ApprovalWorkspace hotelId={hotel.id} onOpenSettings={setSettings} />
          <AiSettingsSheet hotelId={hotel.id} section={settings} onClose={() => void closeSettings()} />
        </div>
      )}
    </div>
  );
}

/** Sets or removes query parameters in place; Next.js syncs `useSearchParams` with the History API. */
function writeParams(pathname: string, changes: Record<string, string | null>) {
  const params = new URLSearchParams(window.location.search);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) params.delete(key);
    else params.set(key, value);
  }
  const query = params.toString();
  window.history.replaceState(null, "", query ? `${pathname}?${query}` : pathname);
}

function ApprovalWorkspace({
  hotelId,
  onOpenSettings,
}: {
  hotelId: string;
  onOpenSettings: (section: SettingsSection) => void;
}) {
  const { canEdit } = usePartnerHotel();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const tab: ApprovalTab = isTab(requestedTab) ? requestedTab : "pending";
  const selectedId = searchParams.get("id");
  const [page, setPage] = useState(1);
  const pendingCount = usePendingContentCount(hotelId);
  const query = useApprovalContents(hotelId, tab, page);
  const contents = useMemo(() => query.data?.contents ?? [], [query.data]);
  const meta = query.data?.meta;
  const selected = contents.find((item) => item.id === selectedId) ?? (selectedId ? undefined : contents[0]);

  function navigate(next: { tab?: ApprovalTab; id?: string | null }) {
    writeParams(pathname, {
      ...(next.tab ? { tab: next.tab } : {}),
      ...(next.id !== undefined ? { id: next.id } : {}),
    });
  }

  function changeTab(next: ApprovalTab) {
    setPage(1);
    navigate({ tab: next, id: null });
  }

  function afterDecision(contentId: string) {
    const index = contents.findIndex((item) => item.id === contentId);
    const next = contents[index + 1] ?? contents[index - 1];
    navigate({ id: next ? next.id : null });
  }

  // J / K: next and previous post in the list (A and R decide, in ApprovalDetail).
  const selectedIndex = selected ? contents.findIndex((item) => item.id === selected.id) : -1;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!isPageShortcut(event)) return;
      const key = event.key.toLowerCase();
      if (key !== "j" && key !== "k") return;
      const next = contents[selectedIndex + (key === "j" ? 1 : -1)];
      if (!next) return;
      event.preventDefault();
      writeParams(pathname, { id: next.id });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [contents, selectedIndex, pathname]);

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Trạng thái bài" className="flex flex-wrap gap-2">
        {approvalTabs.map((item) => (
          <Button
            key={item.id}
            role="tab"
            aria-selected={tab === item.id}
            variant={tab === item.id ? "default" : "outline"}
            onClick={() => changeTab(item.id)}
          >
            {item.label}
            {item.id === "pending" && pendingCount > 0 && (
              <span
                className={cn(
                  "rounded-full px-1.5 text-xs font-bold tabular-nums",
                  tab === item.id ? "bg-primary-foreground/20" : "bg-warning-soft text-warning",
                )}
              >
                {pendingCount}
              </span>
            )}
          </Button>
        ))}
      </div>

      {query.isLoading ? (
        <LoadingPanel rows={4} />
      ) : query.error ? (
        <ErrorPanel error={query.error} onRetry={() => void query.refetch()} />
      ) : contents.length === 0 ? (
        <EmptyPanel icon={FileCheck2} title={emptyCopy[tab].title} description={emptyCopy[tab].description} />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(280px,360px)_1fr]">
          <PartnerPanel className={cn("overflow-hidden p-0", selectedId && "hidden lg:block")}>
            <ul aria-label="Danh sách bài" className={cn("divide-y", query.isFetching && "opacity-60 transition-opacity")}>
              {contents.map((content) => (
                <li key={content.id}>
                  <ContentRow
                    content={content}
                    active={content.id === selected?.id}
                    showStatus={tab !== "pending"}
                    onSelect={() => navigate({ id: content.id })}
                  />
                </li>
              ))}
            </ul>
            {meta && meta.total > APPROVAL_PAGE_SIZE && (
              <TablePagination page={page} pageSize={APPROVAL_PAGE_SIZE} total={meta.total} onPageChange={setPage} />
            )}
          </PartnerPanel>

          <PartnerPanel className={cn("min-w-0 overflow-visible! p-0", !selectedId && "hidden lg:block")}>
            {selectedId && (
              <div className="border-b p-3 lg:hidden">
                <Button variant="ghost" size="sm" onClick={() => navigate({ id: null })}>
                  <ArrowLeft />
                  Danh sách bài
                </Button>
              </div>
            )}
            {selected ? (
              <ApprovalDetail
                key={selected.id}
                content={selected}
                hotelId={hotelId}
                canDecide={canEdit}
                onDecided={afterDecision}
                onFixStyle={() => onOpenSettings("voice")}
              />
            ) : query.isFetching ? (
              <Skeleton className="m-5 h-64" />
            ) : (
              <p className="p-5 text-sm text-muted-foreground">Bài này không còn trong danh sách. Chọn một bài khác.</p>
            )}
          </PartnerPanel>
        </div>
      )}
    </div>
  );
}

function ContentRow({
  content,
  active,
  showStatus,
  onSelect,
}: {
  content: MarketingContent;
  active: boolean;
  showStatus: boolean;
  onSelect: () => void;
}) {
  const status = contentStatusLabels[content.status];
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={active ? "true" : undefined}
      className={cn(
        "flex w-full gap-3 border-l-[3px] border-transparent p-3 text-left transition-colors hover:bg-muted/60",
        active && "border-primary bg-primary/5",
      )}
    >
      {content.mediaUrl ? (
        <Image
          src={content.mediaUrl}
          alt=""
          width={56}
          height={56}
          className="size-14 shrink-0 rounded-lg object-cover"
        />
      ) : (
        <span className="grid size-14 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
          <FileCheck2 className="size-5" aria-hidden />
        </span>
      )}
      <span className="min-w-0 flex-1 space-y-0.5">
        <span className="line-clamp-1 text-sm font-semibold text-foreground">
          {content.title ?? content.body.slice(0, 80)}
        </span>
        <span className="line-clamp-2 text-xs text-muted-foreground">{content.body}</span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {contentTypeLabels[content.contentType]} · {content.authorName ?? "Bạn"} · {formatDateTime(content.createdAt)}
          {showStatus && <StatusBadge tone={status.tone}>{status.label}</StatusBadge>}
        </span>
      </span>
    </button>
  );
}
