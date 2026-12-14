"use client";

import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import {
  BedDouble,
  CircleCheck,
  DoorOpen,
  Download,
  FileSpreadsheet,
  RefreshCw,
  Sparkles,
  TriangleAlert,
  UploadCloud,
  X,
  type LucideIcon,
} from "lucide-react";
import type { HotelImportResult } from "@stayreco/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { getApiErrorCode, getApiErrorDetails, getApiErrorMessage } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import * as partnerService from "@/services/partner.service";
import { partnerKeys, usePartnerMutation } from "../api/partner-queries";
import { FormAlert, usePartnerActions, usePartnerHotel } from "../components";
import { saveFile } from "../dashboard/ExportExcelButton";
import { verificationFieldLabel } from "../lib/labels";

/** Same limit as the backend's spreadsheet upload rule. */
const MAX_BYTES = 2 * 1024 * 1024;

const sheets = [
  { name: "Khách sạn", description: "Tên, địa chỉ, liên hệ, giờ nhận/trả phòng, chính sách" },
  { name: "Loại phòng", description: "Mỗi dòng một loại phòng: giá, sức chứa, giường, diện tích" },
  { name: "Phòng", description: "Mỗi dòng một dãy số phòng, ví dụ 101-110, 115" },
  { name: "Danh mục", description: "Đánh dấu ✓ tiện ích cho khách sạn và từng loại phòng" },
  { name: "Xác minh", description: "Pháp nhân, tài khoản nhận tiền, cơ sở lưu trú (có thể để trống một phần)" },
  { name: "Danh mục giường", description: "Tên loại giường để ghi ở cột Giường, ví dụ Giường đôi x1" },
];

type CellProblem = { sheet: string; cell: string; message: string };

/**
 * `details[].field` is `<sheet>!<cell>`; the cell is empty for a problem with the whole sheet, and the sheet too for a
 * problem with the whole file (a workbook that cannot be read).
 */
function toProblems(error: unknown): CellProblem[] {
  return getApiErrorDetails(error).map((detail) => {
    const field = detail.field ?? "";
    const at = field.lastIndexOf("!");
    return at < 0
      ? { sheet: "", cell: "", message: detail.message }
      : { sheet: field.slice(0, at), cell: field.slice(at + 1), message: detail.message };
  });
}

function groupBySheet(problems: CellProblem[]) {
  const groups = new Map<string, CellProblem[]>();
  for (const problem of problems) {
    groups.set(problem.sheet, [...(groups.get(problem.sheet) ?? []), problem]);
  }
  return [...groups.entries()];
}

function importErrorMessage(error: unknown, isReimport: boolean) {
  const code = getApiErrorCode(error);
  if (code === "UPLOAD_INVALID_FILE") {
    return "File không phải là file Excel (.xlsx) hợp lệ. Hãy tải file mẫu và điền lại.";
  }
  if (code === "HOTEL_STATUS_CONFLICT" && isReimport) {
    return "Chỉ nhập lại được khi khách sạn còn là bản nháp và chưa có đặt phòng.";
  }
  return getApiErrorMessage(error);
}

function formatSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Onboarding by Excel (docs/api/partner.md "Import from Excel"): download the workbook, upload it filled in. The file
 * is checked at once (`dryRun`), so the partner sees every problem cell by cell before anything is written; the import
 * itself creates a DRAFT hotel, or, with `hotel`, replaces that draft hotel's details and rooms.
 */
