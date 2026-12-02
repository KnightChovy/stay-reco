"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  FileCheck2,
  History,
  MapPinned,
  ShieldCheck,
  Undo2,
  UploadCloud,
  type LucideIcon,
} from "lucide-react";
import {
  DocumentType,
  REQUIRED_VERIFICATION_DOCUMENTS,
  submitVerificationSchema,
  UPLOAD_RULES,
  type Hotel,
  type SubmitVerificationInput,
  type VerificationDraft,
  type VerificationRequest,
} from "@stayreco/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import {
  getApiErrorCode,
  getApiErrorMessage,
  getApiFieldErrors,
  validateWith,
  type FieldErrors,
} from "@/lib/api-error";
import { cn } from "@/lib/utils";
import * as partnerService from "@/services/partner.service";
import { partnerKeys, usePartnerMutation } from "../api/partner-queries";
import {
  FormAlert,
  FormField,
  PartnerPanel,
  SubmitButton,
  toOptionalNumber,
  toOptionalText,
  usePartnerActions,
  useUnsavedChanges,
} from "../components";
import { documentTypeLabels, formatDateTime, verificationFieldLabel } from "../lib/labels";
import { DocumentLink } from "./DocumentLink";

type LegalKey = keyof SubmitVerificationInput["legal"];
type BeneficiaryKey = keyof SubmitVerificationInput["beneficiary"];
type PropertyKey = keyof SubmitVerificationInput["property"];

type TextField<K extends string> = {
  key: K;
  label: string;
  required?: boolean;
  wide?: boolean;
  hint?: string;
  placeholder?: string;
  suggestions?: string[];
  inputMode?: "numeric" | "tel" | "email";
  uppercase?: boolean;
};

const legalFields: TextField<LegalKey>[] = [
  { key: "legalName", label: "Tên pháp nhân", required: true, wide: true },
  { key: "taxCode", label: "Mã số thuế", required: true, hint: "10 số, hoặc dạng 0123456789-001", inputMode: "numeric" },
  {
    key: "businessType",
    label: "Loại hình doanh nghiệp",
    required: true,
    suggestions: ["Công ty TNHH", "Công ty cổ phần", "Doanh nghiệp tư nhân", "Hộ kinh doanh"],
  },
  { key: "representativeName", label: "Người đại diện theo pháp luật", required: true },
  { key: "representativeTitle", label: "Chức danh", required: true, placeholder: "Giám đốc" },
  { key: "representativeIdNumber", label: "Số CCCD / hộ chiếu", required: true, uppercase: true },
  { key: "contactPhone", label: "Điện thoại liên hệ", required: true, inputMode: "tel" },
  { key: "notificationEmail", label: "Email nhận kết quả", required: true, inputMode: "email", hint: "Kết quả thẩm định được gửi tới email này." },
];

const beneficiaryFields: TextField<BeneficiaryKey>[] = [
  { key: "bankName", label: "Ngân hàng", required: true },
  { key: "accountNumber", label: "Số tài khoản", required: true, inputMode: "numeric" },
  { key: "accountHolder", label: "Chủ tài khoản", required: true, wide: true },
];

const propertyFields: TextField<Exclude<PropertyKey, "starRating" | "surveyNotes">>[] = [
  { key: "tradeName", label: "Tên thương mại", required: true },
  {
    key: "propertyType",
    label: "Loại hình lưu trú",
    required: true,
    suggestions: ["Khách sạn", "Resort", "Căn hộ dịch vụ", "Homestay", "Nhà nghỉ"],
  },
  { key: "physicalRooms", label: "Số phòng vật lý", required: true, inputMode: "numeric" },
  { key: "propertyManager", label: "Người quản lý cơ sở", required: true },
  { key: "licensedAddress", label: "Địa chỉ theo giấy phép", required: true, wide: true },
  { key: "landmark", label: "Mốc nhận diện", placeholder: "Đối diện cầu Rồng" },
  { key: "frontDeskHours", label: "Giờ lễ tân", placeholder: "24/7" },
];

const documentSlots: DocumentType[] = [
  DocumentType.BUSINESS_LICENSE,
  DocumentType.FIRE_SAFETY,
  DocumentType.SECURITY_CERTIFICATE,
  DocumentType.OTHER,
];

