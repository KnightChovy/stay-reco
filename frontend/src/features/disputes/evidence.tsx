"use client";

import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, FileText, ImageIcon, Loader2, Paperclip, X } from "lucide-react";
import {
  DISPUTE_LIMITS,
  UPLOAD_RULES,
  type BookingDispute,
  type DisputeEvidence,
  type DisputeReason,
  type DisputeSide,
} from "@stayreco/shared";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { getApiErrorMessage } from "@/lib/api-error";
import * as disputesService from "@/services/disputes.service";
import { disputeKeys } from "./keys";

/**
 * Proof files of a dispute (money-rules §7.4): what each side should send for each reason, the picker that uploads
 * them, the list that opens them through 5-minute links, and the form a side uses when StayReco asks for more.
 * Each side only ever sees its own files; the platform manager sees both.
 */

/** What helps each side, by reason: the proof that matches the claim (as card disputes ask). */
export const EVIDENCE_HINTS: Record<DisputeReason, Record<DisputeSide, string[]>> = {
  NO_ROOM: {
    CUSTOMER: [
      "Ảnh bạn ở quầy lễ tân hoặc trước khách sạn (ảnh chụp có giờ)",
      "Tin nhắn, email hoặc lịch sử cuộc gọi với khách sạn",
      "Hoá đơn khách sạn khác bạn phải thuê thay",
    ],
    HOTEL: [
      "Phiếu đăng ký hoặc sổ nhận phòng của đơn",
      "Sổ giao ca của lễ tân đêm đó",
      "Tình trạng phòng đêm đó (phòng nào trống, phòng nào đã giao)",
    ],
  },
  WRONG_NO_SHOW: {
    CUSTOMER: [
      "Ảnh bạn ở khách sạn trong ngày nhận phòng (ảnh chụp có giờ)",
      "Ảnh chụp màn hình vị trí của bạn hôm đó",
      "Tin nhắn hoặc lịch sử cuộc gọi với khách sạn",
    ],
    HOTEL: [
      "Ảnh trích từ camera sảnh trong khung giờ khách nói đã tới",
      "Sổ giao ca của lễ tân ngày hôm đó",
      "Tin nhắn hoặc cuộc gọi khách sạn đã liên hệ khách",
    ],
  },
  REFUND_REFUSED: {
    CUSTOMER: ["Ảnh chụp màn hình yêu cầu huỷ của bạn", "Tin nhắn với khách sạn về việc hoàn tiền"],
    HOTEL: ["Chứng từ đã hoàn tiền trước đó (nếu từ chối vì trùng)", "Bằng chứng gian lận (nếu từ chối vì nghi gian lận)"],
  },
  OTHER: {
    CUSTOMER: ["Ảnh, tin nhắn hoặc hoá đơn cho thấy điều đã xảy ra"],
    HOTEL: ["Hồ sơ của khách sạn về đơn này: sổ sách, tin nhắn, ảnh"],
  },
};

export function EvidenceHints({ reason, side }: { reason: DisputeReason; side: DisputeSide }) {
  return (
    <div className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
      <p className="font-semibold text-foreground">Nên đính kèm</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        {EVIDENCE_HINTS[reason][side].map((hint) => (
          <li key={hint}>{hint}</li>
        ))}
      </ul>
      <p className="mt-1">
        {side === "HOTEL"
          ? "Khách sạn giữ quầy lễ tân và phòng nên phải chứng minh: giải trình không kèm tệp chỉ được tính là lời nói."
          : "Không bắt buộc, nhưng bằng chứng giúp StayReco phân xử nhanh và chính xác hơn."}
      </p>
    </div>
  );
}

const sizeLabel = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
const timeLabel = (iso: string) =>
  new Date(iso).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });

export interface PickedFile {
  id: string;
  name: string;
  sizeBytes: number;
  contentType: string;
}

/**
 * Uploads each file as soon as it is picked (`POST /disputes/evidence`) and keeps the ids to send with the form.
 * Removing one only drops it from the form; an unsent upload is never attached.
 */
