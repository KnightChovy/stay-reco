"use client";

import { useState, useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  CalendarDays,
  CircleCheck,
  CircleHelp,
  Database,
  FileQuestion,
  Hotel,
  Inbox,
  Loader2,
  Scale,
  User,
} from "lucide-react";
import {
  DISPUTE_LIMITS,
  DISPUTE_REASONS,
  type BookingDispute,
  type DisputeFacts,
  type DisputeOutcome,
  type DisputeSide,
  type DisputeStatus,
} from "@stayreco/shared";
import { TablePagination } from "@/components/common/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { getApiErrorMessage } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import {
  EvidenceList,
  Supplements,
  disputeKeys,
  disputeOutcomeLabels,
  disputeReasonLabels,
  disputeStatusLabels,
} from "@/features/disputes";
import * as disputesService from "@/services/disputes.service";
import { ErrorPanel, ManagerPanel, ManagerTitle } from "../components";
import { formatDateTime, formatMoney } from "../lib/labels";

const PAGE_SIZE = 10;

export function useOpenDisputeCount() {
  const query = useQuery({
    queryKey: disputeKeys.queue("OPEN", 0),
    queryFn: () => disputesService.getDisputes({ status: "OPEN", page: 1, pageSize: 1 }),
  });
  return query.data?.meta.total ?? 0;
}

/**
 * The dispute queue (money-rules §7.4): what customers reported, the hotel's side, and the decision. Deciding for
 * the customer refunds from the hotel wallet and opens a compliance case on the partner.
 */
/** One count per tab, for the tab labels (a one-row page each). */
function useDisputeCount(status: DisputeStatus) {
  const query = useQuery({
    queryKey: disputeKeys.queue(status, 0),
    queryFn: () => disputesService.getDisputes({ status, page: 1, pageSize: 1 }),
  });
  return query.data?.meta.total;
}

const TABS: Record<DisputeStatus, { label: string; about: string; empty: { title: string; text: string } }> = {
  OPEN: {
    label: "Chờ phân xử",
    about: `Khiếu nại bạn cần quyết định, cái quá hạn lên đầu. Hạn là ${DISPUTE_LIMITS.decisionWorkingDays} ngày làm việc kể từ lúc khách báo.`,
    empty: {
      title: "Không có khiếu nại nào chờ bạn phân xử",
      text: "Khiếu nại mới hiện ở đây khi khách bấm “Báo sự cố” trên một đơn. Số khiếu nại đang chờ cũng hiện trên menu bên trái và ở Trung tâm điều hành, nên bạn không cần mở trang này để kiểm tra.",
    },
  },
  RESOLVED_FOR_CUSTOMER: {
    label: "Đã xử lý · Khách đúng",
    about: "Khiếu nại bạn đã phân xử cho khách: tiền đã hoàn từ ví khách sạn về ví khách và đối tác bị ghi một vi phạm.",
    empty: {
      title: "Chưa có khiếu nại nào phân xử cho khách",
      text: "Khi bạn chọn “Khách đúng”, khiếu nại chuyển sang đây cùng số tiền đã hoàn và lý do bạn ghi.",
    },
  },
  RESOLVED_FOR_HOTEL: {
    label: "Đã xử lý · Khách sạn đúng",
    about: "Khiếu nại bạn đã phân xử cho khách sạn: không hoàn tiền, tiền của đơn được chuyển cho khách sạn như bình thường.",
    empty: {
      title: "Chưa có khiếu nại nào phân xử cho khách sạn",
      text: "Khi bạn chọn “Khách sạn đúng”, khiếu nại chuyển sang đây cùng lý do bạn ghi.",
    },
  },
};

