"use client";

import { Check, Info, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** `info` is for outcomes that are neither a success nor a failure. */
export type NoticeTone = "success" | "error" | "info";

/** The one look of a toast, whatever the role: tinted box, filled icon, text in the same colour. */
export const noticeTones = {
  success: { icon: Check, box: "border-success/40 bg-success-soft", badge: "bg-success", text: "text-success" },
  error: { icon: TriangleAlert, box: "border-danger/40 bg-danger-soft", badge: "bg-danger", text: "text-danger" },
  info: { icon: Info, box: "border-info/40 bg-info-soft", badge: "bg-info", text: "text-info" },
} as const;

export function NoticeIcon({ tone }: { tone: NoticeTone }) {
  const { icon: Icon, badge } = noticeTones[tone];
  return (
    <span aria-hidden className={cn("grid size-7 shrink-0 place-items-center rounded-full text-white", badge)}>
      <Icon size={16} strokeWidth={2.5} />
    </span>
  );
}

/** The outcome of an action in a portal; `NoticeProvider` shows one at a time. */
export function NoticeToast({
  message,
  tone = "success",
  onClose,
}: {
  message: string;
  tone?: NoticeTone;
  onClose: () => void;
}) {
  const { box, text } = noticeTones[tone];
  return (
    <output
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        // Above the dialogs (z-50): an action may answer while one is still open, whose overlay would blur the notice.
        // High enough to leave the sticky action bars at the bottom of a screen (check-in, save bars) usable.
        "fixed right-5 bottom-24 z-60 ml-5 flex max-w-sm items-center gap-3 rounded-xl border p-4 text-sm shadow-dialog motion-safe:animate-in motion-safe:duration-200 motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-4",
        box,
      )}
    >
      <NoticeIcon tone={tone} />
      <span className={cn("flex-1 font-semibold", text)}>{message}</span>
      <Button
        variant="ghost"
        size="icon-xs"
        onClick={onClose}
        aria-label="Đóng thông báo"
        className={cn("hover:bg-card/70", text)}
      >
        <X size={15} />
      </Button>
    </output>
  );
}
