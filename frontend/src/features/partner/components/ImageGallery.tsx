"use client";

import Image from "next/image";
import { useState, type ChangeEvent, type DragEvent } from "react";
import { Star, Trash2, UploadCloud } from "lucide-react";
import { UPLOAD_RULES } from "@stayreco/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { ConfirmDialog, StatusBadge } from "./PartnerUi";

type GalleryImage = { id: string; url: string; caption: string | null; isCover?: boolean };

/** Checks type and size before uploading; the backend checks again from the file content. */
export function checkImageFile(file: File): string | undefined {
  if (!(UPLOAD_RULES.image.mimeTypes as readonly string[]).includes(file.type)) {
    return `${file.name}: chỉ nhận ảnh JPG, PNG hoặc WebP.`;
  }
  if (file.size > UPLOAD_RULES.image.maxBytes) return `${file.name}: ảnh vượt quá 10 MB.`;
  return undefined;
}

/**
 * Upload (several files at once, dropped or picked), caption and delete images. Hotels pass `onSetCover` (exactly one cover); room types have no cover and are
 * shown by `sortOrder`.
 */
export function ImageGallery({
  images,
  canEdit,
  uploading,
  onUpload,
  onDelete,
  onCaption,
  onSetCover,
  deletingId,
}: {
  images: GalleryImage[];
  canEdit: boolean;
  uploading: boolean;
  onUpload: (files: File[]) => void;
  onDelete: (imageId: string) => void;
  onCaption: (imageId: string, caption: string | null) => void;
  onSetCover?: (imageId: string) => void;
  deletingId?: string;
}) {
  const [dragging, setDragging] = useState(false);
  const [fileError, setFileError] = useState<string>();
  const [pendingDelete, setPendingDelete] = useState<GalleryImage>();
  const remaining = UPLOAD_RULES.maxImages - images.length;
  const blocked = uploading || remaining <= 0;

  function addFiles(files: File[]) {
    if (!files.length || blocked) return;
    const problems = files.map(checkImageFile).filter(Boolean);
    if (problems.length) {
      setFileError(problems.join(" "));
      return;
    }
    if (files.length > remaining) {
      setFileError(`Chỉ còn có thể thêm ${remaining} ảnh (tối đa ${UPLOAD_RULES.maxImages}).`);
      return;
    }
    setFileError(undefined);
    onUpload(files);
  }

  function onInput(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    addFiles(files);
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    // Always, also while blocked: the browser would otherwise leave the page to open the dropped file.
    event.preventDefault();
    setDragging(false);
    addFiles(Array.from(event.dataTransfer.files));
  }

  return (
    <div className="space-y-4">
      {canEdit && (
        <label
          onDragOver={(event) => {
            event.preventDefault();
            if (!blocked) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn(
            "relative flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors focus-within:border-primary focus-within:ring-3 focus-within:ring-ring/50",
            dragging ? "border-primary bg-primary/5" : "border-border",
            blocked ? "opacity-60" : "hover:border-primary/60 hover:bg-muted/40",
          )}
        >
          <span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary">
            {uploading ? <Spinner /> : <UploadCloud size={20} aria-hidden />}
          </span>
          <span className="text-sm font-semibold text-primary">
            {uploading
              ? "Đang tải lên…"
              : remaining <= 0
                ? "Đã đủ số ảnh, xoá bớt để thêm ảnh mới"
                : "Kéo thả ảnh vào đây hoặc bấm để chọn"}
          </span>
          <span className="text-xs text-muted-foreground">
            JPG, PNG, WebP · tối đa 10 MB mỗi ảnh · {images.length}/{UPLOAD_RULES.maxImages} ảnh
          </span>
          <input
            type="file"
            accept={UPLOAD_RULES.image.mimeTypes.join(",")}
            multiple
            className="sr-only"
            onChange={onInput}
            disabled={blocked}
          />
        </label>
      )}
      {fileError && (
        <p role="alert" className="text-sm text-danger">
          {fileError}
        </p>
      )}

      {images.length === 0 ? (
        <p className="rounded-xl bg-muted p-6 text-center text-sm text-muted-foreground">Chưa có ảnh nào.</p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {images.map((image) => (
            <li key={image.id} className="overflow-hidden rounded-xl border bg-card">
              <div className="relative aspect-[4/3] bg-muted">
                <Image
                  src={image.url}
                  alt={image.caption ?? "Ảnh khách sạn"}
                  fill
                  sizes="(min-width: 1280px) 30vw, (min-width: 640px) 45vw, 100vw"
                  className="object-cover"
                />
                {image.isCover && (
                  <StatusBadge tone="success" className="absolute left-2 top-2 shadow-sm">
                    Ảnh bìa
                  </StatusBadge>
                )}
              </div>
              <div className="space-y-2 p-3">
                <Input
                  key={image.caption ?? ""}
                  defaultValue={image.caption ?? ""}
                  placeholder="Chú thích ảnh"
                  aria-label="Chú thích ảnh"
                  maxLength={255}
                  disabled={!canEdit}
                  onBlur={(event) => {
                    const caption = event.target.value.trim() || null;
                    if (caption !== image.caption) onCaption(image.id, caption);
                  }}
                />
                {canEdit && (
                  <div className="flex gap-2">
                    {onSetCover && !image.isCover && (
                      <Button type="button" variant="outline" size="sm" onClick={() => onSetCover(image.id)}>
                        <Star />
                        Đặt làm ảnh bìa
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="ml-auto text-danger"
                      onClick={() => setPendingDelete(image)}
                    >
                      <Trash2 />
                      Xoá
                    </Button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={!!pendingDelete}
        onOpenChange={(open) => !open && setPendingDelete(undefined)}
        title="Xoá ảnh này?"
        description={
          pendingDelete?.isCover
            ? "Đây là ảnh bìa. Sau khi xoá, ảnh kế tiếp sẽ tự động trở thành ảnh bìa."
            : "Ảnh sẽ bị xoá vĩnh viễn."
        }
        confirmLabel="Xoá ảnh"
        destructive
        pending={!!pendingDelete && deletingId === pendingDelete.id}
        onConfirm={() => {
          if (!pendingDelete) return;
          onDelete(pendingDelete.id);
          setPendingDelete(undefined);
        }}
      />
    </div>
  );
}
