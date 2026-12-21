"use client";

import { useState, type ChangeEvent, type DragEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  CircleCheck,
  CircleDashed,
  FileSpreadsheet,
  FileText,
  Landmark,
  MapPinned,
  PencilLine,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  UploadCloud,
  type LucideIcon,
} from "lucide-react";
import {
  DocumentType,
  HOTEL_PUBLISH_RULES,
  MAX_DRAFT_DOCUMENTS,
  REQUIRED_VERIFICATION_DOCUMENTS,
  UPLOAD_RULES,
  type DraftDocuments,
  type Hotel,
  type VerificationDraft,
} from "@stayreco/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { getApiErrorCode, getApiErrorDetails, getApiErrorMessage } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import * as partnerService from "@/services/partner.service";
import { partnerKeys, usePartnerMutation } from "../api/partner-queries";
import { ConfirmDialog, FormAlert, PartnerPanel, usePartnerActions } from "../components";
import { documentTypeLabels, formatDateTime, verificationFieldLabel } from "../lib/labels";
import { ListingPhotos } from "./ListingPhotos";

const documentTypes = Object.keys(documentTypeLabels) as DocumentType[];
const accept = UPLOAD_RULES.document.mimeTypes.join(",");

type DraftDocument = DraftDocuments["documents"][number];

const maskAccount = (value?: string) => (value ? `•••• ${value.slice(-4)}` : "");

/**
 * The verification request built from the Excel import (docs/api/partner.md "Documents of the draft"): the answers come
 * from the workbook, the documents are added here several at once (type guessed from the file name, fixed with a
 * select), the photos of the hotel and its room types too, then the draft is submitted as it is. Fields still missing are fixed by importing again or in the form.
 */