export default function ManagerDisputes() {
  const [status, setStatus] = useState<DisputeStatus>("OPEN");
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: disputeKeys.queue(status, page),
    queryFn: () => disputesService.getDisputes({ status, page, pageSize: PAGE_SIZE }),
  });
  const disputes = query.data?.disputes ?? [];
  const meta = query.data?.meta;
  const counts: Record<DisputeStatus, number | undefined> = {
    OPEN: useDisputeCount("OPEN"),
    RESOLVED_FOR_CUSTOMER: useDisputeCount("RESOLVED_FOR_CUSTOMER"),
    RESOLVED_FOR_HOTEL: useDisputeCount("RESOLVED_FOR_HOTEL"),
  };
  const tab = TABS[status];

  return (
    <div className="space-y-6">
      <ManagerTitle
        title="Khiếu nại đặt phòng"
        description="Nơi bạn quyết định ai đúng khi khách và khách sạn không thống nhất về một đơn. Trong lúc chờ, tiền của đơn được StayReco giữ lại, chưa chuyển cho khách sạn."
      />

      <DisputeGuide />

      <div className="space-y-2">
        <Tabs
          value={status}
          onValueChange={(value) => {
            setStatus(value as DisputeStatus);
            setPage(1);
          }}
        >
          <TabsList>
            {(Object.keys(TABS) as DisputeStatus[]).map((value) => (
              <TabsTrigger key={value} value={value}>
                {TABS[value].label}
                {counts[value] != null && (
                  <span
                    className={cn(
                      "ml-1.5 rounded-full px-1.5 text-xs font-bold tabular-nums",
                      value === "OPEN" && counts[value] ? "bg-warning-soft text-warning" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {counts[value]}
                  </span>
                )}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <p className="text-sm text-muted-foreground">{tab.about}</p>
      </div>

      {query.error ? (
        <ErrorPanel error={query.error} onRetry={() => void query.refetch()} />
      ) : query.isLoading ? (
        <ManagerPanel className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Đang tải…
        </ManagerPanel>
      ) : disputes.length === 0 ? (
        <ManagerPanel className="flex flex-col items-center gap-2 px-6 py-10 text-center">
          <span
            className={cn(
              "grid size-11 place-items-center rounded-full",
              status === "OPEN" ? "bg-success-soft text-success" : "bg-muted text-muted-foreground",
            )}
          >
            {status === "OPEN" ? <CircleCheck className="size-5" aria-hidden /> : <Inbox className="size-5" aria-hidden />}
          </span>
          <p className="font-semibold text-foreground">{tab.empty.title}</p>
          <p className="max-w-xl text-sm text-muted-foreground">{tab.empty.text}</p>
        </ManagerPanel>
      ) : (
        <ul className="space-y-5">
          {disputes.map((dispute) => (
            <DisputeItem key={dispute.id} dispute={dispute} />
          ))}
        </ul>
      )}

      {meta && meta.total > PAGE_SIZE && (
        <TablePagination page={meta.page} pageSize={meta.pageSize} total={meta.total} onPageChange={setPage} />
      )}
    </div>
  );
}

const GUIDE_KEY = "stayreco-manager-dispute-guide-hidden";
const guideListeners = new Set<() => void>();
const guideStore = {
  subscribe(listener: () => void) {
    guideListeners.add(listener);
    return () => guideListeners.delete(listener);
  },
  hidden: () => window.localStorage.getItem(GUIDE_KEY) === "1",
  set(hidden: boolean) {
    if (hidden) window.localStorage.setItem(GUIDE_KEY, "1");
    else window.localStorage.removeItem(GUIDE_KEY);
    guideListeners.forEach((listener) => listener());
  },
};

/**
 * How a dispute moves, for a manager who has never handled one: four steps with who acts, the deadlines and what each
 * decision does to the money. Shown until hidden; the choice is remembered in this browser.
 */
function DisputeGuide() {
  // Shown on the server render, then the stored choice applies.
  const hidden = useSyncExternalStore(guideStore.subscribe, guideStore.hidden, () => false);
  const reasons = disputeReasonLabels();

  if (hidden) {
    return (
      <button
        type="button"
        onClick={() => guideStore.set(false)}
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
      >
        <CircleHelp className="size-4" aria-hidden />
        Xem lại cách xử lý một khiếu nại
      </button>
    );
  }

  const steps = [
    {
      icon: User,
      title: "Khách báo sự cố",
      text: `Trong vòng ${DISPUTE_LIMITS.daysAfterCheckOut} ngày sau ngày trả phòng, với một trong các lý do: ${DISPUTE_REASONS.map((reason) => reasons[reason].label.toLowerCase()).join(", ")}.`,
    },
    {
      icon: Hotel,
      title: "Khách sạn giải trình",
      text: `Khách sạn có ${DISPUTE_LIMITS.answerHours} giờ để trả lời kèm bằng chứng. Im lặng quá hạn được tính có lợi cho khách.`,
    },
    {
      icon: FileQuestion,
      title: "Bạn xem xét",
      text: `Đọc lời hai bên, tệp đính kèm và “Dữ kiện từ hệ thống”. Còn thiếu thì bấm “Yêu cầu bổ sung bằng chứng”; bên được hỏi có ${DISPUTE_LIMITS.answerHours} giờ.`,
    },
    {
      icon: Scale,
      title: "Bạn phân xử",
      text: `Trong ${DISPUTE_LIMITS.decisionWorkingDays} ngày làm việc. “Khách đúng”: hoàn tiền từ ví khách sạn về ví khách và ghi một vi phạm cho đối tác. “Khách sạn đúng”: không hoàn, tiền chuyển cho khách sạn như bình thường.`,
    },
  ];

  return (
    <ManagerPanel className="space-y-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-bold text-primary">Một khiếu nại đi qua 4 bước</h2>
          <p className="text-sm text-muted-foreground">
            Bạn chỉ làm bước 3 và 4. Cả khách và khách sạn đều đọc được lý do bạn ghi khi phân xử.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => guideStore.set(true)}>
          Ẩn hướng dẫn
        </Button>
      </div>
      <ol className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {steps.map((step, index) => {
          const yours = index >= 2;
          return (
            <li
              key={step.title}
              className={cn("rounded-xl border p-4", yours ? "border-primary/30 bg-primary/5" : "border-border bg-muted/30")}
            >
              <p className="flex items-center gap-2 text-sm font-bold text-foreground">
                <span
                  className={cn(
                    "grid size-6 shrink-0 place-items-center rounded-full text-xs",
                    yours ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                  )}
                >
                  {index + 1}
                </span>
                <step.icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                {step.title}
              </p>
              <p className={cn("mt-1 pl-8 text-xs font-semibold", yours ? "text-primary" : "text-muted-foreground")}>
                {yours ? "Việc của bạn" : index === 0 ? "Khách làm" : "Khách sạn làm"}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.text}</p>
            </li>
          );
        })}
      </ol>
    </ManagerPanel>
  );
}

function DisputeItem({ dispute }: { dispute: BookingDispute }) {
  const open = dispute.status === "OPEN";
  const status = disputeStatusLabels()[dispute.status];
  return (
    <li>
      <ManagerPanel className="space-y-4 p-5">
        {/* 1. What it is about: the booking, the complaint, the money at stake. */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-base font-bold text-primary">{dispute.bookingCode}</span>
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                {disputeReasonLabels()[dispute.reason].label}
              </span>
              {!open && (
                <span className={cn("rounded-full border px-2.5 py-0.5 text-xs font-semibold", status.className)}>
                  {status.label}
                </span>
              )}
              {open &&
                (dispute.overdueDays > 0 ? (
                  <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-800">
                    Quá hạn {dispute.overdueDays} ngày
                  </span>
                ) : (
                  <span className="rounded-full border border-border px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
                    Hạn xử{" "}
                    {new Date(dispute.decideBy).toLocaleDateString("vi-VN", {
                      timeZone: "Asia/Ho_Chi_Minh",
                      day: "2-digit",
                      month: "2-digit",
                    })}
                  </span>
                ))}
            </div>
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <Building2 className="size-4 shrink-0" aria-hidden /> {dispute.hotelName}
              <span aria-hidden>·</span>
              <User className="size-4 shrink-0" aria-hidden /> {dispute.customerName}
            </p>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <CalendarDays className="size-3.5 shrink-0" aria-hidden /> Ở {formatDay(dispute.checkInDate)} →{" "}
              {formatDay(dispute.checkOutDate)} · báo lúc {formatDateTime(dispute.createdAt)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Số tiền tranh chấp</p>
            <p className="text-lg font-bold text-foreground">{formatMoney(dispute.refundable)}</p>
            {dispute.refundable !== dispute.paid && (
              <p className="text-xs text-muted-foreground">đã trả {formatMoney(dispute.paid)}</p>
            )}
          </div>
        </div>

        {/* 2. The answer first: which side the records point to. */}
        {dispute.facts && <Verdict facts={dispute.facts} />}

        {/* 3. Both accounts side by side. */}
        <div className="grid gap-3 md:grid-cols-2">
          <Account
            side="CUSTOMER"
            dispute={dispute}
            text={dispute.description}
            at={dispute.createdAt}
          />
          <Account
            side="HOTEL"
            dispute={dispute}
            text={dispute.hotelResponse}
            at={dispute.hotelRespondedAt}
          />
        </div>

        {dispute.evidenceRequest && (
          <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <FileQuestion className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              <strong>
                Đang chờ {dispute.evidenceRequest.from === "CUSTOMER" ? "khách" : "khách sạn"} bổ sung, hạn{" "}
                {formatDateTime(dispute.evidenceRequest.dueAt)}:
              </strong>{" "}
              {dispute.evidenceRequest.note}
            </span>
          </p>
        )}

        {/* 4. The facts behind the verdict, by side. */}
        {dispute.facts && <FactsPanel facts={dispute.facts} />}

        {/* 5. Decide, or the decision. */}
        {open ? (
          <>
            <RequestEvidenceForm dispute={dispute} />
            <ResolveForm dispute={dispute} />
          </>
        ) : (
          <div className="rounded-xl bg-muted/50 p-4 text-sm">
            <p className="font-semibold text-foreground">
              {dispute.status === "RESOLVED_FOR_HOTEL"
                ? "Giữ nguyên đơn, không hoàn tiền"
                : [
                    dispute.outcome && disputeOutcomeLabels()[dispute.outcome].label,
                    dispute.refundAmount !== null
                      ? `Đã hoàn ${formatMoney(dispute.refundAmount)} cho khách`
                      : "Không hoàn tiền",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
              {dispute.resolvedAt && (
                <span className="font-normal text-muted-foreground"> · {formatDateTime(dispute.resolvedAt)}</span>
              )}
            </p>
            {dispute.resolutionNote && <p className="mt-1 text-foreground">{dispute.resolutionNote}</p>}
          </div>
        )}
      </ManagerPanel>
    </li>
  );
}

const formatDay = (date: string) => date.split("-").reverse().join("/");

const SIDE = {
  CUSTOMER: {
    label: "Ủng hộ khách",
    who: "Khách",
    icon: User,
    badge: "bg-sky-50 text-sky-800 border-sky-200",
    card: "border-sky-200 bg-sky-50/40",
    title: "text-sky-900",
    strong: "border-sky-300 bg-sky-50 text-sky-950",
  },
  HOTEL: {
    label: "Ủng hộ khách sạn",
    who: "Khách sạn",
    icon: Hotel,
    badge: "bg-violet-50 text-violet-800 border-violet-200",
    card: "border-violet-200 bg-violet-50/40",
    title: "text-violet-900",
    strong: "border-violet-300 bg-violet-50 text-violet-950",
  },
} as const;

/** One side's account: what it wrote, its files, what it added on request. */
function Account({
  side,
  dispute,
  text,
  at,
}: {
  side: DisputeSide;
  dispute: BookingDispute;
  text: string | null;
  at: string | null;
}) {
  const look = SIDE[side];
  const files = dispute.evidence.filter((e) => e.side === side && !e.supplement);
  return (
    <div className={cn("space-y-2 rounded-xl border p-4", look.card)}>
      <div className="flex items-center justify-between gap-2">
        <p className={cn("flex items-center gap-1.5 text-sm font-bold", look.title)}>
          <look.icon className="size-4" aria-hidden /> {side === "CUSTOMER" ? "Khách nói" : "Khách sạn nói"}
        </p>
        <span className="text-xs text-muted-foreground">
          {files.length ? `${files.length} tệp` : "không kèm tệp"}
        </span>
      </div>
      {text ? (
        <>
          <p className="whitespace-pre-line text-sm leading-relaxed text-foreground">{text}</p>
          {at && <p className="text-xs text-muted-foreground">{formatDateTime(at)}</p>}
        </>
      ) : (
        <p className="text-sm italic text-muted-foreground">
          Chưa giải trình. Im lặng quá {DISPUTE_LIMITS.answerHours} giờ được tính cho khách (xem dữ kiện).
        </p>
      )}
      <EvidenceList bookingId={dispute.bookingId} files={files} />
      <Supplements dispute={dispute} side={side} title={`${look.who} bổ sung theo yêu cầu`} />
    </div>
  );
}

/** The side the records point to, in one line, with the count on each side. */
function Verdict({ facts }: { facts: DisputeFacts }) {
  const count = (side: DisputeSide) => facts.lines.filter((l) => l.favours === side).length;
  const lean = facts.suggestion ? SIDE[facts.suggestion] : null;
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3",
        lean ? lean.strong : "border-border bg-muted/60 text-foreground",
      )}
    >
      <p className="flex items-center gap-2 text-base font-bold">
        <Scale className="size-5 shrink-0" aria-hidden />
        {lean ? `Dữ kiện nghiêng về ${lean.who.toLowerCase()}` : "Dữ kiện chưa nghiêng về bên nào"}
      </p>
      <p className="text-sm">
        <strong>{count("CUSTOMER")}</strong> ủng hộ khách · <strong>{count("HOTEL")}</strong> ủng hộ khách sạn
      </p>
    </div>
  );
}

/**
 * What the platform's own records say, split by the side each fact supports, the neutral ones apart and quieter.
 * A hint to decide faster and the same way each time; the manager still decides.
 */
function FactsPanel({ facts }: { facts: DisputeFacts }) {
  const of = (side: DisputeSide) => facts.lines.filter((l) => l.favours === side);
  const neutral = facts.lines.filter((l) => !l.favours);
  return (
    <section className="space-y-3 rounded-xl border border-border bg-background p-4" aria-label="Dữ kiện từ hệ thống">
      <p className="flex items-center gap-2 text-sm font-bold text-foreground">
        <Database className="size-4 text-primary" aria-hidden /> Dữ kiện từ hệ thống
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        {(["CUSTOMER", "HOTEL"] as const).map((side) => {
          const look = SIDE[side];
          const lines = of(side);
          return (
            <div key={side} className={cn("rounded-lg border p-3", look.card)}>
              <p className={cn("mb-2 flex items-center gap-1.5 text-xs font-bold uppercase", look.title)}>
                <look.icon className="size-3.5" aria-hidden /> {look.label} ({lines.length})
              </p>
              {lines.length ? (
                <ul className="space-y-2">
                  {lines.map((line) => (
                    <li key={line.text} className="text-sm leading-snug text-foreground">
                      {line.text}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Không có.</p>
              )}
            </div>
          );
        })}
      </div>
      {neutral.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Thông tin thêm</p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {neutral.map((line) => (
              <li key={line.text}>{line.text}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Nguyên tắc: bên giữ hồ sơ (khách sạn giữ quầy lễ tân và phòng) phải chứng minh. Đây là gợi ý; bạn quyết định.
      </p>
    </section>
  );
}

/**
 * Asks one side for more proof, saying what is missing (the way Shopee and PayPal ask). That side is notified and
 * has 48 hours; past that the facts count its silence against it.
 */
function RequestEvidenceForm({ dispute }: { dispute: BookingDispute }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState<DisputeSide>(dispute.hotelResponse ? "HOTEL" : "CUSTOMER");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const request = useMutation({
    mutationFn: () => disputesService.requestDisputeEvidence(dispute.id, { from, note: note.trim() }),
    onSuccess: () => {
      setOpen(false);
      setNote("");
      void queryClient.invalidateQueries({ queryKey: disputeKeys.all });
    },
    onError: (err) => setError(getApiErrorMessage(err, "Không gửi được yêu cầu. Vui lòng thử lại.")),
  });

  if (!open) {
    return (
      <div className="flex justify-end">
        <Button variant="outline" className="gap-1.5" onClick={() => setOpen(true)}>
          <FileQuestion className="size-4" aria-hidden /> Yêu cầu bổ sung bằng chứng
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-3 rounded-xl border border-border p-4">
      <p className="text-sm font-bold text-foreground">Yêu cầu bổ sung bằng chứng</p>
      <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Gửi yêu cầu cho">
        {(
          [
            ["CUSTOMER", "Khách"],
            ["HOTEL", "Khách sạn"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={from === value}
            onClick={() => setFrom(value)}
            className={cn(
              "min-h-10 rounded-lg border bg-card px-4 py-2 text-left text-sm font-semibold",
              from === value ? "border-primary ring-1 ring-primary" : "border-border hover:bg-muted/50",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <Textarea
        rows={3}
        maxLength={DISPUTE_LIMITS.textMax}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        placeholder={
          from === "HOTEL"
            ? "Ví dụ: Gửi ảnh camera sảnh từ 14:00 đến 16:00 ngày nhận phòng và sổ giao ca."
            : "Ví dụ: Gửi ảnh chụp bạn ở khách sạn hoặc tin nhắn với lễ tân hôm đó."
        }
        aria-label="Cần bổ sung gì"
      />
      <p className="text-xs text-muted-foreground">
        Bên được yêu cầu nhận thông báo và có {DISPUTE_LIMITS.answerHours} giờ. Quá hạn, dữ kiện tính sự im lặng cho
        bên còn lại.
      </p>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Huỷ
        </Button>
        <Button
          disabled={request.isPending}
          className="gap-1.5"
          onClick={() => {
            setError(null);
            if (note.trim().length < 10) return setError("Ghi rõ cần bổ sung gì, ít nhất 10 ký tự.");
            request.mutate();
          }}
        >
          {request.isPending && <Loader2 className="size-4 animate-spin" />} Gửi yêu cầu
        </Button>
      </div>
    </div>
  );
}

function ResolveForm({ dispute }: { dispute: BookingDispute }) {
  const queryClient = useQueryClient();
  const [decision, setDecision] = useState<"CUSTOMER" | "HOTEL" | null>(null);
  // A booking marked no-show that the customer wins: did the guest stay, or were they turned away? ("No room" can only
  // be the second; the backend sets it.)
  const asksOutcome = dispute.bookingStatus === "NO_SHOW" && dispute.reason === "WRONG_NO_SHOW";
  const [outcome, setOutcome] = useState<DisputeOutcome | null>(null);
  const [amount, setAmount] = useState(String(dispute.refundable));
  const stayed = asksOutcome && outcome === "STAYED";
  // A stay the guest had is not refunded unless the manager types an amount.
  const refundAmount = decision === "CUSTOMER" && amount !== "" ? Number(amount) : undefined;
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const resolve = useMutation({
    mutationFn: () =>
      disputesService.resolveDispute(dispute.id, {
        decision: decision!,
        ...(refundAmount !== undefined && { refundAmount }),
        ...(decision === "CUSTOMER" && asksOutcome && outcome && { outcome }),
        note: note.trim(),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: disputeKeys.all }),
    onError: (err) => setError(getApiErrorMessage(err, "Không phân xử được. Vui lòng thử lại.")),
  });

  const submit = () => {
    setError(null);
    if (!decision) return setError("Chọn bên đúng.");
    if (decision === "CUSTOMER") {
      if (asksOutcome && !outcome) return setError("Chọn khách đã ở hay bị từ chối nhận phòng.");
      if (refundAmount === undefined) {
        if (!stayed) return setError(`Số tiền hoàn từ 1 đến ${formatMoney(dispute.refundable)}.`);
      } else if (!Number.isInteger(refundAmount) || refundAmount <= 0 || refundAmount > dispute.refundable) {
        return setError(`Số tiền hoàn từ 1 đến ${formatMoney(dispute.refundable)}.`);
      }
    }
    if (!note.trim()) return setError("Ghi lý do phân xử: cả khách và khách sạn đều đọc.");
    resolve.mutate();
  };

  return (
    <div className="space-y-3 rounded-xl bg-muted/50 p-4">
      <p className="flex items-center gap-2 text-sm font-bold text-foreground">
        <Scale className="size-4 text-primary" aria-hidden /> Phân xử
      </p>
      <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Bên đúng">
        {(
          [
            ["CUSTOMER", "Khách đúng", "Hoàn tiền từ ví khách sạn về ví khách; ghi 1 vi phạm cho đối tác."],
            ["HOTEL", "Khách sạn đúng", "Không hoàn tiền; tiền của đơn được quyết toán bình thường."],
          ] as const
        ).map(([value, label, hint]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={decision === value}
            onClick={() => setDecision(value)}
            className={cn(
              "rounded-lg border bg-card px-4 py-3 text-left",
              decision === value ? "border-primary ring-1 ring-primary" : "border-border hover:bg-muted/50",
            )}
          >
            <span className="block text-sm font-semibold text-foreground">{label}</span>
            <span className="block text-xs text-muted-foreground">{hint}</span>
          </button>
        ))}
      </div>
      {decision === "CUSTOMER" && asksOutcome && (
        <div className="space-y-1.5">
          <p className="text-sm font-semibold text-foreground">Khách tới rồi thì sao?</p>
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Khách đã ở hay bị từ chối">
            {(["STAYED", "TURNED_AWAY"] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={outcome === value}
                onClick={() => {
                  setOutcome(value);
                  setAmount(value === "STAYED" ? "" : String(dispute.refundable));
                }}
                className={cn(
                  "rounded-lg border bg-card px-4 py-3 text-left",
                  outcome === value ? "border-primary ring-1 ring-primary" : "border-border hover:bg-muted/50",
                )}
              >
                <span className="block text-sm font-semibold text-foreground">{disputeOutcomeLabels()[value].label}</span>
                <span className="block text-xs text-muted-foreground">{disputeOutcomeLabels()[value].hint}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {decision === "CUSTOMER" && (!asksOutcome || outcome) && (
        <RefundAmountField
          amount={amount}
          onChange={setAmount}
          refundable={dispute.refundable}
          paid={dispute.paid}
          optional={stayed}
        />
      )}
      <Textarea
        rows={3}
        maxLength={DISPUTE_LIMITS.textMax}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        placeholder="Lý do phân xử, gửi cho cả khách và khách sạn."
      />
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end">
        <Button onClick={submit} disabled={resolve.isPending} className="gap-1.5">
          {resolve.isPending && <Loader2 className="size-4 animate-spin" />} Xác nhận phân xử
        </Button>
      </div>
    </div>
  );
}

const groupDigits = new Intl.NumberFormat("vi-VN");

/**
 * The refund in whole dong. `amount` stays the bare digits ("1800000") and is shown grouped ("1.800.000"), so a
 * missing or extra zero is visible; the most it can be and a one-tap "all of it" sit next to it.
 */
function RefundAmountField({
  amount,
  onChange,
  refundable,
  paid,
  optional,
}: {
  amount: string;
  onChange: (digits: string) => void;
  refundable: number;
  paid: number;
  optional: boolean;
}) {
  const value = amount === "" ? null : Number(amount);
  const tooMuch = value !== null && value > refundable;
  const alreadyRefunded = paid - refundable;
  return (
    <div className="space-y-1.5 text-sm">
      <label htmlFor="dispute-refund" className="block font-semibold text-foreground">
        {optional ? "Hoàn thêm cho khách (không bắt buộc)" : "Số tiền hoàn cho khách"}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Input
            id="dispute-refund"
            inputMode="numeric"
            autoComplete="off"
            value={value === null ? "" : groupDigits.format(value)}
            // Digits only, no leading zero; 12 digits is far above any booking.
            onChange={(event) => onChange(event.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 12))}
            aria-invalid={tooMuch || undefined}
            aria-describedby="dispute-refund-hint"
            className="pr-8 text-right font-semibold tabular-nums"
          />
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground">₫</span>
        </div>
        {value !== refundable && (
          <Button type="button" variant="outline" size="sm" onClick={() => onChange(String(refundable))}>
            Hoàn toàn bộ
          </Button>
        )}
        {optional && value !== null && (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange("")}>
            Không hoàn
          </Button>
        )}
      </div>
      <p id="dispute-refund-hint" className={cn("text-xs", tooMuch ? "font-semibold text-danger" : "text-muted-foreground")}>
        {tooMuch ? "Vượt quá số còn hoàn được. " : ""}
        Tối đa {formatMoney(refundable)}
        {alreadyRefunded > 0
          ? ` (khách trả ${formatMoney(paid)}, đã hoàn ${formatMoney(alreadyRefunded)} trước đó).`
          : " (toàn bộ số khách đã trả)."}
      </p>
    </div>
  );
}
