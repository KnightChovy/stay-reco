"use client";

import type { RoomType } from "@stayreco/shared";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RoomTypeImagesManager } from "./RoomTypeImagesManager";

export function RoomTypeImagesDialog({
  roomType,
  canEdit,
  onOpenChange,
}: {
  /** Opens the dialog for this room type; the latest list data is passed in, so uploads show up after refetch. */
  roomType: RoomType | undefined;
  canEdit: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={!!roomType} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Ảnh loại phòng {roomType?.name}</DialogTitle>
          <DialogDescription>Ảnh hiển thị theo thứ tự tải lên; ảnh đầu tiên được dùng làm ảnh đại diện.</DialogDescription>
        </DialogHeader>
        {roomType && <RoomTypeImagesManager key={roomType.id} roomType={roomType} canEdit={canEdit} />}
      </DialogContent>
    </Dialog>
  );
}
