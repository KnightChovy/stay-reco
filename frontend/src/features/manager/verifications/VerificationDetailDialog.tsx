"use client";

import { useState, type ReactNode } from "react";
import { Check, CircleAlert, CircleCheck, ExternalLink, Eye, EyeOff, FilePenLine, RotateCcw, X } from "lucide-react";
import {
  REQUIRED_VERIFICATION_DOCUMENTS,
  verificationDecisionSchema,
  type VerificationRequest,
} from "@stayreco/shared";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { validateWith } from "@/lib/api-error";
import * as managerService from "@/services/manager.service";
import {
  getManagerErrorMessage,
  managerKeys,
  useManagerMutation,
  useVerificationRequest,
} from "../api/manager-queries";
import { ErrorPanel, StatusBadge, useManagerActions } from "../components";
import {
  documentTypeLabels,
  formatDateTime,
  formatWaiting,
  legalFieldLabels,
  propertyFieldLabels,
  verificationStatusLabels,
  verificationTypeLabels,
} from "../lib/labels";
import { PossibleDuplicates } from "./PossibleDuplicates";

/** Same limit as `reasonSchema` in @stayreco/shared. */
const REASON_MAX = 2000;

type ReasonAction = "reject" | "request-changes" | "reverification";

/**
 * Reject and request-changes do the same to the hotel (a first request sends it back to the partner to edit, docs/api/
 * manager.md); they differ in what the partner is told: "Bị từ chối" (the property does not qualify) or "Cần bổ sung"
 * (something can be fixed). The hints say which to pick.
 */
const reasonActions: Record<ReasonAction, { title: string; label: string; confirm: string; hint: string }> = {
  reject: {
    title: "Từ chối hồ sơ",
    label: "Lý do từ chối (gửi cho đối tác)",
    confirm: "Xác nhận từ chối",
    hint: "Dùng khi cơ sở không đủ điều kiện lên StayReco. Đối tác thấy “Bị từ chối”; hồ sơ lần đầu được trả lại để sửa và khách sạn chưa được bán.",
  },
  "request-changes": {
    title: "Yêu cầu bổ sung",
    label: "Nội dung cần bổ sung (gửi cho đối tác)",
    confirm: "Gửi yêu cầu bổ sung",
    hint: "Dùng khi hồ sơ thiếu hoặc sai ở chỗ sửa được. Đối tác thấy “Cần bổ sung”, sửa đúng các điểm bạn nêu rồi gửi lại.",
  },
  reverification: {
    title: "Yêu cầu tái xác minh",
    label: "Lý do tái xác minh (gửi cho đối tác)",
    confirm: "Gửi yêu cầu tái xác minh",
    hint: "Ví dụ giấy phép hết hạn. Khách sạn vẫn hoạt động trong lúc đối tác chuẩn bị hồ sơ.",
  },
};

/** Frequent reasons per decision, added as bullet lines; the manager can still edit the text freely. */
const reasonTemplates: Record<"reject" | "request-changes", string[]> = {
  // Things the partner fixes and sends again.
  "request-changes": [
    "Ảnh tài liệu mờ hoặc bị cắt, không đọc được",
    "Tên pháp nhân không khớp giấy chứng nhận đăng ký kinh doanh",
    "Giấy chứng nhận PCCC đã hết hiệu lực, cần bản còn hiệu lực",
    "Chủ tài khoản thụ hưởng không trùng tên pháp nhân hay người đại diện",
    "Địa chỉ cơ sở khác địa chỉ trên giấy phép",
  ],
  // The property itself does not qualify.
  reject: [
    "Ngành nghề trên giấy đăng ký kinh doanh không có kinh doanh lưu trú",
    "Giấy tờ có dấu hiệu bị chỉnh sửa hoặc giả mạo",
    "Cơ sở không đáp ứng điều kiện PCCC, ANTT để kinh doanh lưu trú",
    "Không xác minh được cơ sở có tồn tại tại địa chỉ đăng ký",
  ],
};

