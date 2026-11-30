"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AlertTriangle, ArrowLeft, ChevronDown, Headset, History, Loader2, Maximize2, MessageSquarePlus, RotateCcw, X } from "lucide-react";
import type { AssistantMessage } from "@stayreco/shared";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useSpeechInput } from "../use-speech-input";
import {
  AssistantAvatar,
  ChatComposer,
  ChatWelcome,
  ConversationList,
  MessageRow,
  StreamingBubble,
  TypingBubble,
} from "./ChatParts";
import { useAssistantChat } from "./use-assistant-chat";

type Layout = "panel" | "page";

/**
 * The booking assistant chat, Messenger-style: a list of conversations and one open thread. In the floating
 * `panel` the two swap places (list ↔ thread); on the `page` they sit side by side from `lg` up.
 * "Gặp nhân viên" hands the open conversation to a hotel's staff: the assistant goes quiet and their answers come in
 * as `STAFF` messages, read again every 5 s while it waits.
 */
export function AssistantChat({
  layout,
  initialId,
  onClose,
}: {
  layout: Layout;
  initialId?: string | null;
  onClose?: () => void;
}) {
  const chat = useAssistantChat(initialId);
  const voice = useSpeechInput(chat.draft, chat.setDraft);
  const [showList, setShowList] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  const messageCount = chat.messages.length;
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messageCount, chat.pendingText, chat.streamText, chat.status, chat.activeId, chat.error]);

  if (!chat.user) {
    return (
      <Frame layout={layout} onClose={onClose} title="Trợ lý AI StayReco">
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <AssistantAvatar className="size-14 [&>img]:size-10" />
          <p className="text-base font-bold text-foreground">Đăng nhập để trò chuyện với trợ lý</p>
          <p className="max-w-xs text-sm text-muted-foreground">
            Trợ lý tìm phòng còn trống, so giá và chuẩn bị đơn đặt theo sở thích của bạn, rồi lưu lại lịch sử trò chuyện.
          </p>
          <Link href={`/login?next=${encodeURIComponent(pathname)}`} className={cn(buttonVariants(), "h-10 px-6")}>
            Đăng nhập
          </Link>
        </div>
      </Frame>
    );
  }

  if (!chat.isCustomer) {
    return (
      <Frame layout={layout} onClose={onClose} title="Trợ lý AI StayReco">
        <p className="m-auto max-w-xs p-6 text-center text-sm text-muted-foreground">
          Trợ lý đặt phòng dành cho tài khoản khách hàng.
        </p>
      </Frame>
    );
  }

  const list = (
    <ConversationList
      conversations={chat.conversations.data ?? []}
      activeId={chat.activeId}
      loading={chat.conversations.isLoading}
      onSelect={(id) => {
        chat.setActiveId(id);
        setShowList(false);
      }}
      onNew={() => {
        chat.startNew();
        setShowList(false);
      }}
    />
  );

  const pendingMessage: AssistantMessage | null = chat.pendingText
    ? {
        id: "pending",
        role: "USER",
        content: chat.pendingText,
        hotels: [],
        proposal: null,
        cancellation: null,
        suggestions: [],
        askTrip: null,
        feedback: null,
        author: null,
        sources: [],
        createdAt: new Date(0).toISOString(),
      }
    : null;

  const withStaff = chat.conversationStatus === "ESCALATED";
  const closed = chat.conversationStatus === "CLOSED";
  const subtitle = chat.sending
    ? "Đang gửi…"
    : withStaff
      ? chat.handledBy
        ? `${chat.handledBy} đang hỗ trợ bạn`
        : `Đang chờ nhân viên ${chat.hotel?.name ?? "khách sạn"}`
      : closed
        ? "Cuộc trò chuyện đã kết thúc"
        : null;

  // Only an open conversation with the assistant can be handed over; a new one has nothing to hand yet.
  const staffButton =
    chat.activeId && chat.conversationStatus === "OPEN" ? (
      <StaffButton
        hotels={chat.staffHotels}
        pending={chat.requestingStaff}
        compact={layout === "panel"}
        onPick={chat.requestStaff}
      />
    ) : null;

  const thread = (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={scroller} className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-muted/30 px-3 py-4 sm:px-4">
        {chat.activeId && chat.conversation.isLoading ? (
          <p className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Đang mở cuộc trò chuyện…
          </p>
        ) : chat.activeId && chat.conversation.error && !chat.pendingText ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center text-sm text-muted-foreground">
            <p>Không mở được cuộc trò chuyện này.</p>
            <Button variant="outline" className="h-10 gap-1.5" onClick={() => void chat.conversation.refetch()}>
              <RotateCcw className="size-4" aria-hidden /> Thử lại
            </Button>
          </div>
        ) : messageCount === 0 && !pendingMessage ? (
          <ChatWelcome name={chat.user.name?.split(" ").pop()} onPick={chat.sendText} />
        ) : null}

        {chat.messages.map((message, index) => (
          <MessageRow
            key={message.id}
            latest={index === messageCount - 1}
            actions={{ onSend: chat.sendText, onRate: chat.rateMessage, busy: chat.sending }}
            message={message}
            dates={chat.dates}
            now={chat.now}
            confirmingId={chat.confirmingId}
            onConfirm={chat.confirmProposal}
            cancellingId={chat.cancellingId}
            onConfirmCancel={chat.confirmCancellation}
          />
        ))}
        {pendingMessage && (
          <>
            <MessageRow message={pendingMessage} dates={null} now={chat.now} confirmingId={null} onConfirm={() => {}} />
            {chat.streamText ? <StreamingBubble text={chat.streamText} /> : <TypingBubble status={chat.status} />}
          </>
        )}
        {chat.error && (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p className="flex-1">{chat.error}</p>
            <button type="button" onClick={chat.clearError} className="text-xs font-semibold underline" aria-label="Ẩn thông báo">
              Ẩn
            </button>
          </div>
        )}
      </div>
      {withStaff && (
        <p className="flex items-center gap-2 border-t border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
          <Headset className="size-4 shrink-0" aria-hidden />
          {chat.handledBy
            ? `Bạn đang trò chuyện với ${chat.handledBy} (${chat.hotel?.name ?? "khách sạn"}). Trợ lý AI tạm dừng.`
            : `Đã chuyển cho nhân viên ${chat.hotel?.name ?? "khách sạn"}. Tin nhắn của bạn sẽ được trả lời sớm.`}
        </p>
      )}
      <div className="border-t border-border bg-card p-3">
        {closed ? (
          <div className="flex flex-col items-center gap-2 text-center text-sm text-muted-foreground">
            <p>Nhân viên đã kết thúc cuộc trò chuyện này.</p>
            <Button type="button" variant="outline" className="h-10 gap-2" onClick={chat.startNew}>
              <MessageSquarePlus className="size-4" aria-hidden /> Cuộc trò chuyện mới
            </Button>
          </div>
        ) : chat.assistantOff && !withStaff ? (
          <p className="text-center text-sm text-muted-foreground">
            Trợ lý đang tạm nghỉ.{" "}
            <Link href="/search" className="font-semibold text-primary hover:underline">
              Tìm phòng thủ công
            </Link>
          </p>
        ) : (
          <ChatComposer
            value={chat.draft}
            onChange={chat.setDraft}
            onSend={() => {
              voice.cancel();
              chat.sendText(chat.draft);
            }}
            disabled={chat.sending}
            voice={voice}
            autoFocus={layout === "page"}
            withStaff={withStaff}
          />
        )}
      </div>
    </div>
  );

  if (layout === "panel") {
    return (
      <Frame
        layout="panel"
        onClose={onClose}
        title="Trợ lý AI StayReco"
        subtitle={subtitle ?? "Tìm phòng · so giá · đặt phòng"}
        leading={
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-9"
            onClick={() => setShowList((open) => !open)}
            aria-label={showList ? "Quay lại cuộc trò chuyện" : "Lịch sử trò chuyện"}
            aria-pressed={showList}
          >
            {showList ? <ArrowLeft className="size-4" /> : <History className="size-4" />}
          </Button>
        }
        trailing={
          <>
          {staffButton}
          <Link
            href={chat.activeId ? `/assistant?c=${chat.activeId}` : "/assistant"}
            className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "size-9")}
            aria-label="Mở toàn màn hình"
            title="Mở toàn màn hình"
          >
            <Maximize2 className="size-4" />
          </Link>
          </>
        }
      >
        {showList ? list : thread}
      </Frame>
    );
  }

  return (
    <div className="flex h-full min-h-0 overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      <aside
        className={cn(
          "w-full shrink-0 border-r border-border lg:block lg:w-80",
          showList ? "block" : "hidden",
        )}
        aria-label="Lịch sử trò chuyện"
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-bold text-foreground">Trò chuyện</h2>
          <Button type="button" variant="ghost" size="sm" className="lg:hidden" onClick={() => setShowList(false)}>
            Đóng
          </Button>
        </div>
        <div className="h-[calc(100%-3.25rem)]">{list}</div>
      </aside>
      <section className={cn("min-w-0 flex-1 flex-col", showList ? "hidden lg:flex" : "flex")}>
        <header className="flex items-center gap-3 border-b border-border px-4 py-3">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-9 lg:hidden"
            onClick={() => setShowList(true)}
            aria-label="Lịch sử trò chuyện"
          >
            <History className="size-4" />
          </Button>
          <AssistantAvatar className="size-9" />
          <div className="min-w-0 flex-1">
            <h1 className="text-sm font-bold text-foreground">Trợ lý AI StayReco</h1>
            <p className="truncate text-xs text-muted-foreground">{subtitle ?? "Tìm phòng · so giá · chuẩn bị đơn đặt"}</p>
          </div>
          {staffButton}
        </header>
        <div className="min-h-0 flex-1">{thread}</div>
      </section>
    </div>
  );
}