const steps: Array<{ title: string; subtitle: string; icon: LucideIcon; description: string }> = [
  { title: "Pháp nhân", subtitle: "Doanh nghiệp & tài khoản", icon: Building2, description: "Phải trùng khớp với giấy chứng nhận đăng ký kinh doanh. Tài khoản thụ hưởng dùng để nhận tiền đối soát." },
  { title: "Cơ sở", subtitle: "Thông tin lưu trú", icon: MapPinned, description: "Xác nhận vị trí, quy mô và người chịu trách nhiệm vận hành thực tế." },
  { title: "Tài liệu", subtitle: "Hồ sơ pháp lý", icon: FileCheck2, description: "PDF, JPG hoặc PNG, tối đa 10 MB. Mỗi tài liệu là một tệp riêng." },
  { title: "Xác nhận", subtitle: "Rà soát & gửi", icon: ShieldCheck, description: "Rà soát lần cuối trước khi chuyển hồ sơ tới chuyên viên StayReco." },
];

type Values = {
  legal: Record<LegalKey, string>;
  beneficiary: Record<BeneficiaryKey, string>;
  property: Record<PropertyKey, string>;
};

type PreviousDocument = { documentId: string; fileId: string; uploadedAt: string };

type DocumentSlot = {
  fileId?: string;
  fileName?: string;
  uploading?: boolean;
  error?: string;
  /** The file sent with the previous request: kept (its `fileId` sent again) until the partner replaces it. */
  previous?: PreviousDocument;
};

type DocumentSlots = Partial<Record<DocumentType, DocumentSlot>>;

/** A re-submission starts with the previous request's files; a backend without `fileId` leaves them to upload again. */
function initialDocuments(previous?: VerificationRequest): DocumentSlots {
  const slots: DocumentSlots = {};
  for (const doc of previous?.documents ?? []) {
    if (!doc.fileId || !documentSlots.includes(doc.documentType)) continue;
    const kept = { documentId: doc.id, fileId: doc.fileId, uploadedAt: doc.uploadedAt };
    slots[doc.documentType] = { fileId: doc.fileId, previous: kept };
  }
  return slots;
}

const keepsPrevious = (slot?: DocumentSlot) => !!slot?.previous && slot.fileId === slot.previous.fileId;

/**
 * Starts from the previous request (full detail) when re-submitting, otherwise from the verification draft imported
 * from Excel, then from the hotel's own data for what neither gives.
 */
function initialValues(hotel: Hotel, email: string, previous?: VerificationRequest, draft?: VerificationDraft): Values {
  const pick = <K extends string>(keys: K[], source: Record<string, unknown> | null | undefined, fallback: Partial<Record<K, string>>) =>
    Object.fromEntries(
      keys.map((key) => [key, source?.[key] != null ? String(source[key]) : (fallback[key] ?? "")]),
    ) as Record<K, string>;

  return {
    legal: pick(legalFields.map((field) => field.key), previous?.legal ?? draft?.legal, {
      contactPhone: hotel.phone ?? "",
      notificationEmail: email,
    }),
    beneficiary: pick(beneficiaryFields.map((field) => field.key), previous?.beneficiary ?? draft?.beneficiary, {}),
    property: pick(
      [...propertyFields.map((field) => field.key), "starRating", "surveyNotes"] as PropertyKey[],
      previous?.property ?? draft?.property,
      {
        tradeName: hotel.name,
        propertyType: "Khách sạn",
        starRating: hotel.starRating?.toString() ?? "",
        physicalRooms: hotel.roomConfig?.totalRooms.toString() ?? "",
        licensedAddress: `${hotel.address}, ${hotel.city}`,
      },
    ),
  };
}

function stepOfField(path: string) {
  if (path.startsWith("legal") || path.startsWith("beneficiary")) return 0;
  if (path.startsWith("property")) return 1;
  if (path.startsWith("documents")) return 2;
  return 3;
}

