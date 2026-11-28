"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, CalendarDays, Database, FileQuestion, Hotel, Loader2, Scale, User } from "lucide-react";
import {
  DISPUTE_LIMITS,
  type BookingDispute,
  type DisputeFacts,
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
import { DisputeSummary, disputeKeys } from "@/features/disputes";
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
export default function ManagerDisputes() {
  const [status, setStatus] = useState<DisputeStatus>("OPEN");
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: disputeKeys.queue(status, page),
    queryFn: () => disputesService.getDisputes({ status, page, pageSize: PAGE_SIZE }),
  });
  const disputes = query.data?.disputes ?? [];
  const meta = query.data?.meta;

  return (
    <div className="space-y-6">
      <ManagerTitle
        title="Khiếu nại đặt phòng"
        description="Khách báo khách sạn làm sai: không có phòng khi tới, bị ghi không đến, bị từ chối hoàn tiền. Tiền của đơn được giữ lại cho tới khi bạn phân xử."
      />

      <Tabs
        value={status}
        onValueChange={(value) => {
          setStatus(value as DisputeStatus);
          setPage(1);
        }}
      >
        <TabsList>
          <TabsTrigger value="OPEN">Chờ phân xử</TabsTrigger>
          <TabsTrigger value="RESOLVED_FOR_CUSTOMER">Khách đúng</TabsTrigger>
          <TabsTrigger value="RESOLVED_FOR_HOTEL">Khách sạn đúng</TabsTrigger>
        </TabsList>
      </Tabs>

      {query.error ? (
        <ErrorPanel error={query.error} onRetry={() => void query.refetch()} />
      ) : query.isLoading ? (
        <ManagerPanel className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Đang tải…
        </ManagerPanel>
      ) : disputes.length === 0 ? (
        <ManagerPanel className="p-8 text-center text-sm text-muted-foreground">
          {status === "OPEN" ? "Không có khiếu nại nào đang chờ." : "Chưa có khiếu nại nào ở mục này."}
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

function DisputeItem({ dispute }: { dispute: BookingDispute }) {
  return (
    <li>
      <ManagerPanel className="space-y-4 border-l-4 border-l-primary p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="font-mono text-sm font-bold text-primary">{dispute.bookingCode}</p>
            <p className="flex items-center gap-1.5 text-sm text-foreground">
              <Building2 className="size-4 text-muted-foreground" aria-hidden /> {dispute.hotelName} · khách{" "}
              {dispute.customerName}
            </p>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <CalendarDays className="size-3.5" aria-hidden /> {dispute.checkInDate} → {dispute.checkOutDate} · báo lúc{" "}
              {formatDateTime(dispute.createdAt)}
            </p>
          </div>
          <div className="text-right text-xs text-muted-foreground">
            <p>
              Khách đã trả <strong className="text-foreground">{formatMoney(dispute.paid)}</strong>
            </p>
            <p>
              Còn có thể hoàn <strong className="text-foreground">{formatMoney(dispute.refundable)}</strong>
            </p>
          </div>
        </div>
        <DisputeSummary dispute={dispute} viewer="manager" />
        {dispute.facts && <FactsPanel facts={dispute.facts} />}
        {dispute.status === "OPEN" && <RequestEvidenceForm dispute={dispute} />}
        {dispute.status === "OPEN" && <ResolveForm dispute={dispute} />}
      </ManagerPanel>
    </li>
  );
}

const SIDE = {
  CUSTOMER: { label: "Ủng hộ khách", icon: User, className: "bg-sky-50 text-sky-800 border-sky-200" },
  HOTEL: { label: "Ủng hộ khách sạn", icon: Hotel, className: "bg-violet-50 text-violet-800 border-violet-200" },
} as const;

/**
 * What the platform's own records say about the booking, each fact tagged with the side it supports, and the side
 * most of them point to. A hint to decide faster and the same way each time; the manager still decides.
 */
function FactsPanel({ facts }: { facts: DisputeFacts }) {
  const lean = facts.suggestion ? SIDE[facts.suggestion] : null;
  return (
    <div className="space-y-3 rounded-xl border border-border bg-background p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-bold text-foreground">
          <Database className="size-4 text-primary" aria-hidden /> Dữ kiện từ hệ thống
        </p>
        <span
          className={cn(
            "rounded-full border px-2.5 py-0.5 text-xs font-semibold",
            lean ? lean.className : "border-border bg-muted text-muted-foreground",
          )}
        >
          {lean ? `Dữ kiện nghiêng về ${facts.suggestion === "CUSTOMER" ? "khách" : "khách sạn"}` : "Dữ kiện chưa nghiêng về bên nào"}
        </span>
      </div>
      <ul className="space-y-2">
        {facts.lines.map((line) => {
          const side = line.favours ? SIDE[line.favours] : null;
          return (
            <li key={line.text} className="flex items-start gap-2 text-sm">
              {side ? (
                <span
                  className={cn(
                    "mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold",
                    side.className,
                  )}
                >
                  <side.icon className="size-3" aria-hidden /> {side.label}
                </span>
              ) : (
                <span className="mt-0.5 inline-flex shrink-0 rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
                  Thông tin
                </span>
              )}
              <span className="text-foreground">{line.text}</span>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted-foreground">
        Nguyên tắc: bên giữ hồ sơ (khách sạn giữ quầy lễ tân và phòng) phải chứng minh. Đây là gợi ý; bạn quyết định.
      </p>
    </div>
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
  const [amount, setAmount] = useState(String(dispute.refundable));
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const resolve = useMutation({
    mutationFn: () =>
      disputesService.resolveDispute(dispute.id, {
        decision: decision!,
        ...(decision === "CUSTOMER" ? { refundAmount: Number(amount) } : {}),
        note: note.trim(),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: disputeKeys.all }),
    onError: (err) => setError(getApiErrorMessage(err, "Không phân xử được. Vui lòng thử lại.")),
  });

  const submit = () => {
    setError(null);
    if (!decision) return setError("Chọn bên đúng.");
    if (decision === "CUSTOMER") {
      const value = Number(amount);
      if (!Number.isInteger(value) || value <= 0 || value > dispute.refundable) {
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
      {decision === "CUSTOMER" && (
        <label className="block space-y-1 text-sm">
          <span className="font-semibold text-foreground">Số tiền hoàn (đ)</span>
          <Input
            inputMode="numeric"
            value={amount}
            onChange={(event) => setAmount(event.target.value.replace(/\D/g, ""))}
            className="max-w-xs"
          />
        </label>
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