/** "CÔNG TY TNHH Sông Hàn" and "Cong ty TNHH Song Han" are the same name for the holder check. */
function normalizeName(value: string) {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
}

function CheckItem({ ok, children }: { ok: boolean; children: ReactNode }) {
  const Icon = ok ? CircleCheck : CircleAlert;
  return (
    <p
      className={`flex items-start gap-2 rounded-lg p-3 text-sm ${ok ? "bg-success-soft text-success" : "bg-warning-soft text-warning"}`}
    >
      <Icon size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

export function VerificationDetailDialog({
  requestId,
  onOpenChange,
}: {
  requestId: string | undefined;
  onOpenChange: (open: boolean) => void;
}) {
  const requestQuery = useVerificationRequest(requestId);
  const request = requestQuery.data;

  return (
    <Dialog open={!!requestId} onOpenChange={onOpenChange}>
      <DialogContent fixedHeader className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{request?.hotelName ?? "Hồ sơ xác minh"}</DialogTitle>
          <DialogDescription>
            {request
              ? `${verificationTypeLabels[request.requestType]} · gửi ${formatDateTime(request.submittedAt)}`
              : "Đang tải..."}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {requestQuery.isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-40 w-full" />
            </div>
          ) : requestQuery.error || !request ? (
            <ErrorPanel error={requestQuery.error} onRetry={() => void requestQuery.refetch()} />
          ) : (
            <VerificationDetail key={request.id} request={request} onDecided={() => onOpenChange(false)} />
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="wrap-break-word text-right font-medium">{children}</span>
    </div>
  );
}

/** MGR-18: fields shown masked until the reviewer asks to see them. */
const SENSITIVE_FIELDS = new Set(["representativeIdNumber"]);

/**
 * MGR-18: an ID or account number shown as "•••• 6789" with a button to reveal it, so the full number is not on screen
 * by default (screen sharing, someone looking over the shoulder) but can still be checked against the documents.
 * Display only: the API already sent the full value.
 */
function SensitiveValue({ value, label }: { value: string; label: string }) {
  const [shown, setShown] = useState(false);
  const masked = value.length > 4 ? `•••• ${value.slice(-4)}` : "••••";
  return (
    <span className="inline-flex items-center gap-1">
      <span className="font-mono tabular-nums">{shown ? value : masked}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={shown ? `Ẩn ${label.toLowerCase()}` : `Hiện ${label.toLowerCase()}`}
        aria-pressed={shown}
        title={shown ? "Ẩn" : "Hiện"}
        onClick={() => setShown((prev) => !prev)}
      >
        {shown ? <EyeOff /> : <Eye />}
      </Button>
    </span>
  );
}

/** Known keys first, in the wizard's order; anything else the backend sends is still shown. */
function FieldRows({ values, labels }: { values: Record<string, string>; labels: Record<string, string> }) {
  const keys = [
    ...Object.keys(labels).filter((key) => values[key]),
    ...Object.keys(values).filter((key) => !(key in labels) && values[key]),
  ];
  if (keys.length === 0) return <p className="py-1.5 text-sm text-muted-foreground">Không có thông tin.</p>;
  return keys.map((key) => (
    <Row key={key} label={labels[key] ?? key}>
      {SENSITIVE_FIELDS.has(key) ? (
        // Keyed by the value, so another request opens masked again.
        <SensitiveValue key={values[key]} value={values[key]} label={labels[key] ?? key} />
      ) : (
        values[key]
      )}
    </Row>
  ));
}

function VerificationDetail({ request, onDecided }: { request: VerificationRequest; onDecided: () => void }) {
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [reasonAction, setReasonAction] = useState<ReasonAction>();
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string>();
  const status = verificationStatusLabels[request.status];
  const isPending = request.status === "PENDING";

  const invalidate = () => [managerKeys.verificationQueue(), managerKeys.verification(request.id)];
  const approve = useManagerMutation(() => managerService.approveVerification(request.id), {
    invalidate,
    successMessage: (result) => `Đã duyệt hồ sơ ${result.hotelName}. Đối tác nhận kết quả qua email.`,
    onSuccess: onDecided,
  });
  const decide = useManagerMutation(
    ({ action, text }: { action: ReasonAction; text: string }) =>
      action === "reject"
        ? managerService.rejectVerification(request.id, text)
        : action === "request-changes"
          ? managerService.requestVerificationChanges(request.id, text)
          : managerService.requestReverification(request.hotelId, text),
    {
      invalidate,
      successMessage: (result, { action }) =>
        action === "reject"
          ? `Đã từ chối hồ sơ ${result.hotelName}. Đối tác nhận lý do qua email.`
          : action === "request-changes"
            ? `Đã yêu cầu ${result.hotelName} bổ sung hồ sơ.`
            : `Đã yêu cầu ${result.hotelName} tái xác minh.`,
      onSuccess: onDecided,
    },
  );
  const busy = approve.isPending || decide.isPending;

  function openReason(action: ReasonAction) {
    setReasonAction(action);
    setReason("");
    setReasonError(undefined);
  }

  function submitReason() {
    if (!reasonAction) return;
    const result = validateWith(verificationDecisionSchema, { reason });
    if (result.errors) {
      setReasonError(result.errors.reason);
      return;
    }
    setReasonError(undefined);
    decide.mutate({ action: reasonAction, text: result.data.reason });
  }

  const reasonForm = reasonAction && reasonActions[reasonAction];
  const missingDocuments = REQUIRED_VERIFICATION_DOCUMENTS.filter(
    (type) => !request.documents.some((document) => document.documentType === type),
  );
  const legalName = request.legal.legalName ?? "";
  const representative = request.legal.representativeName ?? "";
  const holder = request.beneficiary ? normalizeName(request.beneficiary.accountHolder) : "";
  // A household business (hộ kinh doanh) is paid into its representative's own account: that is the same person, not a
  // red flag. Only an account under a third name is flagged; the manager decides.
  const holderIsRepresentative = !!holder && !!representative && holder === normalizeName(representative);
  const holderMismatch =
    !!request.beneficiary && !!legalName && holder !== normalizeName(legalName) && !holderIsRepresentative;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
        {isPending ? (
          <span className="text-xs text-muted-foreground">Đã chờ {formatWaiting(request.submittedAt)}</span>
        ) : (
          <span className="text-xs text-muted-foreground">Xử lý lúc {formatDateTime(request.reviewedAt)}</span>
        )}
      </div>

      {request.reason && (
        <div className="rounded-xl bg-muted p-3 text-sm">
          <p className="font-semibold">Lý do đã gửi đối tác</p>
          <p className="mt-1 whitespace-pre-line">{request.reason}</p>
        </div>
      )}

      {isPending && (
        <section aria-label="Điểm cần kiểm tra" className="grid gap-2 sm:grid-cols-2">
          <CheckItem ok={missingDocuments.length === 0}>
            {missingDocuments.length === 0
              ? `Đủ ${REQUIRED_VERIFICATION_DOCUMENTS.length}/${REQUIRED_VERIFICATION_DOCUMENTS.length} tài liệu bắt buộc`
              : `Thiếu: ${missingDocuments.map((type) => documentTypeLabels[type]).join(", ")}`}
          </CheckItem>
          <CheckItem ok={!holderMismatch}>
            {holderMismatch
              ? "Chủ tài khoản thụ hưởng khác cả tên pháp nhân lẫn người đại diện, cần đối chiếu"
              : holderIsRepresentative && holder !== normalizeName(legalName)
                ? "Chủ tài khoản trùng người đại diện theo pháp luật"
                : "Chủ tài khoản khớp tên pháp nhân"}
          </CheckItem>
        </section>
      )}

      <PossibleDuplicates requestId={request.id} />

      <section className="grid gap-5 md:grid-cols-2">
        <div>
          <h3 className="mb-1 text-sm font-bold text-primary">Pháp nhân</h3>
          <div className="divide-y">
            <FieldRows values={request.legal} labels={legalFieldLabels} />
          </div>
        </div>
        <div className="space-y-5">
          <div>
            <h3 className="mb-1 text-sm font-bold text-primary">Tài khoản thụ hưởng</h3>
            {request.beneficiary ? (
              <div className="divide-y">
                <Row label="Ngân hàng">{request.beneficiary.bankName}</Row>
                <Row label="Số tài khoản">
                  <SensitiveValue
                    key={request.beneficiary.accountNumber}
                    value={request.beneficiary.accountNumber}
                    label="Số tài khoản"
                  />
                </Row>
                <Row label="Chủ tài khoản">{request.beneficiary.accountHolder}</Row>
              </div>
            ) : (
              <p className="py-1.5 text-sm text-muted-foreground">Không có thông tin.</p>
            )}
          </div>
          <div>
            <h3 className="mb-1 text-sm font-bold text-primary">Tài liệu</h3>
            {request.documents.length === 0 ? (
              <p className="py-1.5 text-sm text-muted-foreground">Không có tài liệu.</p>
            ) : (
              <ul className="space-y-1.5">
                {request.documents.map((document) => (
                  <li key={document.id} className="flex items-center justify-between gap-3 text-sm">
                    <DocumentLink documentId={document.id} label={documentTypeLabels[document.documentType]} />
                    <span className="shrink-0 text-xs text-muted-foreground">{formatDateTime(document.uploadedAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      <section>
        <h3 className="mb-1 text-sm font-bold text-primary">Cơ sở lưu trú</h3>
        <div className="divide-y">
          <FieldRows values={request.property} labels={propertyFieldLabels} />
        </div>
      </section>

      {/* The decision comes after reading the file, so it sits at the bottom and stays in view while scrolling. */}
      {(isPending || request.status === "APPROVED") && (
        <div className="sticky -bottom-4 z-10 -mx-4 -mb-4 space-y-3 border-t bg-popover p-4 shadow-[0_-8px_16px_-12px_rgb(32_43_54/25%)]">
          {isPending ? (
            <>
              <p className="text-sm text-muted-foreground">
                {request.requestType === "INITIAL"
                  ? "Duyệt hồ sơ lần đầu sẽ kích hoạt khách sạn và cho phép mở bán."
                  : "Hồ sơ cập nhật hoặc tái xác minh không làm thay đổi trạng thái khách sạn, dù kết quả thế nào."}{" "}
                Chọn “Yêu cầu bổ sung” khi hồ sơ sửa được, “Từ chối” khi cơ sở không đủ điều kiện.
              </p>
              {/* MGR-07: the decision reads left to right, the destructive one first and the primary one last, at the right. */}
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="destructive" onClick={() => openReason("reject")} disabled={busy}>
                  <X />
                  Từ chối
                </Button>
                <Button variant="outline" onClick={() => openReason("request-changes")} disabled={busy}>
                  <FilePenLine />
                  Yêu cầu bổ sung
                </Button>
                <Button onClick={() => setConfirmApprove(true)} disabled={busy}>
                  <Check />
                  Duyệt hồ sơ
                </Button>
              </div>
            </>
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <p className="flex-1 text-sm text-muted-foreground">
                Khách sạn đang hoạt động cần thẩm định lại (ví dụ giấy phép hết hạn)?
              </p>
              <Button variant="outline" onClick={() => openReason("reverification")} disabled={busy}>
                <RotateCcw />
                Yêu cầu tái xác minh
              </Button>
            </div>
          )}

          {reasonForm && (
            <div className="space-y-2 rounded-lg bg-muted/50 p-3">
              <p className="text-sm font-semibold text-primary">{reasonForm.title}</p>
              <label className="grid gap-1.5 text-xs font-semibold text-foreground">
                <span>
                  {reasonForm.label}
                  <span className="text-danger"> *</span>
                </span>
                <Textarea
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  maxLength={REASON_MAX}
                  rows={3}
                  autoFocus
                  aria-invalid={!!reasonError}
                />
              </label>
              {reasonAction !== "reverification" && (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lý do thường gặp">
                  {reasonTemplates[reasonAction].map((template) => (
                    <button
                      key={template}
                      type="button"
                      onClick={() => setReason((prev) => (prev.trim() ? `${prev.trimEnd()}\n- ${template}` : `- ${template}`))}
                      className="rounded-full border bg-card px-2.5 py-1 text-xs text-foreground hover:border-primary/40 hover:bg-primary/5"
                    >
                      + {template}
                    </button>
                  ))}
                </div>
              )}
              {reasonError ? (
                <p role="alert" className="text-xs text-danger">
                  {reasonError}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">{reasonForm.hint}</p>
              )}
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setReasonAction(undefined)} disabled={decide.isPending}>
                  Huỷ
                </Button>
                <Button
                  variant={reasonAction === "reject" ? "destructive" : "default"}
                  onClick={submitReason}
                  disabled={decide.isPending}
                >
                  {decide.isPending && <Spinner />}
                  {reasonForm.confirm}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      <AlertDialog open={confirmApprove} onOpenChange={setConfirmApprove}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Duyệt hồ sơ {request.hotelName}?</AlertDialogTitle>
            <AlertDialogDescription>
              {request.requestType === "INITIAL"
                ? "Khách sạn được duyệt nhưng chưa hiển thị với khách: đối tác tự mở bán. Đối tác nhận kết quả qua email."
                : "Hồ sơ được ghi nhận là đã duyệt; trạng thái khách sạn không đổi. Đối tác nhận kết quả qua email."}
            </AlertDialogDescription>
            {/* Repeated here so an open point is not approved by a quick click. */}
            {(missingDocuments.length > 0 || holderMismatch) && (
              <p role="alert" className="rounded-lg bg-warning-soft p-3 text-sm text-warning">
                Hồ sơ còn điểm cần kiểm tra:{" "}
                {[
                  missingDocuments.length > 0 && "thiếu tài liệu bắt buộc",
                  holderMismatch && "chủ tài khoản khác tên pháp nhân và người đại diện",
                ]
                  .filter(Boolean)
                  .join(", ")}
                .
              </p>
            )}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={approve.isPending}>Huỷ</AlertDialogCancel>
            <AlertDialogAction disabled={approve.isPending} onClick={() => approve.mutate(undefined, { onSettled: () => setConfirmApprove(false) })}
            >
              {approve.isPending && <Spinner />}
              Duyệt hồ sơ
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** Private file: ask for a fresh 5-minute signed link on every click. */
function DocumentLink({ documentId, label }: { documentId: string; label: string }) {
  const { showNotice } = useManagerActions();
  const [opening, setOpening] = useState(false);

  async function open() {
    // Open the tab inside the click handler, before awaiting, so the popup is not blocked.
    const tab = window.open("", "_blank");
    setOpening(true);
    try {
      const link = await managerService.getVerificationDocumentLink(documentId);
      if (tab) tab.location.href = link.url;
      else window.location.assign(link.url);
    } catch (error) {
      tab?.close();
      showNotice(getManagerErrorMessage(error), "error");
    } finally {
      setOpening(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void open()}
      disabled={opening}
      className="inline-flex items-center gap-1.5 text-left font-semibold text-primary hover:underline disabled:opacity-60"
    >
      {opening ? <Spinner className="size-3" /> : <ExternalLink size={14} />}
      {label}
    </button>
  );
}