export function EvidencePicker({
  value,
  onChange,
  max = DISPUTE_LIMITS.evidencePerSubmission,
}: {
  value: PickedFile[];
  onChange: (files: PickedFile[]) => void;
  max?: number;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const allowed: readonly string[] = UPLOAD_RULES.document.mimeTypes;

  const pick = async (list: FileList | null) => {
    setError(null);
    const files = Array.from(list ?? []).slice(0, Math.max(0, max - value.length));
    if ((list?.length ?? 0) > files.length) setError(`Tối đa ${max} tệp mỗi lần gửi.`);
    let next = value;
    for (const file of files) {
      if (!allowed.includes(file.type)) {
        setError(`"${file.name}" không phải ảnh JPG, PNG hoặc PDF.`);
        continue;
      }
      if (file.size > UPLOAD_RULES.document.maxBytes) {
        setError(`"${file.name}" lớn hơn 10 MB.`);
        continue;
      }
      setUploading((n) => n + 1);
      try {
        const uploaded = await disputesService.uploadDisputeEvidence(file);
        next = [...next, { id: uploaded.id, name: file.name, sizeBytes: uploaded.sizeBytes, contentType: uploaded.contentType }];
        onChange(next);
      } catch (err) {
        setError(getApiErrorMessage(err, `Không tải lên được "${file.name}".`));
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (input.current) input.current.value = "";
  };

  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <ul className="space-y-1.5">
          {value.map((file) => (
            <li key={file.id} className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm">
              <FileIcon contentType={file.contentType} />
              <span className="min-w-0 flex-1 truncate text-foreground">{file.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{sizeLabel(file.sizeBytes)}</span>
              <button
                type="button"
                onClick={() => onChange(value.filter((f) => f.id !== file.id))}
                className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
                aria-label={`Bỏ ${file.name}`}
              >
                <X className="size-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={input}
        type="file"
        accept={allowed.join(",")}
        multiple
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => void pick(event.target.files)}
      />
      <Button
        type="button"
        variant="outline"
        className="gap-1.5"
        disabled={uploading > 0 || value.length >= max}
        onClick={() => input.current?.click()}
      >
        {uploading > 0 ? <Loader2 className="size-4 animate-spin" /> : <Paperclip className="size-4" />}
        {uploading > 0 ? "Đang tải lên…" : `Đính kèm ảnh hoặc PDF (${value.length}/${max})`}
      </Button>
      <p className="text-xs text-muted-foreground">JPG, PNG hoặc PDF, mỗi tệp tối đa 10 MB.</p>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function FileIcon({ contentType }: { contentType: string }) {
  const Icon = contentType === "application/pdf" ? FileText : ImageIcon;
  return <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />;
}

/** The files of one side, each opened through a 5-minute signed link in a new tab. */
export function EvidenceList({ bookingId, files }: { bookingId: string; files: DisputeEvidence[] }) {
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!files.length) return null;

  const open = async (file: DisputeEvidence) => {
    setError(null);
    setOpening(file.id);
    // Opened before the request so the browser does not treat it as an unrequested pop-up.
    const tab = window.open("", "_blank");
    try {
      const { url } = await disputesService.getDisputeEvidenceLink(bookingId, file.id);
      if (tab) {
        tab.opener = null;
        tab.location.href = url;
      } else {
        window.location.assign(url);
      }
    } catch (err) {
      tab?.close();
      setError(getApiErrorMessage(err, "Không mở được tệp."));
    } finally {
      setOpening(null);
    }
  };

  return (
    <div className="space-y-1.5">
      <ul className="flex flex-wrap gap-2">
        {files.map((file, index) => (
          <li key={file.id}>
            <button
              type="button"
              onClick={() => void open(file)}
              disabled={opening === file.id}
              title={`Mã kiểm tra SHA-256: ${file.sha256}`}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted"
            >
              {opening === file.id ? <Loader2 className="size-3.5 animate-spin" /> : <FileIcon contentType={file.contentType} />}
              Tệp {index + 1} · {sizeLabel(file.sizeBytes)} · gửi {timeLabel(file.uploadedAt)}
              <ExternalLink className="size-3 text-muted-foreground" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Shown to the side StayReco asked for more evidence: the manager's note, the deadline, and a note with up to 5 files.
 * Sending it closes the request.
 */
export function SupplementForm({ dispute, side }: { dispute: BookingDispute; side: DisputeSide }) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: () =>
      disputesService.supplementDispute(dispute.bookingId, {
        note: note.trim(),
        ...(files.length ? { evidence: files.map((f) => f.id) } : {}),
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(disputeKeys.ofBooking(dispute.bookingId), updated);
      void queryClient.invalidateQueries({ queryKey: disputeKeys.all });
    },
    onError: (err) => setError(getApiErrorMessage(err, "Không gửi được. Vui lòng thử lại.")),
  });
  const request = dispute.evidenceRequest;
  if (!request || request.from !== side || dispute.status !== "OPEN") return null;

  return (
    <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
      <div>
        <p className="text-sm font-bold text-amber-900">StayReco cần thêm bằng chứng</p>
        <p className="mt-1 whitespace-pre-line text-sm text-amber-900">{request.note}</p>
        <p className="mt-1 text-xs text-amber-800">
          Hạn gửi: {timeLabel(request.dueAt)}. Quá hạn, StayReco phân xử với những gì đã có.
        </p>
      </div>
      <Textarea
        rows={3}
        maxLength={DISPUTE_LIMITS.textMax}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        placeholder="Giải thích ngắn gọn các tệp bạn gửi thêm."
        aria-label="Nội dung bổ sung"
      />
      <EvidencePicker value={files} onChange={setFiles} />
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end">
        <Button
          disabled={send.isPending}
          className="gap-1.5"
          onClick={() => {
            setError(null);
            if (note.trim().length < 10) return setError("Viết ít nhất 10 ký tự.");
            send.mutate();
          }}
        >
          {send.isPending && <Loader2 className="size-4 animate-spin" />} Gửi bổ sung
        </Button>
      </div>
    </div>
  );
}
