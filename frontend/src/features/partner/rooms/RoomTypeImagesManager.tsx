"use client";

import type { RoomType } from "@stayreco/shared";
import * as partnerService from "@/services/partner.service";
import { partnerKeys, usePartnerMutation } from "../api/partner-queries";
import { ImageGallery } from "../components/ImageGallery";

/** The photos of one room type; `roomType` comes from the list query, so uploads show up after its refetch. */
export function RoomTypeImagesManager({ roomType, canEdit }: { roomType: RoomType; canEdit: boolean }) {
  const invalidate = () => [partnerKeys.roomTypes(roomType.hotelId)];

  const upload = usePartnerMutation(
    async (files: File[]) => {
      for (const file of files) await partnerService.uploadRoomTypeImage(roomType.id, file);
    },
    { invalidate, successMessage: (_, files) => `Đã tải lên ${files.length} ảnh.` },
  );
  const caption = usePartnerMutation(
    ({ id, caption }: { id: string; caption: string | null }) => partnerService.updateRoomTypeImage(id, { caption }),
    { invalidate, successMessage: "Đã lưu chú thích." },
  );
  const remove = usePartnerMutation((id: string) => partnerService.deleteRoomTypeImage(id), {
    invalidate,
    successMessage: "Đã xoá ảnh.",
  });

  const images = [...roomType.images].sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <ImageGallery
      images={images}
      canEdit={canEdit}
      uploading={upload.isPending}
      onUpload={(files) => upload.mutate(files)}
      onDelete={(id) => remove.mutate(id)}
      deletingId={remove.isPending ? remove.variables : undefined}
      onCaption={(id, value) => caption.mutate({ id, caption: value })}
    />
  );
}