export function DraftSubmission({
  hotel,
  draft,
  onReimport,
  onUseForm,
}: {
  hotel: Hotel;
  draft: VerificationDraft;
  onReimport: () => void;
  onUseForm: () => void;
}) {
  const hotelId = hotel.id;
  const queryClient = useQueryClient();
  const { showNotice } = usePartnerActions();
  const [dragging, setDragging] = useState(false);
  const [pickError, setPickError] = useState<string>();
  const [uploadProblems, setUploadProblems] = useState<string[]>([]);
  // Files whose type the backend could not tell from the name: highlighted until the partner picks one.
  const [unguessed, setUnguessed] = useState<Set<string>>(new Set());
  const [pendingType, setPendingType] = useState<{ document: DraftDocument; type: DocumentType; replaces: DraftDocument }>();
  const [commitment, setCommitment] = useState(false);
  const [submitProblems, setSubmitProblems] = useState<string[]>([]);
  const [submitError, setSubmitError] = useState<string>();

  /** Every document call answers with the new list: write it into the draft so the page updates at once. */
  const applyDocuments = (next: DraftDocuments) =>
    queryClient.setQueryData<VerificationDraft>(partnerKeys.verificationDraft(hotelId), (current) =>
      current ? { ...current, documents: next.documents, missingDocuments: next.missingDocuments } : current,
    );

  const upload = usePartnerMutation((files: File[]) => partnerService.uploadDraftDocuments(hotelId, files), {
    invalidate: () => [partnerKeys.verificationDraft(hotelId)],
    errorNotice: false,
    onSuccess: (result) => {
      applyDocuments(result);
      const notGuessed = result.uploaded.filter((file) => !file.guessed).map((file) => file.id);
      setUnguessed((prev) => new Set([...prev, ...notGuessed]));
      const parts = [`Đã thêm ${result.uploaded.length} tệp.`];
      if (result.replaced.length) parts.push(`Đã thay tệp cũ: ${result.replaced.join(", ")}.`);
      if (notGuessed.length) parts.push(`${notGuessed.length} tệp chưa nhận ra loại, hãy chọn loại giấy tờ.`);
      showNotice(parts.join(" "));
    },
  });

  const changeType = usePartnerMutation(
    ({ documentId, documentType }: { documentId: string; documentType: DocumentType }) =>
      partnerService.changeDraftDocumentType(hotelId, documentId, { documentType }),
    {
      invalidate: () => [partnerKeys.verificationDraft(hotelId)],
      onSuccess: (result, { documentId }) => {
        applyDocuments(result);
        setUnguessed((prev) => {
          const next = new Set(prev);
          next.delete(documentId);
          return next;
        });
      },
    },
  );

  const remove = usePartnerMutation((documentId: string) => partnerService.removeDraftDocument(hotelId, documentId), {
    invalidate: () => [partnerKeys.verificationDraft(hotelId)],
    successMessage: "Đã xoá tệp khỏi hồ sơ.",
    onSuccess: applyDocuments,
  });

  const submit = usePartnerMutation(() => partnerService.submitVerificationDraft(hotelId), {
    invalidate: () => [
      partnerKeys.verificationDraft(hotelId),
      partnerKeys.verifications(hotelId),
      partnerKeys.hotel(hotelId),
      partnerKeys.hotels(),
      partnerKeys.statsOf(hotelId),
    ],
    successMessage: "Đã gửi hồ sơ xác minh. StayReco sẽ phản hồi qua email.",
    errorNotice: false,
  });

  function addFiles(list: FileList | null | undefined) {
    setPickError(undefined);
    setUploadProblems([]);
    const files = Array.from(list ?? []);
    if (files.length === 0) return;
    const wrongType = files.filter((file) => !(UPLOAD_RULES.document.mimeTypes as readonly string[]).includes(file.type));
    const tooBig = files.filter((file) => file.size > UPLOAD_RULES.document.maxBytes);
    if (wrongType.length) {
      setPickError(`Chỉ nhận PDF, JPG hoặc PNG: ${wrongType.map((file) => file.name).join(", ")}.`);
      return;
    }
    if (tooBig.length) {
      setPickError(`Mỗi tệp tối đa 10 MB: ${tooBig.map((file) => file.name).join(", ")}.`);
      return;
    }
    // A file of a type already in the draft replaces it, so only the hard cap can be checked here.
    if (files.length > MAX_DRAFT_DOCUMENTS) {
      setPickError(`Mỗi lần tải tối đa ${MAX_DRAFT_DOCUMENTS} tệp.`);
      return;
    }
    upload.mutate(files, {
      onError: (error) => {
        const details = getApiErrorDetails(error);
        if (getApiErrorCode(error) === "VALIDATION_ERROR" && details.length) {
          // `files.<i>`: two files of one type in this upload (message in Vietnamese); `files`: the draft is full.
          setUploadProblems(details.map((detail) => detail.message));
        } else {
          setPickError(getApiErrorMessage(error));
        }
      },
    });
  }

  function onInput(event: ChangeEvent<HTMLInputElement>) {
    addFiles(event.target.files);
    event.target.value = "";
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDragging(false);
    addFiles(event.dataTransfer.files);
  }

  function pickType(document: DraftDocument, type: DocumentType) {
    if (type === document.documentType) return;
    const replaces = type === "OTHER" ? undefined : draft.documents.find((item) => item.documentType === type);
    // The backend drops the draft's file already of that type: say so before it happens.
    if (replaces) setPendingType({ document, type, replaces });
    else changeType.mutate({ documentId: document.id, documentType: type });
  }

  function send() {
    setSubmitProblems([]);
    setSubmitError(undefined);
    submit.mutate(undefined, {
      onError: (error) => {
        const code = getApiErrorCode(error);
        if (code === "VALIDATION_ERROR") {
          setSubmitProblems(getApiErrorDetails(error).map((detail) => verificationFieldLabel(detail.field)));
        }
        setSubmitError(
          code === "VERIFICATION_DOCUMENTS_MISSING"
            ? "Còn thiếu giấy tờ bắt buộc. Tải đủ 3 giấy tờ rồi gửi lại."
            : code === "VALIDATION_ERROR"
              ? "Hồ sơ còn thiếu hoặc sai thông tin bắt buộc."
              : getApiErrorMessage(error),
        );
      },
    });
  }

  const busy = upload.isPending || changeType.isPending || remove.isPending;
  const fieldsReady = draft.missing.length === 0;
  const documentsReady = draft.missingDocuments.length === 0;
  const ready = fieldsReady && documentsReady;

  return (
    <div className="space-y-5">
      <PartnerPanel className="p-5">
        <div className="flex flex-wrap items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <FileSpreadsheet size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-bold text-primary">Hồ sơ xác minh từ file Excel</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {draft.updatedAt
                ? `Thông tin đã nhập từ file lúc ${formatDateTime(draft.updatedAt)}. `
                : ""}
              Tải giấy tờ lên, kiểm tra lại rồi gửi cho StayReco thẩm định.
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={onUseForm}>
            <PencilLine />
            Điền bằng form
          </Button>
        </div>
        <ol className="mt-4 grid gap-2 sm:grid-cols-3">
          <ProgressChip done={fieldsReady} label="Thông tin bắt buộc" detail={fieldsReady ? "Đã đủ" : `Thiếu ${draft.missing.length}`} />
          <ProgressChip
            done={documentsReady}
            label="Giấy tờ bắt buộc"
            detail={`${REQUIRED_VERIFICATION_DOCUMENTS.length - draft.missingDocuments.length}/${REQUIRED_VERIFICATION_DOCUMENTS.length}`}
          />
          <ProgressChip done={ready && commitment} label="Cam kết & gửi" detail={ready ? "Sẵn sàng" : "Chưa đủ điều kiện"} />
        </ol>
      </PartnerPanel>

      <Section index={1} title="Thông tin xác minh" description="Lấy từ sheet “Xác minh” của file Excel.">
        <div className="space-y-2">
          <SummaryRow
            icon={Building2}
            title="Pháp nhân & người đại diện"
            detail={join(draft.legal.legalName, draft.legal.taxCode && `MST ${draft.legal.taxCode}`, draft.legal.representativeName)}
          />
          <SummaryRow
            icon={Landmark}
            title="Tài khoản thụ hưởng"
            detail={join(draft.beneficiary.bankName, maskAccount(draft.beneficiary.accountNumber), draft.beneficiary.accountHolder)}
          />
          <SummaryRow
            icon={MapPinned}
            title="Cơ sở lưu trú"
            detail={join(
              draft.property.tradeName?.toString(),
              draft.property.physicalRooms != null && `${draft.property.physicalRooms} phòng`,
              draft.property.licensedAddress?.toString(),
            )}
          />
        </div>
        {fieldsReady ? (
          <p className="mt-3 flex items-center gap-2 text-sm text-success">
            <CircleCheck size={16} /> Đã đủ thông tin bắt buộc.
          </p>
        ) : (
          <div role="note" className="mt-3 rounded-xl bg-warning-soft p-4 text-sm text-warning">
            <strong className="flex items-center gap-2">
              <TriangleAlert size={16} /> Còn thiếu {draft.missing.length} thông tin bắt buộc
            </strong>
            <p className="mt-1 text-foreground">{draft.missing.map(verificationFieldLabel).join(", ")}.</p>
            <p className="mt-2 text-xs opacity-90">
              Điền vào sheet “Xác minh” rồi nhập lại file. Giấy tờ đã tải lên vẫn được giữ.
            </p>
            <Button variant="outline" size="sm" className="mt-3" onClick={onReimport}>
              <FileSpreadsheet />
              Nhập lại file Excel
            </Button>
          </div>
        )}
      </Section>

      <Section
        index={2}
        title="Giấy tờ pháp lý"
        description="Chọn nhiều tệp một lần. StayReco tự nhận loại giấy tờ theo tên tệp, ví dụ “GPKD.pdf”, “PCCC.pdf”, “ANTT.pdf”."
      >
        <ul className="mb-4 flex flex-wrap gap-2">
          {REQUIRED_VERIFICATION_DOCUMENTS.map((type) => {
            const missing = draft.missingDocuments.includes(type);
            return (
              <li
                key={type}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold",
                  missing ? "bg-muted text-muted-foreground" : "bg-success-soft text-success",
                )}
              >
                {missing ? <CircleDashed size={13} /> : <CircleCheck size={13} />}
                {documentTypeLabels[type]}
                <span className="sr-only">{missing ? ": chưa có" : ": đã có"}</span>
              </li>
            );
          })}
        </ul>

        <label
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn(
            "flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors",
            dragging ? "border-primary bg-primary/5" : "border-border hover:border-primary/60 hover:bg-muted/40",
            upload.isPending && "pointer-events-none opacity-60",
          )}
        >
          <span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary">
            {upload.isPending ? <Spinner /> : <UploadCloud size={20} aria-hidden />}
          </span>
          <span className="text-sm font-semibold text-primary">
            {upload.isPending ? "Đang tải lên…" : "Kéo thả giấy tờ vào đây hoặc bấm để chọn"}
          </span>
          <span className="text-xs text-muted-foreground">
            PDF, JPG, PNG · tối đa 10 MB mỗi tệp · {draft.documents.length}/{MAX_DRAFT_DOCUMENTS} tệp
          </span>
          <input type="file" multiple accept={accept} className="sr-only" onChange={onInput} disabled={upload.isPending} />
        </label>

        <div className="mt-3 space-y-2" aria-live="polite">
          <FormAlert message={pickError} />
          {uploadProblems.length > 0 && (
            <div role="alert" className="rounded-lg bg-danger-soft p-3 text-sm text-danger">
              <strong className="block">Chưa tải được, không tệp nào được lưu:</strong>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-foreground">
                {uploadProblems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {draft.documents.length > 0 && (
          <ul className="mt-4 space-y-2">
            {draft.documents.map((document) => {
              const needsType = unguessed.has(document.id);
              return (
                <li
                  key={document.id}
                  className={cn(
                    "flex flex-col gap-3 rounded-xl p-3 sm:flex-row sm:items-center",
                    needsType ? "bg-warning-soft ring-1 ring-warning/40" : "bg-muted",
                  )}
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-card text-primary">
                    <FileText size={18} aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-foreground" title={document.fileName}>
                      {document.fileName}
                    </p>
                    <p className={cn("text-xs", needsType ? "font-semibold text-warning" : "text-muted-foreground")}>
                      {needsType
                        ? "Chưa nhận ra loại giấy tờ từ tên tệp, hãy chọn loại."
                        : `Tải lên ${formatDateTime(document.uploadedAt)}`}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <NativeSelect
                      aria-label={`Loại giấy tờ của ${document.fileName}`}
                      value={document.documentType}
                      disabled={busy}
                      onChange={(event) => pickType(document, event.target.value as DocumentType)}
                      className="w-full sm:w-64"
                    >
                      {documentTypes.map((type) => (
                        <NativeSelectOption key={type} value={type}>
                          {documentTypeLabels[type]}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      disabled={busy}
                      onClick={() => remove.mutate(document.id)}
                      aria-label={`Xoá ${document.fileName}`}
                    >
                      {remove.isPending && remove.variables === document.id ? <Spinner /> : <Trash2 />}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section
        index={3}
        title="Hình ảnh"
        description={`Chọn khách sạn hoặc loại phòng rồi thả nhiều ảnh một lần. Không bắt buộc để gửi duyệt, nhưng cần ít nhất ${HOTEL_PUBLISH_RULES.minPhotos} ảnh khách sạn để mở bán.`}
      >
        <ListingPhotos hotel={hotel} />
      </Section>

      <Section index={4} title="Cam kết & gửi duyệt">
        <label className="flex items-start gap-3 rounded-xl bg-brand-accent-soft p-4 text-sm">
          <Checkbox className="mt-0.5" checked={commitment} onCheckedChange={setCommitment} />
          <span>Tôi cam kết toàn bộ thông tin và hồ sơ tải lên là chính xác, đúng pháp luật.</span>
        </label>
        <div className="mt-3 space-y-2">
          <FormAlert message={submitError} />
          {submitProblems.length > 0 && (
            <p className="text-xs text-muted-foreground">Cần bổ sung: {submitProblems.join(", ")}.</p>
          )}
        </div>
        <div className="mt-4 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground">
            {!fieldsReady
              ? "Bổ sung thông tin còn thiếu để gửi."
              : !documentsReady
                ? "Tải đủ 3 giấy tờ bắt buộc để gửi."
                : !commitment
                  ? "Đánh dấu cam kết để gửi."
                  : "Sau khi gửi, khách sạn chuyển sang chờ thẩm định (1–3 ngày làm việc)."}
          </p>
          <Button disabled={!ready || !commitment || submit.isPending || busy} onClick={send}>
            {submit.isPending ? <Spinner /> : <ShieldCheck />}
            Gửi hồ sơ thẩm định
          </Button>
        </div>
      </Section>

      {pendingType && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setPendingType(undefined)}
          title="Thay giấy tờ đang có?"
          description={
            <>
              Hồ sơ đã có “{pendingType.replaces.fileName}” là {documentTypeLabels[pendingType.type]}. Đổi “
              {pendingType.document.fileName}” sang loại này sẽ xoá tệp cũ.
            </>
          }
          confirmLabel="Thay tệp"
          destructive
          pending={changeType.isPending}
          onConfirm={() =>
            changeType.mutate(
              { documentId: pendingType.document.id, documentType: pendingType.type },
              { onSettled: () => setPendingType(undefined) },
            )
          }
        />
      )}
    </div>
  );
}

function join(...parts: Array<string | false | null | undefined>) {
  const text = parts.filter(Boolean).join(" · ");
  return text || "Chưa có thông tin";
}

function ProgressChip({ done, label, detail }: { done: boolean; label: string; detail: string }) {
  return (
    <li className={cn("flex items-center gap-2 rounded-xl px-3 py-2", done ? "bg-success-soft text-success" : "bg-muted")}>
      {done ? <CircleCheck size={16} className="shrink-0" /> : <CircleDashed size={16} className="shrink-0 text-muted-foreground" />}
      <span className="min-w-0">
        <span className={cn("block text-xs font-semibold", done ? "" : "text-foreground")}>{label}</span>
        <span className={cn("block text-xs", done ? "opacity-90" : "text-muted-foreground")}>{detail}</span>
      </span>
    </li>
  );
}

function Section({
  index,
  title,
  description,
  children,
}: {
  index: number;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <PartnerPanel className="p-5">
      <div className="mb-4 flex gap-3">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
          {index}
        </span>
        <div>
          <h3 className="font-bold text-primary">{title}</h3>
          {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
        </div>
      </div>
      {children}
    </PartnerPanel>
  );
}

function SummaryRow({ icon: Icon, title, detail }: { icon: LucideIcon; title: string; detail: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-muted p-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-card text-primary">
        <Icon size={17} aria-hidden />
      </span>
      <div className="min-w-0">
        <strong className="block text-sm text-primary">{title}</strong>
        <p className="truncate text-xs text-muted-foreground">{detail}</p>
      </div>
    </div>
  );
}