export function ImportHotelDialog({
  open,
  onOpenChange,
  hotel,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Import again over this DRAFT hotel; omitted to create a new one. */
  hotel?: { id: string; name: string };
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* minmax(0,1fr): the dialog is a grid, and a long file name (nowrap) would otherwise widen it past the screen. */}
      <DialogContent className="max-h-[90dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto overflow-x-hidden sm:max-w-2xl">
        {open && <ImportHotelFlow hotel={hotel} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function ImportHotelFlow({ hotel, onDone }: { hotel?: { id: string; name: string }; onDone: () => void }) {
  const isReimport = !!hotel;
  const { selectHotel } = usePartnerHotel();
  const { showNotice } = usePartnerActions();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File>();
  const [fileError, setFileError] = useState<string>();
  const [dragging, setDragging] = useState(false);
  const [check, setCheck] = useState<HotelImportResult>();
  const [problems, setProblems] = useState<CellProblem[]>([]);
  const [checkError, setCheckError] = useState<string>();
  const [importError, setImportError] = useState<string>();

  const template = usePartnerMutation(partnerService.downloadHotelImportTemplate, {
    invalidate: () => [],
    onSuccess: ({ file: workbook, fileName }) => saveFile(workbook, fileName),
  });

  const dryRun = usePartnerMutation(
    (workbook: File) => partnerService.importHotelWorkbook(workbook, { dryRun: true, hotelId: hotel?.id }),
    {
      invalidate: () => [],
      errorNotice: false,
      onSuccess: (result) => setCheck(result),
    },
  );

  const runImport = usePartnerMutation(
    (workbook: File) => partnerService.importHotelWorkbook(workbook, { dryRun: false, hotelId: hotel?.id }),
    {
      invalidate: () =>
        hotel
          ? [
              partnerKeys.hotels(),
              partnerKeys.hotel(hotel.id),
              partnerKeys.roomTypes(hotel.id),
              partnerKeys.roomsOf(hotel.id),
              partnerKeys.verificationDraft(hotel.id),
              partnerKeys.statsOf(hotel.id),
            ]
          : [partnerKeys.hotels()],
      errorNotice: false,
      onSuccess: (result) => {
        if (!isReimport && result.hotelId) selectHotel(result.hotelId);
        showNotice(
          isReimport
            ? `Đã cập nhật "${result.hotelName}" từ file Excel.`
            : `Đã tạo khách sạn "${result.hotelName}" ở dạng bản nháp. Bước tiếp theo: tải giấy tờ, hình ảnh lên rồi gửi duyệt.`,
        );
        onDone();
      },
    },
  );

  function reset() {
    setFile(undefined);
    setFileError(undefined);
    setCheck(undefined);
    setProblems([]);
    setCheckError(undefined);
    setImportError(undefined);
    dryRun.reset();
    runImport.reset();
  }

  function pick(next: File | undefined) {
    reset();
    if (!next) return;
    if (!next.name.toLowerCase().endsWith(".xlsx")) {
      setFileError("Chỉ nhận file Excel .xlsx. Hãy dùng file mẫu của StayReco.");
      return;
    }
    if (next.size > MAX_BYTES) {
      setFileError(`File ${formatSize(next.size)} vượt quá giới hạn 2 MB.`);
      return;
    }
    setFile(next);
    dryRun.mutate(next, {
      onError: (error) => {
        const cells = getApiErrorCode(error) === "VALIDATION_ERROR" ? toProblems(error) : [];
        if (cells.length > 0) setProblems(cells);
        else setCheckError(importErrorMessage(error, isReimport));
      },
    });
  }

  function onInput(event: ChangeEvent<HTMLInputElement>) {
    const next = event.target.files?.[0];
    event.target.value = "";
    pick(next);
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDragging(false);
    pick(event.dataTransfer.files?.[0]);
  }

  function submit() {
    if (!file || !check) return;
    setImportError(undefined);
    runImport.mutate(file, {
      onError: (error) => {
        // The workbook passed the check a moment ago; a problem now (a room number taken meanwhile) is shown the same way.
        const cells = getApiErrorCode(error) === "VALIDATION_ERROR" ? toProblems(error) : [];
        if (cells.length > 0) {
          setCheck(undefined);
          setProblems(cells);
        } else {
          setImportError(importErrorMessage(error, isReimport));
        }
      },
    });
  }

  const busy = dryRun.isPending || runImport.isPending;

  return (
    <>
      <DialogHeader>
        <DialogTitle>{isReimport ? "Nhập lại từ file Excel" : "Thêm khách sạn từ file Excel"}</DialogTitle>
        <DialogDescription>
          {hotel ? (
            <>
              Cập nhật <strong className="text-foreground">{hotel.name}</strong> bằng file Excel đã sửa. Chỉ áp dụng khi
              khách sạn còn là bản nháp và chưa có đặt phòng.
            </>
          ) : (
            <>
              Điền thông tin khách sạn, loại phòng, phòng và hồ sơ xác minh trong một file, thay cho việc nhập tay từng
              mục. Khách sạn được tạo ở dạng bản nháp; hình ảnh và giấy tờ bổ sung sau.
            </>
          )}
        </DialogDescription>
      </DialogHeader>

      {isReimport && (
        <div role="note" className="flex items-start gap-3 rounded-xl bg-warning-soft p-4 text-sm text-warning">
          <TriangleAlert size={18} className="mt-0.5 shrink-0" />
          <div className="space-y-1">
            <strong className="block">File sẽ thay thế dữ liệu hiện tại</strong>
            <p className="opacity-90">
              Thông tin chung, tiện ích, chính sách, danh sách phòng và thông tin xác minh được ghi đè theo file (ô để
              trống sẽ xoá giá trị cũ). Loại phòng trùng tên giữ nguyên ảnh; loại phòng không còn trong file bị xoá cùng
              ảnh. Ảnh khách sạn và giấy tờ đã tải lên không bị ảnh hưởng.
            </p>
          </div>
        </div>
      )}

      <ol className="space-y-5">
        <Step index={1} title={isReimport ? "Tải file mẫu (nếu cần)" : "Tải file mẫu"}>
          <ul className="grid gap-2 sm:grid-cols-2">
            {sheets.map((sheet) => (
              <li key={sheet.name} className="rounded-lg border border-border/70 px-3 py-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                  <FileSpreadsheet size={14} aria-hidden />
                  Sheet “{sheet.name}”
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{sheet.description}</span>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              disabled={template.isPending}
              onClick={() => template.mutate(false)}
            >
              {template.isPending && template.variables === false ? <Spinner /> : <Download />}
              Tải file mẫu trống
            </Button>
            <Button
              variant="ghost"
              disabled={template.isPending}
              onClick={() => template.mutate(true)}
            >
              {template.isPending && template.variables === true ? <Spinner /> : <Sparkles />}
              Tải file ví dụ đã điền sẵn
            </Button>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Tiện ích không cần gõ: chọn ✓ trong ô của sheet “Danh mục” (cột “Khách sạn” và một cột cho mỗi loại phòng).
            Sheet “Hướng dẫn” giải thích từng cột.
          </p>
        </Step>

        <Step index={2} title="Tải lên file đã điền">
          {!file ? (
            <label
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={cn(
                "flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors",
                dragging ? "border-primary bg-primary/5" : "border-border hover:border-primary/60 hover:bg-muted/40",
              )}
            >
              <span className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary">
                <UploadCloud size={22} aria-hidden />
              </span>
              <span className="text-sm font-semibold text-primary">Kéo thả file vào đây hoặc bấm để chọn</span>
              <span className="text-xs text-muted-foreground">File .xlsx, tối đa 2 MB</span>
              <input
                ref={inputRef}
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="sr-only"
                onChange={onInput}
              />
            </label>
          ) : (
            <div className="flex items-center gap-3 rounded-xl border border-border/70 p-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-success-soft text-success">
                <FileSpreadsheet size={20} aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-foreground">{file.name}</p>
                <p className="text-xs text-muted-foreground">{formatSize(file.size)}</p>
              </div>
              <Button variant="outline" size="sm" disabled={busy} onClick={() => inputRef.current?.click()}>
                <RefreshCw />
                Chọn file khác
              </Button>
              <Button variant="ghost" size="icon-sm" disabled={busy} onClick={reset} aria-label="Bỏ file này">
                <X />
              </Button>
              <input
                ref={inputRef}
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="sr-only"
                onChange={onInput}
              />
            </div>
          )}
          <div className="mt-3 space-y-3" aria-live="polite">
            <FormAlert message={fileError ?? checkError} />
            {dryRun.isPending && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Spinner /> Đang kiểm tra từng sheet…
              </p>
            )}
            {problems.length > 0 && <ProblemList problems={problems} />}
            {check && <CheckSummary result={check} isReimport={isReimport} />}
          </div>
        </Step>
      </ol>

      <FormAlert message={importError} />

      <DialogFooter>
        <Button variant="outline" disabled={runImport.isPending} onClick={onDone}>
          Huỷ
        </Button>
        <Button disabled={!check || busy} onClick={submit}>
          {runImport.isPending && <Spinner />}
          {isReimport ? "Ghi đè bằng file này" : "Tạo khách sạn"}
        </Button>
      </DialogFooter>
    </>
  );
}

function Step({ index, title, children }: { index: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
        {index}
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="mb-2 text-sm font-bold text-primary">{title}</h3>
        {children}
      </div>
    </li>
  );
}

/**
 * Every problem, grouped by sheet, with its cell: the partner fixes them in Excel and uploads again. A problem with the
 * whole file (unreadable workbook) has no sheet: it is said plainly, without a sheet heading.
 */
function ProblemList({ problems }: { problems: CellProblem[] }) {
  const fileProblems = problems.filter((problem) => !problem.sheet);
  const cellProblems = problems.filter((problem) => problem.sheet);

  if (cellProblems.length === 0) {
    return (
      <div role="alert" className="flex items-start gap-3 rounded-xl border border-danger/30 bg-danger-soft/60 p-4 text-sm">
        <TriangleAlert size={18} className="mt-0.5 shrink-0 text-danger" />
        <div className="min-w-0">
          <strong className="block text-danger">Không nhập được file này</strong>
          {fileProblems.map((problem, index) => (
            <p key={index} className="mt-1 break-words text-foreground">
              {problem.message}
            </p>
          ))}
          <p className="mt-2 text-xs text-muted-foreground">
            Hãy tải file mẫu ở bước 1, điền lại bằng Excel rồi lưu ở định dạng .xlsx. File tạo từ mẫu cũ, đổi đuôi hoặc
            xuất từ công cụ khác có thể không đọc được.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div role="alert" className="rounded-xl border border-danger/30 bg-danger-soft/60">
      <p className="flex items-start gap-2 px-4 pt-3 text-sm font-semibold text-danger">
        <TriangleAlert size={16} className="mt-0.5 shrink-0" />
        File có {problems.length} lỗi cần sửa. Chưa có dữ liệu nào được lưu.
      </p>
      <p className="px-4 pt-1 text-xs text-muted-foreground">Sửa các ô dưới đây trong Excel rồi tải file lên lại.</p>
      <div className="max-h-64 space-y-3 overflow-y-auto p-4">
        {fileProblems.map((problem, index) => (
          <p key={`file-${index}`} className="break-words text-sm text-foreground">
            {problem.message}
          </p>
        ))}
        {groupBySheet(cellProblems).map(([sheet, items]) => (
          <div key={sheet}>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Sheet “{sheet}” · {items.length} lỗi
            </p>
            <ul className="space-y-1">
              {items.map((item, index) => (
                <li key={`${item.cell}-${index}`} className="flex items-start gap-2 text-sm">
                  {item.cell && (
                    <span className="shrink-0 rounded bg-card px-1.5 py-0.5 font-mono text-xs font-semibold text-danger tabular-nums">
                      {item.cell}
                    </span>
                  )}
                  <span className="text-foreground">{item.message}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

function CheckSummary({ result, isReimport }: { result: HotelImportResult; isReimport: boolean }) {
  const stats: Array<{ icon: LucideIcon; label: string; value: number }> = [
    { icon: BedDouble, label: "Loại phòng", value: result.roomTypes },
    { icon: DoorOpen, label: "Phòng", value: result.rooms },
    { icon: Sparkles, label: "Tiện ích", value: result.amenities },
  ];

  return (
    <div className="space-y-3 rounded-xl border border-success/30 p-4">
      <div className="flex items-start gap-2 text-sm">
        <CircleCheck size={18} className="mt-0.5 shrink-0 text-success" />
        <div className="min-w-0">
          <strong className="block text-success">File hợp lệ, sẵn sàng {isReimport ? "cập nhật" : "tạo khách sạn"}</strong>
          <span className="block truncate text-foreground">{result.hotelName}</span>
        </div>
      </div>
      <dl className="grid grid-cols-3 gap-2">
        {stats.map((stat) => (
          <div key={stat.label} className="rounded-lg bg-muted/50 px-3 py-2">
            <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <stat.icon size={13} aria-hidden />
              {stat.label}
            </dt>
            <dd className="text-lg font-bold text-primary tabular-nums">{stat.value}</dd>
          </div>
        ))}
      </dl>
      {result.draft.missing.length > 0 && (
        <p className="rounded-lg bg-info-soft p-3 text-xs text-info">
          Hồ sơ xác minh còn thiếu {result.draft.missing.length} thông tin:{" "}
          {result.draft.missing.map(verificationFieldLabel).join(", ")}. Bạn vẫn có thể tạo khách sạn, rồi điền vào file và
          nhập lại (hoặc điền bằng form) trước khi gửi duyệt.
        </p>
      )}
      {result.warnings.length > 0 && (
        <details className="rounded-lg bg-warning-soft text-warning">
          <summary className="px-3 py-2 text-xs font-semibold">
            {result.warnings.length} lưu ý (không chặn việc nhập)
          </summary>
          <ul className="max-h-48 space-y-1 overflow-y-auto px-3 pb-3 text-xs">
            {result.warnings.map((warning, index) => (
              <li key={`${warning.sheet}-${warning.cell}-${index}`} className="flex items-start gap-2">
                <span className="shrink-0 font-mono font-semibold">
                  {warning.sheet}
                  {warning.cell && `!${warning.cell}`}
                </span>
                <span className="text-foreground">{warning.message}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
