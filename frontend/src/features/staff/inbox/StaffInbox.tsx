"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Bot, Inbox, Loader2, MessageSquare, Send, UserRound } from "lucide-react";
import {
  HOTEL_CONVERSATION_TABS,
  type AssistantMessage,
  type HotelConversation,
  type HotelConversationSummary,
} from "@stayreco/shared";
import { Button, buttonVariants } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useAuthStore } from "@/lib/auth-store";
import { getApiErrorMessage } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import { useInbox, useInboxAction, useInboxConversation, useReplyToConversation } from "../api/inbox-queries";
import { useStaffHotel } from "../components/StaffHotelProvider";
import { formatDateTime } from "../lib/labels";
import { ConfirmDialog } from "../marketing/MarketingParts";

type Tab = (typeof HOTEL_CONVERSATION_TABS)[number];

const TAB_LABELS: Record<Tab, string> = {
  waiting: "Chờ nhận",
  mine: "Của tôi",
  handling: "Đang xử lý",
  closed: "Đã kết thúc",
};

const EMPTY: Record<Tab, string> = {
  waiting: "Chưa có khách nào chờ. Khi khách hoặc trợ lý AI chuyển cuộc trò chuyện cho khách sạn, nó sẽ hiện ở đây.",
  mine: "Bạn chưa nhận cuộc trò chuyện nào.",
  handling: "Chưa có cuộc trò chuyện nào đang được nhân viên xử lý.",
  closed: "Chưa có cuộc trò chuyện nào kết thúc.",
};

/**
 * The staff inbox (docs/api/assistant.md, "Hand-over to hotel staff"): conversations handed to the hotel by the
 * customer or the assistant. The list and the open conversation are read again every 5 s (no websocket, C7). Staff
 * with CUSTOMER_CARE take one, answer, give it back to the assistant or end it; the owner and other staff only read
 * (the API answers 403, shown as such).
 */