export function VerificationWizard({
  hotel,
  email,
  previous,
  draft,
  onSubmitted,
}: {
  hotel: Hotel;
  email: string;
  previous?: VerificationRequest;
  /** Imported from the Excel workbook; used only when there is no previous request. */
  draft?: VerificationDraft;
  onSubmitted: () => void;
}) {
  const { showNotice } = usePartnerActions();
  const [step, setStep] = useState(0);
  const [initial] = useState(() => initialValues(hotel, email, previous, draft));
  const [values, setValues] = useState(initial);
  const [initialDocs] = useState(() => initialDocuments(previous));
  const [documents, setDocuments] = useState(initialDocs);
  const [commitment, setCommitment] = useState(false);
  const documentsChanged = documentSlots.some(
    (type) => (documents[type]?.fileId ?? null) !== (initialDocs[type]?.fileId ?? null),
  );
  // Typed fields and uploaded files would be lost on leaving: the request is only stored when it is sent.
  useUnsavedChanges(JSON.stringify(values) !== JSON.stringify(initial) || documentsChanged);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string>();
  const rootRef = useRef<HTMLDivElement>(null);

  const submit = usePartnerMutation(
    (input: SubmitVerificationInput) => partnerService.submitVerification(hotel.id, input),
    {
      invalidate: () => [partnerKeys.verifications(hotel.id), partnerKeys.hotel(hotel.id), partnerKeys.hotels()],
      successMessage: "Đã gửi hồ sơ xác minh. StayReco sẽ phản hồi qua email.",
      errorNotice: false,
      onSuccess: onSubmitted,
    },
  );

  const setField = <G extends keyof Values>(group: G, key: keyof Values[G] & string, value: string) =>
    setValues((prev) => ({ ...prev, [group]: { ...prev[group], [key]: value } }));

  function buildBody() {
    const { property } = values;
    return {
      legal: values.legal,
      beneficiary: values.beneficiary,
      property: {
        tradeName: property.tradeName,
        propertyType: property.propertyType,
        starRating: toOptionalNumber(property.starRating),
        physicalRooms: toOptionalNumber(property.physicalRooms),
        propertyManager: property.propertyManager,
        licensedAddress: property.licensedAddress,
        landmark: toOptionalText(property.landmark),
        frontDeskHours: toOptionalText(property.frontDeskHours),
        surveyNotes: toOptionalText(property.surveyNotes),
      },
      documents: documentSlots
        .filter((type) => documents[type]?.fileId)
        .map((type) => ({ documentType: type, fileId: documents[type]!.fileId! })),
      commitment,
    };
  }

  /** Checks only the current step so the partner is not shown errors for steps not reached yet. */
  function validateStep(index: number): boolean {
    const body = buildBody();
    let stepErrors: FieldErrors = {};
    // The schema is strict and `pick` keeps it strict: pass only the picked keys, or the other groups are reported as
    // unrecognized keys on the root, an error no field shows, and the step silently refuses to advance.
    if (index === 0) {
      stepErrors =
        validateWith(submitVerificationSchema.pick({ legal: true, beneficiary: true }), {
          legal: body.legal,
          beneficiary: body.beneficiary,
        }).errors ?? {};
    } else if (index === 1) {
      stepErrors = validateWith(submitVerificationSchema.pick({ property: true }), { property: body.property }).errors ?? {};
    } else if (index === 2) {
      for (const type of REQUIRED_VERIFICATION_DOCUMENTS) {
        if (!documents[type]?.fileId) stepErrors[`document.${type}`] = "Tài liệu bắt buộc.";
      }
      if (documentSlots.some((type) => documents[type]?.uploading)) {
        stepErrors.documents = "Vui lòng chờ tải tệp xong.";
      }
    }
    setErrors(stepErrors);
    return Object.keys(stepErrors).length === 0;
  }

  async function handleFile(type: DocumentType, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!(UPLOAD_RULES.document.mimeTypes as readonly string[]).includes(file.type)) {
      setDocuments((prev) => ({ ...prev, [type]: { ...prev[type], error: "Chỉ nhận tệp PDF, JPG hoặc PNG." } }));
      return;
    }
    if (file.size > UPLOAD_RULES.document.maxBytes) {
      setDocuments((prev) => ({ ...prev, [type]: { ...prev[type], error: "Tệp vượt quá 10 MB." } }));
      return;
    }
    // `previous` stays on the slot whatever happens, so the partner can go back to the file already sent.
    setDocuments((prev) => ({ ...prev, [type]: { previous: prev[type]?.previous, fileName: file.name, uploading: true } }));
    setErrors((prev) => ({ ...prev, [`document.${type}`]: "" }));
    try {
      const { fileId } = await partnerService.uploadVerificationDocument(file);
      setDocuments((prev) => ({ ...prev, [type]: { previous: prev[type]?.previous, fileId, fileName: file.name } }));
    } catch (error) {
      setDocuments((prev) => ({ ...prev, [type]: { previous: prev[type]?.previous, error: getApiErrorMessage(error) } }));
    }
  }

  function keepPrevious(type: DocumentType) {
    setDocuments((prev) => {
      const kept = prev[type]?.previous;
      return kept ? { ...prev, [type]: { fileId: kept.fileId, previous: kept } } : prev;
    });
    setErrors((prev) => ({ ...prev, [`document.${type}`]: "" }));
  }

  /** Brings the new step into view: on a long page the next step would otherwise start off screen. */
  function goTo(index: number) {
    setStep(index);
    requestAnimationFrame(() => rootRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  function revealFirstError() {
    requestAnimationFrame(() => {
      const invalid = rootRef.current?.querySelector<HTMLElement>('[aria-invalid="true"], [role="alert"]');
      invalid?.scrollIntoView({ behavior: "smooth", block: "center" });
      if (invalid?.matches("input, textarea, select")) invalid.focus({ preventScroll: true });
    });
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (step < steps.length - 1) {
      if (validateStep(step)) goTo(step + 1);
      else revealFirstError();
      return;
    }
    setFormError(undefined);
    const result = validateWith(submitVerificationSchema, buildBody());
    if (result.errors) {
      setErrors(result.errors);
      goTo(Math.min(...Object.keys(result.errors).map(stepOfField)));
      return;
    }
    setErrors({});
    submit.mutate(result.data, {
      onError: (error) => {
        const code = getApiErrorCode(error);
        const fieldErrors = getApiFieldErrors(error);
        setErrors(fieldErrors);
        setFormError(getApiErrorMessage(error));
        if (code === "VERIFICATION_PENDING") {
          showNotice(getApiErrorMessage(error), "error");
          onSubmitted();
        } else if (code === "VERIFICATION_DOCUMENTS_MISSING") {
          goTo(2);
        } else if (Object.keys(fieldErrors).length) {
          goTo(Math.min(...Object.keys(fieldErrors).map(stepOfField)));
        }
      },
    });
  }

  const renderField = <G extends "legal" | "beneficiary" | "property">(group: G, field: TextField<string>) => {
    const path = `${group}.${field.key}`;
    const listId = field.suggestions ? `verification-${field.key}-options` : undefined;
    return (
      <FormField
        key={path}
        label={field.label}
        required={field.required}
        hint={field.hint}
        error={errors[path]}
        className={field.wide ? "md:col-span-2" : undefined}
      >
        <Input
          value={(values[group] as Record<string, string>)[field.key]}
          onChange={(event) =>
            setField(group, field.key as keyof Values[G] & string, field.uppercase ? event.target.value.toUpperCase() : event.target.value)
          }
          inputMode={field.inputMode}
          type={field.inputMode === "email" ? "email" : field.inputMode === "tel" ? "tel" : "text"}
          placeholder={field.placeholder}
          list={listId}
          aria-invalid={!!errors[path] || undefined}
        />
        {listId && (
          <datalist id={listId}>
            {field.suggestions!.map((option) => (
              <option key={option} value={option} />
            ))}
          </datalist>
        )}
      </FormField>
    );
  };

  const current = steps[step];
  const StepIcon = current.icon;
  const requiredUploaded = REQUIRED_VERIFICATION_DOCUMENTS.filter((type) => documents[type]?.fileId).length;
  const hasPreviousDocuments = Object.values(initialDocs).some((slot) => slot?.previous);
  const keptCount = documentSlots.filter((type) => keepsPrevious(documents[type])).length;
  const newCount = documentSlots.filter((type) => documents[type]?.fileId && !keepsPrevious(documents[type])).length;
  // Starting from the approved request (an update of an active hotel) rather than one sent back for changes.
  const isUpdate = previous?.status === "APPROVED";
  const changedFields = (["legal", "beneficiary", "property"] as const).flatMap((group) =>
    Object.keys(values[group])
      .filter((key) => (values[group] as Record<string, string>)[key] !== (initial[group] as Record<string, string>)[key])
      .map((key) => verificationFieldLabel(`${group}.${key}`)),
  );
  const changedDocuments = documentSlots
    .filter((type) => (documents[type]?.fileId ?? null) !== (initialDocs[type]?.fileId ?? null))
    .map((type) => documentTypeLabels[type]);
  // Nothing changed since the previous request: an update has nothing to send; a re-submission is worth a second look.
  const unchanged = !!previous && changedFields.length === 0 && changedDocuments.length === 0;

  return (
    <div ref={rootRef} className="scroll-mt-24 space-y-5">
      <PartnerPanel className="p-3 sm:p-4">
        <p className="mb-2 px-1 text-xs font-semibold text-muted-foreground md:hidden">
          Bước {step + 1}/{steps.length}: {current.title}
        </p>
        <ol className="grid grid-cols-4 gap-2">
          {steps.map((item, index) => (
            <li
              key={item.title}
              aria-current={index === step ? "step" : undefined}
              aria-label={`Bước ${index + 1}: ${item.title}`}
              className={cn(
                "flex items-center justify-center gap-3 rounded-xl p-2 md:justify-start md:p-3",
                index === step
                  ? "bg-primary text-primary-foreground"
                  : index < step
                    ? "bg-success-soft text-success"
                    : "bg-muted text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "grid size-8 shrink-0 place-items-center rounded-full text-xs font-bold",
                  index === step ? "bg-card text-primary" : index < step ? "bg-success text-white" : "bg-card",
                )}
              >
                {index < step ? <Check size={15} /> : index + 1}
              </span>
              <div className="hidden min-w-0 md:block">
                <strong className="block text-sm">{item.title}</strong>
                <span className="text-[10px] opacity-75">{item.subtitle}</span>
              </div>
            </li>
          ))}
        </ol>
      </PartnerPanel>

      {/* Visible overflow: Card clips by default, which would keep the sticky step buttons inside the panel. */}
      <PartnerPanel className="overflow-visible! p-6">
        <form onSubmit={handleSubmit} noValidate>
          <div className="mb-6 flex gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <StepIcon size={21} />
            </span>
            <div>
              <h2 className="text-lg font-bold text-primary">{current.title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{current.description}</p>
            </div>
          </div>

          {step === 0 && (
            <div className="space-y-6">
              <div className="grid gap-4 md:grid-cols-2">{legalFields.map((field) => renderField("legal", field))}</div>
              <div>
                <h3 className="mb-3 text-sm font-bold text-primary">Tài khoản thụ hưởng</h3>
                <div className="grid gap-4 md:grid-cols-2">
                  {beneficiaryFields.map((field) => renderField("beneficiary", field))}
                </div>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="grid gap-4 md:grid-cols-2">
              {propertyFields.slice(0, 2).map((field) => renderField("property", field))}
              <FormField label="Hạng sao" error={errors["property.starRating"]}>
                <NativeSelect
                  value={values.property.starRating}
                  onChange={(event) => setField("property", "starRating", event.target.value)}
                  className="w-full"
                >
                  <NativeSelectOption value="">Chưa xếp hạng</NativeSelectOption>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <NativeSelectOption key={star} value={star}>
                      {star} sao
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </FormField>
              {propertyFields.slice(2).map((field) => renderField("property", field))}
              <FormField label="Hướng dẫn khảo sát" error={errors["property.surveyNotes"]} className="md:col-span-2">
                <Textarea
                  value={values.property.surveyNotes}
                  onChange={(event) => setField("property", "surveyNotes", event.target.value)}
                  rows={3}
                  maxLength={2000}
                  placeholder="Lối vào chính, khu vực đón khách, người liên hệ khi khảo sát..."
                />
              </FormField>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              {hasPreviousDocuments && (
                <div role="note" className="flex items-start gap-3 rounded-xl bg-info-soft p-4 text-sm text-info">
                  <History size={18} className="mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <strong className="block">
                      {isUpdate ? "Giấy tờ của hồ sơ đã duyệt được giữ lại" : "Giấy tờ đã nộp ở hồ sơ trước được giữ lại"}
                    </strong>
                    <p className="mt-1 opacity-90">
                      {isUpdate
                        ? "Chỉ thay giấy tờ có thay đổi (ví dụ giấy phép mới cấp lại)."
                        : "Chỉ cần thay những giấy tờ StayReco yêu cầu sửa."}{" "}
                      Tờ nào không thay sẽ được gửi lại đúng tệp cũ.
                    </p>
                    {previous?.reason && (
                      <p className="mt-2 whitespace-pre-line rounded-lg bg-card/70 p-3 text-xs text-foreground">
                        <span className="mb-1 block font-semibold text-danger">Góp ý của StayReco</span>
                        {previous.reason}
                      </p>
                    )}
                  </div>
                </div>
              )}
              {documentSlots.map((type) => {
                const slot = documents[type];
                const required = REQUIRED_VERIFICATION_DOCUMENTS.includes(type);
                const error = slot?.error || errors[`document.${type}`];
                const inputId = `verification-document-${type}`;
                const kept = keepsPrevious(slot);
                const replaced = !!slot?.previous && !kept;
                return (
                  <div key={type} className="flex flex-col gap-3 rounded-xl bg-muted p-4 sm:flex-row sm:items-center">
                    <span
                      className={cn(
                        "grid size-10 shrink-0 place-items-center rounded-xl",
                        slot?.fileId ? "bg-success-soft text-success" : "bg-brand-accent-soft text-brand-accent",
                      )}
                    >
                      {kept ? <History size={18} /> : slot?.fileId ? <FileCheck2 size={18} /> : <UploadCloud size={18} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <strong className="text-sm text-primary">
                        {documentTypeLabels[type]}
                        {required ? <span className="text-danger"> *</span> : <span className="font-normal text-muted-foreground"> (không bắt buộc)</span>}
                      </strong>
                      {kept && slot?.previous ? (
                        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <span>Giữ tệp đã nộp lúc {formatDateTime(slot.previous.uploadedAt)}</span>
                          <DocumentLink documentId={slot.previous.documentId} label="Xem tệp" />
                        </p>
                      ) : (
                        <p className="mt-1 truncate text-xs text-muted-foreground">
                          {slot?.uploading
                            ? `Đang tải ${slot.fileName}...`
                            : slot?.fileId
                              ? `${replaced ? "Tệp mới: " : ""}${slot.fileName}`
                              : replaced
                                ? "Tệp cũ đã bỏ, chưa có tệp mới"
                                : "Chưa có tệp"}
                        </p>
                      )}
                      {error && (
                        <p role="alert" className="mt-1 text-xs text-danger">
                          {error}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {replaced && !slot?.uploading && (
                        <Button type="button" variant="ghost" size="sm" onClick={() => keepPrevious(type)}>
                          <Undo2 />
                          Dùng lại tệp cũ
                        </Button>
                      )}
                      <input
                        id={inputId}
                        type="file"
                        accept={UPLOAD_RULES.document.mimeTypes.join(",")}
                        className="sr-only"
                        onChange={(event) => void handleFile(type, event)}
                        disabled={slot?.uploading}
                      />
                      <label
                        htmlFor={inputId}
                        className={cn(
                          "inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border bg-card px-2.5 text-[0.8rem] font-semibold text-primary hover:bg-primary/5",
                          slot?.uploading && "pointer-events-none opacity-50",
                        )}
                      >
                        {slot?.uploading ? <Spinner className="size-3.5" /> : <UploadCloud size={14} />}
                        {slot?.fileId ? "Thay tệp" : "Tải tệp lên"}
                      </label>
                    </div>
                  </div>
                );
              })}
              <FormAlert message={errors.documents} />
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3">
              <ReviewRow
                title="Pháp nhân & người đại diện"
                detail={`${values.legal.legalName} · MST ${values.legal.taxCode}`}
                onEdit={() => goTo(0)}
              />
              <ReviewRow
                title="Tài khoản thụ hưởng"
                detail={`${values.beneficiary.bankName} · ${values.beneficiary.accountHolder}`}
                onEdit={() => goTo(0)}
              />
              <ReviewRow
                title="Cơ sở lưu trú"
                detail={`${values.property.tradeName} · ${values.property.physicalRooms} phòng · ${values.property.licensedAddress}`}
                onEdit={() => goTo(1)}
              />
              <ReviewRow
                title="Tài liệu"
                detail={[
                  `${requiredUploaded}/${REQUIRED_VERIFICATION_DOCUMENTS.length} tài liệu bắt buộc`,
                  documents.OTHER?.fileId ? "có chứng nhận hạng sao" : "",
                  hasPreviousDocuments ? `${keptCount} giữ tệp cũ · ${newCount} tệp mới` : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
                onEdit={() => goTo(2)}
              />
              {previous && !unchanged && (
                <div className="rounded-xl border border-info/30 p-4 text-sm">
                  <strong className="text-primary">Thay đổi so với hồ sơ {isUpdate ? "đã duyệt" : "trước"}</strong>
                  {changedFields.length > 0 && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Thông tin: <span className="text-foreground">{changedFields.join(", ")}</span>
                    </p>
                  )}
                  {changedDocuments.length > 0 && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Giấy tờ: <span className="text-foreground">{changedDocuments.join(", ")}</span>
                    </p>
                  )}
                </div>
              )}
              {unchanged && (
                <p role="note" className="flex items-start gap-2 rounded-xl bg-warning-soft p-3 text-xs text-warning">
                  <History size={14} className="mt-0.5 shrink-0" />
                  {isUpdate
                    ? "Bạn chưa sửa mục nào so với hồ sơ đã duyệt. Sửa thông tin hoặc thay giấy tờ cần cập nhật rồi gửi."
                    : "Bạn chưa thay đổi gì so với hồ sơ trước. Hãy kiểm tra lại góp ý của StayReco trước khi gửi."}
                </p>
              )}
              <label className="mt-2 flex items-start gap-3 rounded-xl bg-brand-accent-soft p-4 text-sm">
                <Checkbox className="mt-0.5" checked={commitment} onCheckedChange={setCommitment} />
                <span>Tôi cam kết toàn bộ thông tin và hồ sơ tải lên là chính xác, đúng pháp luật.</span>
              </label>
              {errors.commitment && (
                <p role="alert" className="text-xs text-danger">
                  Bạn cần xác nhận cam kết trước khi gửi.
                </p>
              )}
              <FormAlert message={formError} />
            </div>
          )}

          {/* Sticks to the bottom of the viewport, so "Tiếp tục" stays at hand on a long step. */}
          <div className="sticky bottom-0 z-10 -mx-6 -mb-6 mt-7 flex items-center justify-between rounded-b-xl border-t bg-card/95 px-6 py-4 backdrop-blur">
            <Button type="button" variant="outline" disabled={step === 0} onClick={() => goTo(step - 1)}>
              <ChevronLeft />
              Quay lại
            </Button>
            {step < steps.length - 1 ? (
              <Button type="submit">
                Tiếp tục
                <ChevronRight />
              </Button>
            ) : (
              <SubmitButton pending={submit.isPending} disabled={!commitment || (isUpdate && unchanged)}>
                <ShieldCheck />
                Gửi hồ sơ thẩm định
              </SubmitButton>
            )}
          </div>
        </form>
      </PartnerPanel>
    </div>
  );
}

function ReviewRow({ title, detail, onEdit }: { title: string; detail: string; onEdit: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-muted p-4">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-success-soft text-success">
        <Check size={16} />
      </span>
      <div className="min-w-0 flex-1">
        <strong className="text-sm text-primary">{title}</strong>
        <p className="truncate text-xs text-muted-foreground">{detail}</p>
      </div>
      <Button type="button" variant="ghost" size="sm" onClick={onEdit}>
        Sửa
      </Button>
    </div>
  );
}
