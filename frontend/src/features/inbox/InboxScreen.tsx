"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Bot, Headset, Loader2, Send, Undo2, UserRound } from "lucide-react";
import type { AssistantMessage, InboxConversation, InboxConversationSummary, InboxFilter } from "@stayreco/shared";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/StateViews";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { getApiErrorCode, getApiErrorMessage } from "@/lib/api-error";
import { ChatMarkdown } from "@/features/assistant/lib/chat-markdown";
import { useInbox, useInboxAction, useInboxConversation } from "@/features/staff/api/care-queries";
import {
  bookingStatusLabels,
  formatCalendarDate,
  formatDateTime,
  formatMoney,
  toneClasses,
} from "@/features/staff/lib/labels";

const FILTERS: { value: InboxFilter; label: string }[] = [
  { value: "all", label: "Tất cả" },
  { value: "waiting", label: "Chờ nhân viên" },
  { value: "mine", label: "Tôi đang trả lời" },
  { value: "ai", label: "AI đang trả lời" },
];

const MODE = {
  AI: { label: "AI đang trả lời", className: "bg-sky-50 text-sky-700 border-sky-200", icon: Bot },
  WAITING: { label: "Chờ nhân viên", className: "bg-amber-50 text-amber-800 border-amber-200", icon: Headset },
  STAFF: { label: "Nhân viên trả lời", className: "bg-emerald-50 text-emerald-700 border-emerald-200", icon: UserRound },
} as const;

function ModePill({ conversation }: { conversation: InboxConversationSummary }) {
  const mode = MODE[conversation.handler.mode];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold", mode.className)}>
      <mode.icon className="size-3" aria-hidden />
      {conversation.handler.mode === "STAFF" ? conversation.handler.staffName : mode.label}
    </span>
  );
}

/** Who reads this inbox: a hotel's front desk, or StayReco's support. */
export type InboxKind = "HOTEL" | "PLATFORM";

/**
 * The Unified Inbox (SRS 3.8.1, UC40, UC41), for a hotel's front desk (the chats about bookings at the hotel) and for
 * StayReco's support (the chats handed to the platform): those asking for a person on top. Three columns on a wide
 * screen (list, thread, booking); one at a time on a phone. The AI answers until a person takes a chat over; then only
 * they write, until they hand it back.
 */