export function StaffInbox() {
  const { hotel } = useStaffHotel();
  const hotelId = hotel?.summary.id;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const tab: Tab = (HOTEL_CONVERSATION_TABS as readonly string[]).includes(tabParam ?? "") ? (tabParam as Tab) : "waiting";
  const openId = searchParams.get("conversation") ?? undefined;

  const setParams = (next: { tab?: Tab; conversation?: string | null }) => {
    const params = new URLSearchParams(searchParams.toString());
    if (next.tab) params.set("tab", next.tab);
    if (next.conversation === null) params.delete("conversation");
    else if (next.conversation) params.set("conversation", next.conversation);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  const list = useInbox(hotelId, { tab, pageSize: 50 });
  const conversations = list.data?.conversations ?? [];

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 font-sans antialiased text-foreground">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-primary">Hộp thư khách</h1>
        <p className="text-sm text-muted-foreground">
          Cuộc trò chuyện khách hoặc trợ lý AI chuyển cho khách sạn. Nhận một cuộc để trả lời; trả lại cho trợ lý khi xong
          việc, hoặc kết thúc.
        </p>
      </header>

      <div role="tablist" aria-label="Lọc hộp thư" className="flex flex-wrap gap-1.5">
        {HOTEL_CONVERSATION_TABS.map((value) => (
          <Button
            key={value}
            role="tab"
            aria-selected={tab === value}
            variant={tab === value ? "default" : "outline"}
            className="h-10"
            onClick={() => setParams({ tab: value, conversation: null })}
          >
            {TAB_LABELS[value]}
            {tab === value && list.data && <span className="ml-1 tabular-nums">({list.data.meta.total})</span>}
          </Button>
        ))}
      </div>

      {list.error ? (
        <ErrorPanel error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
          <ul
            aria-label={TAB_LABELS[tab]}
            className={cn(
              "divide-y divide-border overflow-hidden rounded-xl border border-border bg-card",
              openId && "hidden lg:block",
            )}
          >
            {list.isLoading ? (
              <li className="flex items-center gap-2 px-4 py-6 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" aria-hidden /> Đang tải…
              </li>
            ) : conversations.length === 0 ? (
              <li className="flex flex-col items-center gap-2 px-4 py-10 text-center text-sm text-muted-foreground">
                <Inbox className="size-6" aria-hidden />
                {EMPTY[tab]}
              </li>
            ) : (
              conversations.map((c) => (
                <ConversationRow
                  key={c.id}
                  conversation={c}
                  active={c.id === openId}
                  onOpen={() => setParams({ conversation: c.id })}
                />
              ))
            )}
          </ul>

          {openId ? (
            <ConversationPanel
              hotelId={hotelId}
              conversationId={openId}
              onBack={() => setParams({ conversation: null })}
              onLeft={(nextTab) => setParams({ tab: nextTab, conversation: null })}
            />
          ) : (
            <div className="hidden min-h-80 items-center justify-center rounded-xl border border-dashed border-border bg-card p-6 text-center text-sm text-muted-foreground lg:flex">
              Chọn một cuộc trò chuyện để xem tin nhắn.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ConversationRow({
  conversation: c,
  active,
  onOpen,
}: {
  conversation: HotelConversationSummary;
  active: boolean;
  onOpen: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        aria-current={active || undefined}
        className={cn(
          "flex min-h-16 w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/60",
          active && "bg-primary/5",
        )}
      >
        <MessageSquare className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="flex items-center justify-between gap-2">
            <span className="truncate text-sm font-semibold text-foreground">{c.customer.name}</span>
            {c.awaitingReply && (
              <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                Chờ trả lời
              </span>
            )}
          </span>
          {c.reason && <span className="block truncate text-xs text-foreground">Lý do: {c.reason}</span>}
          <span className="block truncate text-xs text-muted-foreground">{c.lastMessage?.content ?? "—"}</span>
          <span className="block text-xs text-muted-foreground">
            {c.handledBy ? `${c.handledBy.name} · ` : ""}
            {formatDateTime(c.updatedAt)}
          </span>
        </span>
      </button>
    </li>
  );
}

function ConversationPanel({
  hotelId,
  conversationId,
  onBack,
  onLeft,
}: {
  hotelId: string | undefined;
  conversationId: string;
  onBack: () => void;
  onLeft: (tab: Tab) => void;
}) {
  const me = useAuthStore((state) => state.user?.id);
  const query = useInboxConversation(hotelId, conversationId);
  const action = useInboxAction(hotelId);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);

  if (query.error) {
    return (
      <section className="space-y-3 rounded-xl border border-border bg-card p-4">
        <Button variant="outline" className="h-10 lg:hidden" onClick={onBack}>
          ← Danh sách
        </Button>
        <ErrorPanel error={query.error} onRetry={() => void query.refetch()} />
      </section>
    );
  }
  const c = query.data;
  if (!c) {
    return (
      <section className="flex min-h-80 items-center justify-center rounded-xl border border-border bg-card text-sm text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin" aria-hidden /> Đang tải cuộc trò chuyện…
      </section>
    );
  }

  const mine = c.status === "ESCALATED" && c.handledBy?.id === me;
  const waiting = c.status === "ESCALATED" && !c.handledBy;
  const run = (kind: "take-over" | "release" | "close", after?: Tab) => {
    setActionError(null);
    action.mutate(
      { action: kind, conversationId },
      {
        onSuccess: () => {
          setConfirmClose(false);
          if (after) onLeft(after);
        },
        onError: (error) => setActionError(getApiErrorMessage(error)),
      },
    );
  };

  return (
    <section aria-label={`Cuộc trò chuyện với ${c.customer.name}`} className="flex min-h-[32rem] flex-col rounded-xl border border-border bg-card">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
        <Button variant="outline" className="h-10 lg:hidden" onClick={onBack}>
          ← Danh sách
        </Button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-bold text-foreground">{c.customer.name}</h2>
          <p className="truncate text-xs text-muted-foreground">
            {c.status === "CLOSED"
              ? "Đã kết thúc"
              : c.handledBy
                ? `${mine ? "Bạn" : c.handledBy.name} đang hỗ trợ`
                : "Chưa ai nhận"}
            {c.reason ? ` · Lý do: ${c.reason}` : ""}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {waiting && (
            <Button className="h-10" disabled={action.isPending} onClick={() => run("take-over", "mine")}>
              {action.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />} Nhận xử lý
            </Button>
          )}
          {mine && (
            <Button variant="outline" className="h-10" disabled={action.isPending} onClick={() => run("release", "mine")}>
              <Bot className="size-4" aria-hidden /> Trả lại trợ lý AI
            </Button>
          )}
          {(mine || waiting) && (
            <Button
              variant="ghost"
              className="h-10 text-destructive hover:text-destructive"
              disabled={action.isPending}
              onClick={() => setConfirmClose(true)}
            >
              Kết thúc
            </Button>
          )}
        </div>
      </div>
      {actionError && (
        <p role="alert" className="mx-4 mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {actionError}
        </p>
      )}

      <MessageList messages={c.messages} />

      {mine ? (
        <Composer hotelId={hotelId} conversationId={conversationId} />
      ) : (
        <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">
          {c.status === "CLOSED"
            ? "Cuộc trò chuyện đã kết thúc; khách sẽ mở cuộc mới nếu cần."
            : waiting
              ? "Nhận xử lý để trả lời khách."
              : "Chỉ nhân viên đã nhận mới trả lời được."}
        </p>
      )}

      <ConfirmDialog
        open={confirmClose}
        onOpenChange={setConfirmClose}
        title="Kết thúc cuộc trò chuyện?"
        description={
          <ConversationCloseNote conversation={c} />
        }
        confirmLabel="Kết thúc"
        pending={action.isPending}
        onConfirm={() => run("close", "closed")}
      />
    </section>
  );
}

function ConversationCloseNote({ conversation }: { conversation: HotelConversation }) {
  return (
    <>
      {conversation.customer.name} sẽ được báo và không gửi thêm được vào cuộc này; nếu cần, khách mở cuộc trò chuyện mới
      với trợ lý.
    </>
  );
}

const ROLE_LABEL: Record<AssistantMessage["role"], string> = {
  USER: "Khách",
  ASSISTANT: "Trợ lý AI",
  STAFF: "Nhân viên",
  SYSTEM: "Hệ thống",
};

function MessageList({ messages }: { messages: AssistantMessage[] }) {
  const end = useRef<HTMLDivElement>(null);
  const last = messages.at(-1)?.id;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [last]);

  return (
    <ol aria-label="Tin nhắn" className="flex max-h-[32rem] flex-1 flex-col gap-3 overflow-y-auto px-4 py-4">
      {messages.map((m) =>
        m.role === "SYSTEM" ? (
          <li key={m.id} className="mx-auto max-w-md text-center text-xs text-muted-foreground">
            {m.content}
          </li>
        ) : (
          <li key={m.id} className={cn("flex flex-col gap-1", m.role === "STAFF" ? "items-end" : "items-start")}>
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              {m.role === "ASSISTANT" ? <Bot className="size-3.5" aria-hidden /> : <UserRound className="size-3.5" aria-hidden />}
              {m.role === "STAFF" && m.author ? m.author : ROLE_LABEL[m.role]} · {formatDateTime(m.createdAt)}
            </span>
            <p
              className={cn(
                "max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm",
                m.role === "STAFF" && "bg-primary text-primary-foreground",
                m.role === "USER" && "bg-muted text-foreground",
                m.role === "ASSISTANT" && "border border-border bg-background text-foreground",
              )}
            >
              {m.content}
            </p>
          </li>
        ),
      )}
      <div ref={end} />
    </ol>
  );
}

function Composer({ hotelId, conversationId }: { hotelId: string | undefined; conversationId: string }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const reply = useReplyToConversation(hotelId, conversationId);

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const content = text.trim();
    if (!content || reply.isPending) return;
    setError(null);
    reply.mutate(content, {
      onSuccess: () => setText(""),
      onError: (e) => setError(getApiErrorMessage(e)),
    });
  };

  return (
    <form onSubmit={submit} className="space-y-2 border-t border-border px-4 py-3">
      {error && (
        <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="flex items-end gap-2">
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) submit(e);
          }}
          aria-label="Trả lời khách"
          placeholder="Nhập câu trả lời… (Enter để gửi, Shift+Enter xuống dòng)"
          maxLength={2000}
          rows={2}
          className="min-h-10 flex-1 resize-none"
        />
        <Button type="submit" aria-label="Gửi" className="h-10 w-10 shrink-0 p-0" disabled={!text.trim() || reply.isPending}>
          {reply.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Send className="size-4" aria-hidden />}
        </Button>
      </div>
    </form>
  );
}

function ErrorPanel({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const status = (error as { response?: { status?: number } })?.response?.status;
  return (
    <div role="alert" className="space-y-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
      <p>
        {status === 403
          ? "Bạn chưa có quyền Chăm sóc khách hàng để xem hộp thư. Liên hệ chủ khách sạn để được cấp quyền."
          : getApiErrorMessage(error)}
      </p>
      {status !== 403 && (
        <button type="button" onClick={onRetry} className={buttonVariants({ variant: "outline", className: "h-10" })}>
          Thử lại
        </button>
      )}
      {status === 403 && (
        <Link href="/staff/dashboard" className={buttonVariants({ variant: "outline", className: "h-10" })}>
          Về tổng quan ca làm
        </Link>
      )}
    </div>
  );
}
