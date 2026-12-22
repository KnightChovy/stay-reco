"use client";

import { useState, type ChangeEvent, type ReactNode } from "react";
import { Check, Copy, FileText, FileUp, Landmark, Trash2, X } from "lucide-react";
import { payoutPaidSchema, payoutRejectSchema, type ManagerPayout, type PayoutPaidInput } from "@stayreco/shared";
import { ReceiptPreview } from "@/components/common/ReceiptPreview";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { getApiErrorCode, getApiErrorDetails, validateWith } from "@/lib/api-error";
import * as managerService from "@/services/manager.service";
import { getManagerErrorMessage, managerKeys, useManagerMutation, usePayout } from "../api/manager-queries";
import { ErrorPanel, StatusBadge, useManagerActions } from "../components";
import { formatDateTime, formatMoney, formatWaiting, partnerStatusLabels, payoutStatusLabels } from "../lib/labels";

type Mode = "view" | "paid" | "reject";

/** What `POST /payouts/receipts` takes. */
const RECEIPT_TYPES = ["image/jpeg", "image/png", "application/pdf"];
const RECEIPT_MAX_BYTES = 10 * 1024 * 1024;

const rejectTemplates = [
  "Tài khoản thụ hưởng không nhận được tiền (sai số tài khoản hoặc đã đóng).",
  "Đối tác đang có hồ sơ vi phạm cần xử lý trước khi rút tiền.",
  "Số dư cần đối soát lại với các booking hoàn tiền gần đây.",
];