export function InboxScreen({ base, kind, path }: { base: string | undefined; kind: InboxKind; path: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const openId = params.get("c");
  const [filter, setFilter] = useState<InboxFilter>("all");
  const inbox = useInbox(base, filter);
  const forbidden = getApiErrorCode(inbox.error) === "FORBIDDEN";

  const open = (id: string | null) => router.replace(id ? `${path}?c=${id}` : path, { scroll: false });

  return (
    <div className="mx-auto w-full max-w-7xl space-y-4 font-sans text-foreground antialiased">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-primary">
          {kind === "HOTEL" ? "Hộp thư khách" : "Hỗ trợ khách hàng"}
        </h1>
        <p className="text-sm text-muted-foreground">
          {kind === "HOTEL"
            ? "Tin nhắn của khách về các đơn đặt tại khách sạn: khách nhắn từ trang đơn hoặc nhờ trợ lý chuyển. Cuộc chờ lễ tân nằm trên đầu; bấm \"Tiếp quản\" để trả lời thay AI."
            : "Các cuộc trò chuyện khách cần đội hỗ trợ StayReco: tài khoản, thanh toán, ví, hoàn tiền, khiếu nại. Cuộc đang chờ nằm trên đầu; bấm \"Tiếp quản\" để trả lời thay AI."}
        </p>
      </header>

      {forbidden ? (
        <ErrorState
          title="Bạn chưa có quyền chăm sóc khách hàng"
          fallback="Hộp thư dành cho chủ khách sạn và nhân viên có quyền Chăm sóc khách hàng (CUSTOMER_CARE). Nhờ chủ khách sạn cấp quyền."
        />
      ) : (
        <div className="grid min-h-[70vh] gap-4 lg:grid-cols-[20rem_1fr_18rem]">
          <section
            aria-label="Danh sách cuộc trò chuyện"
            className={cn("flex min-h-0 flex-col rounded-xl border border-border bg-card", openId && "hidden lg:flex")}
          >
            <div className="flex gap-1 overflow-x-auto border-b border-border p-2" role="tablist">
              {FILTERS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  role="tab"
                  aria-selected={filter === f.value}
                  onClick={() => setFilter(f.value)}
                  className={cn(
                    "min-h-9 shrink-0 rounded-lg px-2.5 text-xs font-semibold",
                    filter === f.value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {inbox.isLoading ? (
                <LoadingState label="Đang tải hộp thư…" />
              ) : inbox.error ? (
                <ErrorState onRetry={() => void inbox.refetch()} />
              ) : !inbox.data?.items.length ? (
                <EmptyState
                  title="Chưa có cuộc trò chuyện"
                  description={
                    kind === "HOTEL"
                      ? "Cuộc trò chuyện hiện ở đây khi khách có đơn tại khách sạn nhắn cho lễ tân."
                      : "Cuộc trò chuyện hiện ở đây khi khách bấm \"Gặp hỗ trợ StayReco\" hoặc trợ lý chuyển."
                  }
                />
              ) : (
                <ul className="divide-y divide-border">
                  {inbox.data.items.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => open(c.id)}
                        className={cn(
                          "w-full space-y-1 px-3 py-3 text-left hover:bg-muted/60",
                          c.id === openId && "bg-primary/5",
                          c.handler.mode === "WAITING" && "border-l-4 border-amber-400",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-semibold">{c.customerName}</span>
                          <span className="shrink-0 text-xs text-muted-foreground">{formatDateTime(c.updatedAt)}</span>
                        </div>
                        <ModePill conversation={c} />
                        {c.handler.mode === "WAITING" && c.reason && (
                          <p className="line-clamp-2 text-xs font-medium text-amber-900">Cần: {c.reason}</p>
                        )}
                        {c.lastMessage && (
                          <p className="line-clamp-2 text-xs text-muted-foreground">{c.lastMessage.content}</p>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {openId && base ? (
            <Thread base={base} kind={kind} id={openId} onBack={() => open(null)} />
          ) : (
            <section className="hidden items-center justify-center rounded-xl border border-dashed border-border bg-card p-6 text-center text-sm text-muted-foreground lg:col-span-2 lg:flex">
              Chọn một cuộc trò chuyện để xem.
            </section>
          )}
        </div>
      )}
    </div>
  );
}

function Thread({ base, kind, id, onBack }: { base: string; kind: InboxKind; id: string; onBack: () => void }) {
  const conversation = useInboxConversation(base, id);
  const action = useInboxAction(base);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const data = conversation.data;
  const count = data?.messages.length ?? 0;

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [count, id]);

  if (conversation.isLoading) {
    return (
      <section className="rounded-xl border border-border bg-card lg:col-span-2">
        <LoadingState label="Đang mở cuộc trò chuyện…" />
      </section>
    );
  }
  if (!data) {
    return (
      <section className="rounded-xl border border-border bg-card lg:col-span-2">
        <ErrorState onRetry={() => void conversation.refetch()} />
      </section>
    );
  }

  const run = (a: Parameters<typeof action.mutate>[0], after?: () => void) => {
    setError(null);
    action.mutate(a, {
      onSuccess: after,
      onError: (e) => setError(getApiErrorMessage(e, "Không thực hiện được. Vui lòng thử lại.")),
    });
  };
  const send = () => {
    const content = draft.trim();
    if (!content) return;
    run({ kind: "send", id, content }, () => setDraft(""));
  };

  return (
    <>
      <section aria-label="Cuộc trò chuyện" className="flex min-h-[60vh] flex-col rounded-xl border border-border bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          <Button variant="ghost" size="icon" className="size-9 lg:hidden" onClick={onBack} aria-label="Quay lại danh sách">
            <ArrowLeft className="size-4" />
          </Button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold">{data.customerName}</p>
            <ModePill conversation={data} />
          </div>
          {data.handler.mode !== "STAFF" ? (
            <Button className="h-10 gap-1.5" disabled={action.isPending} onClick={() => run({ kind: "take", id })}>
              {action.isPending ? <Loader2 className="size-4 animate-spin" /> : <Headset className="size-4" />} Tiếp quản
            </Button>
          ) : data.handledByMe ? (
            <Button
              variant="outline"
              className="h-10 gap-1.5"
              disabled={action.isPending}
              onClick={() => run({ kind: "handBack", id })}
            >
              <Undo2 className="size-4" /> Trả lại cho AI
            </Button>
          ) : null}
        </div>
        {data.handler.mode === "WAITING" && data.reason && (
          <p className="border-b border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <strong>Khách cần:</strong> {data.reason}
          </p>
        )}
        <div ref={scroller} className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-muted/30 p-3">
          {data.messages.map((m) => (
            <Bubble key={m.id} message={m} />
          ))}
        </div>
        {error && (
          <p role="alert" className="border-t border-border px-3 py-2 text-sm text-danger">
            {error}
          </p>
        )}
        <div className="border-t border-border p-3">
          {data.handledByMe ? (
            <div className="flex items-end gap-2">
              <Textarea
                rows={2}
                maxLength={2000}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
                placeholder="Nhắn cho khách… (Enter để gửi)"
                aria-label="Tin nhắn cho khách"
              />
              <Button className="size-10 shrink-0 p-0" onClick={send} disabled={action.isPending || !draft.trim()} aria-label="Gửi">
                <Send className="size-4" />
              </Button>
            </div>
          ) : (
            <p className="text-center text-sm text-muted-foreground">
              {data.handler.mode === "STAFF"
                ? `${data.handler.staffName} đang trả lời cuộc trò chuyện này.`
                : "Bấm \"Tiếp quản\" để trả lời khách. Trợ lý AI sẽ dừng cho tới khi bạn trả lại."}
            </p>
          )}
        </div>
      </section>
      <BookingPanel conversation={data} kind={kind} />
    </>
  );
}

function Bubble({ message }: { message: AssistantMessage }) {
  if (message.role === "SYSTEM") {
    return <p className="mx-auto w-fit max-w-[90%] rounded-full bg-muted px-3 py-1 text-center text-xs text-muted-foreground">{message.content}</p>;
  }
  const customer = message.role === "USER";
  const staff = message.role === "STAFF";
  return (
    <div className={cn("flex", customer ? "justify-start" : "justify-end")}>
      <div className="max-w-[85%] space-y-1">
        <p className={cn("text-xs font-semibold", customer ? "text-muted-foreground" : staff ? "text-emerald-800" : "text-sky-800")}>
          {customer ? "Khách" : staff ? message.author : "Trợ lý AI"} · {formatDateTime(message.createdAt)}
        </p>
        <div
          className={cn(
            "rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed",
            customer && "bg-card ring-1 ring-border",
            staff && "bg-emerald-50 ring-1 ring-emerald-200 whitespace-pre-wrap",
            !customer && !staff && "bg-sky-50 ring-1 ring-sky-100",
          )}
        >
          {message.role === "ASSISTANT" ? <ChatMarkdown content={message.content} /> : message.content}
          {message.hotels.length > 0 && (
            <p className="mt-1 text-xs text-muted-foreground">Gợi ý: {message.hotels.map((h) => h.name).join(", ")}</p>
          )}
          {message.proposal && (
            <p className="mt-1 text-xs text-muted-foreground">
              Đề xuất đặt {message.proposal.roomTypeName}, {formatCalendarDate(message.proposal.checkIn)} →{" "}
              {formatCalendarDate(message.proposal.checkOut)}, {formatMoney(message.proposal.total)}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function BookingPanel({ conversation, kind }: { conversation: InboxConversation; kind: InboxKind }) {
  const booking = conversation.booking;
  return (
    <aside aria-label="Khách và đơn đặt" className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm">
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase text-muted-foreground">Khách</p>
        <p className="font-semibold">{conversation.customer.name}</p>
        <p className="text-muted-foreground">{conversation.customer.email}</p>
        {conversation.customer.phone && (
          <a href={`tel:${conversation.customer.phone}`} className="font-medium text-primary hover:underline">
            {conversation.customer.phone}
          </a>
        )}
      </div>
      <div className="space-y-1 border-t border-border pt-3">
        <p className="text-xs font-semibold uppercase text-muted-foreground">Đơn liên quan</p>
        {booking ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-bold text-primary">{booking.code}</span>
              <span className={cn("rounded-full border px-2 py-0.5 text-xs font-semibold", toneClasses[bookingStatusLabels[booking.status].tone])}>
                {bookingStatusLabels[booking.status].label}
              </span>
            </div>
            {kind === "PLATFORM" && <p className="font-medium">{booking.hotelName}</p>}
            <p>
              {formatCalendarDate(booking.checkIn)} → {formatCalendarDate(booking.checkOut)} · {booking.guests} khách
            </p>
            <p className="text-muted-foreground">{booking.rooms.map((r) => `${r.quantity} × ${r.roomTypeName}`).join(", ")}</p>
            <p className="font-semibold">{formatMoney(booking.total)}</p>
            {booking.specialRequests && <p className="text-muted-foreground">Yêu cầu: {booking.specialRequests}</p>}
            {kind === "HOTEL" && (
              <Link href={`/staff/bookings/${booking.id}`} className="inline-block font-semibold text-primary hover:underline">
                Mở đơn
              </Link>
            )}
          </>
        ) : (
          <p className="text-muted-foreground">
            {kind === "HOTEL" ? "Khách chưa có đơn ở khách sạn này." : "Khách chưa có đơn nào."}
          </p>
        )}
      </div>
    </aside>
  );
}
