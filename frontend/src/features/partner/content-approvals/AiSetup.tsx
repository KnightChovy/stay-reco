"use client";

import { useEffect, useState, type ReactNode } from "react";
import { CircleCheck, Link2, PenLine, Sparkles, Wallet, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useAiBudget, useBrandVoice, useSocialAccounts } from "@/features/staff/api/marketing-queries";
import { cn } from "@/lib/utils";
import { FormAlert, PartnerPanel, usePartnerHotel } from "../components";
import { AiBudgetPanel, budgetUsed } from "../ai-brand/AiBudgetPanel";
import { BrandVoicePanel, LearnVoiceDialog } from "../ai-brand/BrandVoicePanel";
import { SocialAccountsPanel, useConnectFacebook } from "../ai-brand/SocialAccountsPanel";

/** Sections of the settings sheet; `?settings=<section>` opens it there (links, the Facebook return page). */
export const SETTINGS_SECTIONS = ["voice", "social", "budget"] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export function isSettingsSection(value: string | null): value is SettingsSection {
  return SETTINGS_SECTIONS.some((section) => section === value);
}

const sectionId = (section: SettingsSection) => `ai-settings-${section}`;

/** Inside the sheet the panels are sections of one surface, not cards on cards. */
const bare = "gap-3! rounded-none border-0 bg-transparent p-0 shadow-none ring-0";

/**
 * "Thiết lập AI viết bài" in a sheet beside the queue: opening it never leaves the post being reviewed. `onClose`
 * decides whether it may close (unsaved style edits are asked about first).
 */