/**
 * "Gặp nhân viên". One hotel to ask (the conversation's own, or the only one it showed): a plain button. Several: a
 * menu to pick which hotel. None yet: the menu says to ask the assistant about a hotel first.
 */
function StaffButton({
  hotels,
  pending,
  compact,
  onPick,
}: {
  hotels: { id: string; name: string }[];
  pending: boolean;
  compact: boolean;
  onPick: (hotelId?: string) => void;
}) {
  const label = (
    <>
      {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Headset className="size-4" aria-hidden />}
      <span className={cn(compact && "sr-only")}>Gặp nhân viên</span>
    </>
  );
  const triggerClass = cn(
    buttonVariants({ variant: "outline", size: compact ? "icon" : "sm" }),
    compact ? "size-9" : "h-9 gap-1.5",
  );
  if (hotels.length === 1) {
    return (
      <button
        type="button"
        className={triggerClass}
        disabled={pending}
        onClick={() => onPick(hotels[0].id)}
        title={`Gặp nhân viên ${hotels[0].name}`}
      >
        {label}
      </button>
    );
  }
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger className={triggerClass} disabled={pending} title="Gặp nhân viên khách sạn">
        {label}
        {!compact && <ChevronDown className="size-3.5 opacity-60" aria-hidden />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {hotels.length === 0 ? (
          <p className="px-3 py-2 text-sm text-muted-foreground">
            Hãy hỏi trợ lý về khách sạn bạn quan tâm trước, rồi chọn khách sạn để gặp nhân viên.
          </p>
        ) : (
          <DropdownMenuGroup>
            <DropdownMenuLabel className="px-3 py-2 text-xs font-medium text-muted-foreground">
              Gặp nhân viên của khách sạn
            </DropdownMenuLabel>
            {hotels.map((hotel) => (
              <DropdownMenuItem key={hotel.id} className="min-h-10 px-3 text-sm" onClick={() => onPick(hotel.id)}>
                {hotel.name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Frame({
  layout,
  title,
  subtitle,
  leading,
  trailing,
  onClose,
  children,
}: {
  layout: Layout;
  title: string;
  subtitle?: string;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  onClose?: () => void;
  children: React.ReactNode;
}) {
  return (
    <section
      className={cn(
        "flex flex-col overflow-hidden bg-card",
        layout === "panel"
          ? "h-[min(40rem,calc(100dvh-7.5rem))] w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-border shadow-2xl"
          : "h-full rounded-2xl border border-border shadow-sm",
      )}
      role={layout === "panel" ? "dialog" : undefined}
      aria-label={layout === "panel" ? "Chat với Trợ lý AI StayReco" : undefined}
    >
      <header className="flex items-center gap-1.5 border-b border-border bg-primary/5 px-2 py-2">
        {leading}
        <AssistantAvatar className="ml-1 size-9" />
        <div className="ml-1 min-w-0 flex-1">
          <h2 className="truncate text-sm font-bold text-foreground">{title}</h2>
          {subtitle && <p className="truncate text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        {trailing}
        {onClose && (
          <Button type="button" variant="ghost" size="icon" className="size-9" onClick={onClose} aria-label="Đóng khung chat">
            <X className="size-4" />
          </Button>
        )}
      </header>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </section>
  );
}
