"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, CalendarDays, Loader2, Scale } from "lucide-react";
import { DISPUTE_LIMITS, type BookingDispute, type DisputeStatus } from "@stayreco/shared";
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
        {dispute.status === "OPEN" && <ResolveForm dispute={dispute} />}
      </ManagerPanel>
    </li>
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