export function AiSettingsSheet({
  hotelId,
  section,
  onClose,
}: {
  hotelId: string;
  section: SettingsSection | null;
  onClose: () => void;
}) {
  // Brought into view each time the sheet opens on a section (a chip, a reject reason, the Facebook return page).
  useEffect(() => {
    if (!section) return;
    const timer = window.setTimeout(
      () => document.getElementById(sectionId(section))?.scrollIntoView({ block: "start", behavior: "smooth" }),
      150,
    );
    return () => window.clearTimeout(timer);
  }, [section]);

  return (
    <Sheet open={section !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full gap-0 overflow-hidden p-0 data-[side=right]:sm:max-w-xl">
        {/* Only the sections scroll: the title and the close button (absolute in SheetContent) stay put. */}
        <SheetHeader className="shrink-0 border-b bg-popover px-5 py-4 pr-12">
          <SheetTitle className="text-base font-bold text-primary">Thiết lập AI viết bài</SheetTitle>
          <SheetDescription>
            Cách AI viết bài cho khách sạn, trang đăng bài và ngân sách. Lưu xong đóng lại là quay về bài đang xem.
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 divide-y overflow-y-auto overscroll-contain">
          <section id={sectionId("voice")} className="p-5">
            <BrandVoicePanel hotelId={hotelId} className={bare} />
          </section>
          <section id={sectionId("social")} className="p-5">
            <SocialAccountsPanel hotelId={hotelId} className={bare} />
          </section>
          <section id={sectionId("budget")} className="p-5">
            <AiBudgetPanel hotelId={hotelId} className={bare} />
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}

type Chip = { key: string; label: string; tone: "success" | "warning" | "danger" | "muted"; icon: LucideIcon; section: SettingsSection };

const chipTone = {
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
  muted: "bg-muted text-muted-foreground",
} as const;

/**
 * The state of the setup at a glance, under the title: whether posts can reach Facebook, whether the AI has a style
 * to follow, and how much budget is left. Each chip opens the settings on its section.
 */
export function AiStatusChips({ hotelId, onOpen }: { hotelId: string; onOpen: (section: SettingsSection) => void }) {
  const accounts = useSocialAccounts(hotelId);
  const voice = useBrandVoice(hotelId);
  const budget = useAiBudget(hotelId);
  const chips: Chip[] = [];

  if (accounts.data) {
    const usable = accounts.data.filter((account) => account.usable).length;
    chips.push(
      usable > 0
        ? { key: "social", label: `Facebook · ${usable} trang`, tone: "success", icon: Link2, section: "social" }
        : accounts.data.length > 0
          ? { key: "social", label: "Facebook hết hạn, cần kết nối lại", tone: "danger", icon: Link2, section: "social" }
          : { key: "social", label: "Chưa kết nối Facebook", tone: "warning", icon: Link2, section: "social" },
    );
  }
  if (voice.data && !voice.data.summary) {
    chips.push({ key: "voice", label: "Chưa có văn phong", tone: "warning", icon: PenLine, section: "voice" });
  }
  if (budget.data) {
    const used = budgetUsed(budget.data);
    chips.push({
      key: "budget",
      label: used >= 100 ? "Hết ngân sách AI tháng này" : `Ngân sách AI đã dùng ${Math.round(used)}%`,
      tone: used >= 100 ? "danger" : used >= 80 ? "warning" : "muted",
      icon: Wallet,
      section: "budget",
    });
  }

  if (chips.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2" aria-label="Tình trạng thiết lập AI">
      {chips.map((chip) => {
        const Icon = chip.icon;
        return (
          <button
            key={chip.key}
            type="button"
            onClick={() => onOpen(chip.section)}
            className={cn(
              "inline-flex min-h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-opacity hover:opacity-80",
              chipTone[chip.tone],
            )}
          >
            <Icon size={14} aria-hidden />
            {chip.label}
          </button>
        );
      })}
    </div>
  );
}

const dismissKey = (hotelId: string) => `stayreco-ai-setup-dismissed:${hotelId}`;

function readDismissed(hotelId: string) {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(dismissKey(hotelId)) === "1";
  } catch {
    return false;
  }
}

/**
 * "Bắt đầu": the two steps that make the AI useful, on the page the owner already opens for approvals. Each step is
 * done in one click from here; the list hides itself once both are done (or the owner postpones it).
 */
export function SetupChecklist({ hotelId, onOpen }: { hotelId: string; onOpen: (section: SettingsSection) => void }) {
  const { canEdit } = usePartnerHotel();
  const accounts = useSocialAccounts(hotelId);
  const voice = useBrandVoice(hotelId);
  const facebook = useConnectFacebook(hotelId);
  const [dismissed, setDismissed] = useState(() => readDismissed(hotelId));
  const [learnOpen, setLearnOpen] = useState(false);

  if (!canEdit || dismissed || !accounts.data || !voice.data) return null;
  const connected = accounts.data.some((account) => account.usable);
  const styled = !!voice.data.summary;
  if (connected && styled) return null;

  function postpone() {
    try {
      window.localStorage.setItem(dismissKey(hotelId), "1");
    } catch {}
    setDismissed(true);
  }

  return (
    <PartnerPanel className="gap-3! border-primary/25 bg-primary/3 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-bold text-primary">
            <Sparkles size={16} aria-hidden />
            Bắt đầu với AI viết bài
          </h2>
          <p className="text-xs text-muted-foreground">Hai bước để nhân viên viết bài đúng chất khách sạn và đăng được lên Facebook.</p>
        </div>
        <Button variant="ghost" size="sm" onClick={postpone}>
          Để sau
        </Button>
      </div>
      <ol className="grid gap-3 md:grid-cols-2">
        <Step
          index={1}
          done={connected}
          title="Kết nối trang Facebook"
          description="Bài bạn duyệt sẽ được đăng lên trang này theo lịch nhân viên đặt."
          action={
            <Button size="sm" onClick={() => void facebook.connect()} disabled={facebook.redirecting}>
              <Link2 />
              {facebook.redirecting ? "Đang chuyển tới Facebook…" : "Kết nối Facebook"}
            </Button>
          }
        />
        <Step
          index={2}
          done={styled}
          title="Cho AI học văn phong"
          description="Dán 2–5 bài đăng bạn ưng ý, AI tự rút ra cách viết của khách sạn."
          action={
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Button size="sm" variant="outline" onClick={() => setLearnOpen(true)}>
                <Sparkles />
                Học từ bài cũ
              </Button>
              <button type="button" onClick={() => onOpen("voice")} className="text-xs font-semibold text-primary hover:underline">
                hoặc tự mô tả
              </button>
            </span>
          }
        />
      </ol>
      <FormAlert message={facebook.error} />
      <LearnVoiceDialog open={learnOpen} onOpenChange={setLearnOpen} hotelId={hotelId} />
    </PartnerPanel>
  );
}

function Step({
  index,
  done,
  title,
  description,
  action,
}: {
  index: number;
  done: boolean;
  title: string;
  description: string;
  action: ReactNode;
}) {
  return (
    <li className={cn("flex gap-3 rounded-lg border bg-card p-3", done && "opacity-70")}>
      <span
        className={cn(
          "grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold",
          done ? "bg-success-soft text-success" : "bg-primary text-primary-foreground",
        )}
        aria-hidden
      >
        {done ? <CircleCheck size={16} /> : index}
      </span>
      <div className="min-w-0 space-y-2">
        <p className="text-sm font-semibold text-foreground">
          {title}
          {done && <span className="ml-2 text-xs font-normal text-success">Đã xong</span>}
        </p>
        <p className="text-xs text-muted-foreground">{description}</p>
        {!done && action}
      </div>
    </li>
  );
}
