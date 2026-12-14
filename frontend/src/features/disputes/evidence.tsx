"use client";

import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, FileText, ImageIcon, Loader2, Paperclip, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  DISPUTE_LIMITS,
  UPLOAD_RULES,
  type BookingDispute,
  type DisputeEvidence,
  type DisputeReason,
  type DisputeSide,
} from "@stayreco/shared";
import { useNotice } from "@/components/common/NoticeProvider";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import i18n from "@/i18n";
import { getApiErrorCode, getApiErrorMessage } from "@/lib/api-error";
import * as disputesService from "@/services/disputes.service";
import { disputeKeys } from "./keys";

/**
 * Proof files of a dispute (money-rules §7.4): what each side should send for each reason, the picker that uploads
 * them, the list that opens them through 5-minute links, and the form a side uses when StayReco asks for more.
 * Each side only ever sees its own files; the platform manager sees both.
 */

/** What helps each side, by reason: the proof that matches the claim (as card disputes ask). */
export function evidenceHints(reason: DisputeReason, side: DisputeSide): string[] {
  return i18n.t(`disputes:evidence.hints.${reason}.${side}`, { returnObjects: true }) as string[];
}

export function EvidenceHints({ reason, side }: { reason: DisputeReason; side: DisputeSide }) {
  const { t } = useTranslation("disputes");
  return (
    <div className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
      <p className="font-semibold text-foreground">{t("evidence.shouldAttach")}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        {evidenceHints(reason, side).map((hint) => (
          <li key={hint}>{hint}</li>
        ))}
      </ul>
      <p className="mt-1">
        {side === "HOTEL"
          ? t("evidence.hotelMustProve")
          : t("evidence.customerOptional")}
      </p>
    </div>
  );
}

const sizeLabel = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
const timeLabel = (iso: string) =>
  new Date(iso).toLocaleString(i18n.language === "en" ? "en-US" : "vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });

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
  const { t } = useTranslation("disputes");
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const allowed: readonly string[] = UPLOAD_RULES.document.mimeTypes;

  const pick = async (list: FileList | null) => {
    setError(null);
    const files = Array.from(list ?? []).slice(0, Math.max(0, max - value.length));
    if ((list?.length ?? 0) > files.length) setError(t("evidence.picker.tooMany", { max }));
    let next = value;
    for (const file of files) {
      if (!allowed.includes(file.type)) {
        setError(t("evidence.picker.wrongType", { name: file.name }));
        continue;
      }
      if (file.size > UPLOAD_RULES.document.maxBytes) {
        setError(t("evidence.picker.tooLarge", { name: file.name }));
        continue;
      }
      setUploading((n) => n + 1);
      try {
        const uploaded = await disputesService.uploadDisputeEvidence(file);
        next = [...next, { id: uploaded.id, name: file.name, sizeBytes: uploaded.sizeBytes, contentType: uploaded.contentType }];
        onChange(next);
      } catch (err) {
        setError(getApiErrorMessage(err, t("evidence.picker.uploadFailed", { name: file.name })));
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
                aria-label={t("evidence.picker.remove", { name: file.name })}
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
        {uploading > 0 ? t("evidence.picker.uploading") : t("evidence.picker.attach", { current: value.length, max })}
      </Button>
      <p className="text-xs text-muted-foreground">{t("evidence.picker.rules")}</p>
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
  const { t } = useTranslation("disputes");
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
      setError(getApiErrorMessage(err, t("evidence.list.openFailed")));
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
              title={t("evidence.list.checksum", { sha: file.sha256 })}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted"
            >
              {opening === file.id ? <Loader2 className="size-3.5 animate-spin" /> : <FileIcon contentType={file.contentType} />}
              {t("evidence.list.file", { index: index + 1, size: sizeLabel(file.sizeBytes), time: timeLabel(file.uploadedAt) })}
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
  const { t } = useTranslation("disputes");
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const { showNotice } = useNotice();
  const send = useMutation({
    mutationFn: () =>
      disputesService.supplementDispute(dispute.bookingId, {
        note: note.trim(),
        ...(files.length ? { evidence: files.map((f) => f.id) } : {}),
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(disputeKeys.ofBooking(dispute.bookingId), updated);
      void queryClient.invalidateQueries({ queryKey: disputeKeys.all });
      showNotice(t("evidence.supplement.sent"));
    },
    // A 403 here is a staff account without REFUND (staff permissions are not in `/me/hotels`).
    onError: (err) =>
      setError(
        getApiErrorCode(err) === "FORBIDDEN"
          ? t("evidence.noPermission")
          : getApiErrorMessage(err, t("evidence.supplement.sendFailed")),
      ),
  });
  const request = dispute.evidenceRequest;
  if (!request || request.from !== side || dispute.status !== "OPEN") return null;

  return (
    <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
      <div>
        <p className="text-sm font-bold text-amber-900">{t("evidence.supplement.title")}</p>
        <p className="mt-1 whitespace-pre-line text-sm text-amber-900">{request.note}</p>
        <p className="mt-1 text-xs text-amber-800">
          {t("evidence.supplement.deadline", { time: timeLabel(request.dueAt) })}
        </p>
      </div>
      <Textarea
        rows={3}
        maxLength={DISPUTE_LIMITS.textMax}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        placeholder={t("evidence.supplement.placeholder")}
        aria-label={t("evidence.supplement.noteLabel")}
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
            if (note.trim().length < 10) return setError(t("evidence.supplement.tooShort"));
            send.mutate();
          }}
        >
          {send.isPending && <Loader2 className="size-4 animate-spin" />} {t("evidence.supplement.submit")}
        </Button>
      </div>
    </div>
  );
}