export function PayoutDetailDialog({
  payoutId,
  onOpenChange,
}: {
  payoutId: string | undefined;
  onOpenChange: (open: boolean) => void;
}) {
  const query = usePayout(payoutId);
  const payout = query.data;

  return (
    <Dialog open={!!payoutId} onOpenChange={onOpenChange}>
      <DialogContent fixedHeader className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Yêu cầu rút tiền{payout ? ` · ${payout.hotel.name}` : ""}</DialogTitle>
          <DialogDescription>
            Mỗi lần mở chi tiết, số tài khoản đầy đủ được ghi vào nhật ký kiểm toán.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {query.isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-32 w-full" />
            </div>
          ) : query.error || !payout ? (
            <ErrorPanel error={query.error} onRetry={() => void query.refetch()} />
          ) : (
            <PayoutDetail key={`${payout.id}-${payout.status}`} payout={payout} onDone={() => onOpenChange(false)} />
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

function PayoutDetail({ payout, onDone }: { payout: ManagerPayout; onDone: () => void }) {
  const [mode, setMode] = useState<Mode>("view");
  const [bankReference, setBankReference] = useState("");
  const [reason, setReason] = useState("");
  const [fieldError, setFieldError] = useState<string>();
  const [receipt, setReceipt] = useState<File>();
  const [receiptError, setReceiptError] = useState<string>();
  const [uploading, setUploading] = useState(false);
  const [conflict, setConflict] = useState<string>();
  const { showNotice } = useManagerActions();
  const status = payoutStatusLabels[payout.status];
  const partnerStatus = partnerStatusLabels[payout.partner.status];
  const pending = payout.status === "PENDING";

  const invalidate = () => [managerKeys.payoutQueue(), managerKeys.payout(payout.id)];
  const onError = (error: unknown) => {
    if (getApiErrorCode(error) === "PAYOUT_STATUS_CONFLICT") setConflict(getManagerErrorMessage(error));
  };
  const markPaid = useManagerMutation((input: PayoutPaidInput) => managerService.markPayoutPaid(payout.id, input), {
    invalidate,
    successMessage: (data) => `Đã ghi nhận chuyển ${formatMoney(data.amount)} cho ${data.hotel.name}.`,
    errorNotice: false,
    onSuccess: onDone,
  });
  const reject = useManagerMutation((text: string) => managerService.rejectPayout(payout.id, { reason: text }), {
    invalidate,
    successMessage: (data) => `Đã từ chối yêu cầu rút tiền của ${data.hotel.name}. Số tiền đã về số dư khả dụng.`,
    onSuccess: onDone,
  });
  const busy = uploading || markPaid.isPending || reject.isPending;

  function pickReceipt(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!RECEIPT_TYPES.includes(file.type) || file.size > RECEIPT_MAX_BYTES) {
      setReceipt(undefined);
      setReceiptError("Chỉ nhận JPG, PNG hoặc PDF, tối đa 10 MB.");
      return;
    }
    setReceipt(file);
    setReceiptError(undefined);
  }

  /** The receipt fileId the backend refuses (not this manager's upload): the manager picks the file again. */
  function onPaidError(error: unknown) {
    const receiptRefused =
      getApiErrorCode(error) === "VALIDATION_ERROR" &&
      getApiErrorDetails(error).some((detail) => detail.field === "receipt");
    if (receiptRefused) {
      setReceipt(undefined);
      setReceiptError("Tải lại ảnh bill.");
      return;
    }
    showNotice(getManagerErrorMessage(error), "error");
    onError(error);
  }

  async function submitPaid() {
    const result = validateWith(payoutPaidSchema, { bankReference });
    if (result.errors) {
      setFieldError("Nhập mã giao dịch ngân hàng (1–50 ký tự).");
      return;
    }
    setFieldError(undefined);
    setReceiptError(undefined);
    // The receipt is optional: upload it first and send its fileId, or send the reference alone.
    let fileId: string | undefined;
    if (receipt) {
      setUploading(true);
      try {
        ({ fileId } = await managerService.uploadPayoutReceipt(receipt));
      } catch (error) {
        setReceiptError(getManagerErrorMessage(error));
        return;
      } finally {
        setUploading(false);
      }
    }
    markPaid.mutate(
      { bankReference: result.data.bankReference, ...(fileId && { receipt: fileId }) },
      { onError: onPaidError },
    );
  }

  function submitReject() {
    const result = validateWith(payoutRejectSchema, { reason });
    if (result.errors) {
      setFieldError("Nhập lý do gửi cho đối tác (1–500 ký tự).");
      return;
    }
    setFieldError(undefined);
    reject.mutate(result.data.reason, { onError });
  }

  function changeMode(next: Mode) {
    setMode(next);
    setFieldError(undefined);
    setReceiptError(undefined);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl bg-muted p-4">
        <div>
          <p className="text-xs font-semibold text-muted-foreground">Số tiền rút</p>
          <p className="text-2xl font-bold tabular-nums text-primary">{formatMoney(payout.amount)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
          {payout.overdue && <StatusBadge tone="danger">Quá hạn xử lý</StatusBadge>}
        </div>
      </div>

      {conflict && (
        <p role="alert" className="rounded-xl bg-warning-soft p-3 text-sm text-warning">
          {conflict}
        </p>
      )}

      <section className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
        <Row label="Khách sạn">{payout.hotel.name}</Row>
        <Row label="Đối tác">
          <span className="flex flex-wrap items-center justify-end gap-2">
            {payout.partner.name}
            <StatusBadge tone={partnerStatus.tone}>{partnerStatus.label}</StatusBadge>
          </span>
        </Row>
        <Row label="Yêu cầu lúc">{formatDateTime(payout.requestedAt)}</Row>
        <Row label="Hạn xử lý">
          {formatDateTime(payout.dueBy)}
          {pending && <span className="block text-xs text-muted-foreground">Đã chờ {formatWaiting(payout.requestedAt)}</span>}
        </Row>
        {payout.decidedAt && <Row label="Xử lý lúc">{formatDateTime(payout.decidedAt)}</Row>}
        {payout.decidedBy && <Row label="Người xử lý">{payout.decidedBy.fullName}</Row>}
        {payout.bankReference && <Row label="Mã giao dịch">{payout.bankReference}</Row>}
        {payout.hasReceipt && (
          <Row label="Bill chuyển khoản">
            <ReceiptPreview
              className="ml-auto"
              queryKey={[...managerKeys.payout(payout.id), "receipt"]}
              load={() => managerService.getPayoutReceiptLink(payout.id)}
            />
          </Row>
        )}
        {payout.reason && <Row label="Lý do từ chối">{payout.reason}</Row>}
      </section>

      <section className="space-y-2 rounded-xl border p-4">
        <h3 className="flex items-center gap-2 text-sm font-bold text-primary">
          <Landmark className="size-4" aria-hidden />
          Tài khoản nhận tiền
        </h3>
        <dl className="space-y-2 text-sm">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">Ngân hàng</dt>
            <dd className="font-semibold">{payout.beneficiary.bankName}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">Số tài khoản</dt>
            <dd className="flex items-center gap-1 font-mono font-semibold">
              {payout.beneficiary.accountNumber}
              <CopyButton value={payout.beneficiary.accountNumber} label="Sao chép số tài khoản" />
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">Chủ tài khoản</dt>
            <dd className="flex items-center gap-1 font-semibold">
              {payout.beneficiary.accountHolder}
              <CopyButton value={payout.beneficiary.accountHolder} label="Sao chép tên chủ tài khoản" />
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">Số tiền</dt>
            <dd className="flex items-center gap-1 font-semibold tabular-nums">
              {formatMoney(payout.amount)}
              <CopyButton value={String(payout.amount)} label="Sao chép số tiền" />
            </dd>
          </div>
        </dl>
      </section>

      {pending && !conflict && (
        <div className="sticky bottom-0 -mx-1 space-y-3 border-t bg-popover px-1 pt-4">
          {mode === "paid" ? (
            <>
              <p className="text-xs text-muted-foreground">
                Chuyển khoản trong ứng dụng ngân hàng trước, rồi nhập mã giao dịch của lần chuyển đó.
              </p>
              <label className="grid gap-1.5 text-xs font-semibold">
                <span>
                  Mã giao dịch ngân hàng <span className="text-danger">*</span>
                </span>
                <Input
                  value={bankReference}
                  onChange={(event) => setBankReference(event.target.value)}
                  maxLength={50}
                  aria-required
                  aria-invalid={!!fieldError}
                  placeholder="FT26330123456789"
                />
              </label>
              {fieldError && <p role="alert" className="text-xs text-danger">{fieldError}</p>}
              <div className="grid gap-1.5">
                <span className="text-xs font-semibold">
                  Ảnh bill chuyển khoản <span className="font-normal text-muted-foreground">(không bắt buộc)</span>
                </span>
                {receipt ? (
                  <div className="flex items-center gap-2 rounded-lg border px-3 py-1 text-sm">
                    <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0 flex-1 truncate">{receipt.name}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-8"
                      aria-label={`Bỏ ${receipt.name}`}
                      onClick={() => setReceipt(undefined)}
                      disabled={busy}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                ) : (
                  <label className="inline-flex h-10 w-fit items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold text-primary hover:bg-muted">
                    <FileUp className="size-3.5" aria-hidden />
                    Chọn tệp
                    <input type="file" accept=".jpg,.jpeg,.png,.pdf" className="sr-only" onChange={pickReceipt} />
                  </label>
                )}
                <p className="text-xs text-muted-foreground">JPG, PNG hoặc PDF, tối đa 10 MB. Đối tác xem được tệp này.</p>
                {receiptError && <p role="alert" className="text-xs text-danger">{receiptError}</p>}
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => changeMode("view")} disabled={busy}>
                  Huỷ
                </Button>
                <Button onClick={() => void submitPaid()} disabled={busy}>
                  {(uploading || markPaid.isPending) && <Spinner />}
                  {uploading ? "Đang tải bill…" : "Xác nhận đã chuyển"}
                </Button>
              </div>
            </>
          ) : mode === "reject" ? (
            <>
              <div className="flex flex-wrap gap-1.5">
                {rejectTemplates.map((text) => (
                  <button
                    key={text}
                    type="button"
                    onClick={() => setReason(text)}
                    className="rounded-full border px-2.5 py-1 text-xs hover:bg-muted"
                  >
                    {text}
                  </button>
                ))}
              </div>
              <label className="grid gap-1.5 text-xs font-semibold">
                <span>
                  Lý do từ chối (gửi cho đối tác) <span className="text-danger">*</span>
                </span>
                <Textarea
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  maxLength={500}
                  rows={3}
                  aria-required
                  aria-invalid={!!fieldError}
                />
              </label>
              {fieldError && <p role="alert" className="text-xs text-danger">{fieldError}</p>}
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => changeMode("view")} disabled={busy}>
                  Huỷ
                </Button>
                <Button variant="destructive" onClick={submitReject} disabled={busy}>
                  {reject.isPending && <Spinner />}
                  Xác nhận từ chối
                </Button>
              </div>
            </>
          ) : (
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={() => changeMode("reject")}>
                <X />
                Từ chối
              </Button>
              <Button onClick={() => changeMode("paid")}>
                <Check />
                Đã chuyển tiền
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="text-right font-medium">{children}</span>
    </div>
  );
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={label} onClick={() => void copy()}>
      {copied ? <Check className="text-success" /> : <Copy />}
    </Button>
  );
}
