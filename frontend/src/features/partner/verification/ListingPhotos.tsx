"use client";

import { useState } from "react";
import { CircleCheck, CircleDashed } from "lucide-react";
import type { Hotel } from "@stayreco/shared";
import { cn } from "@/lib/utils";
import { useRoomTypes } from "../api/partner-queries";
import { ErrorPanel, usePartnerHotel } from "../components";
import { HotelImagesManager } from "../hotel/HotelImagesManager";
import { RoomTypeImagesManager } from "../rooms/RoomTypeImagesManager";

/**
 * Photos of the hotel and of each of its room types in one place: an Excel import brings the room types but no photos.
 * The chips pick where the dropped files go and show which places still have none.
 */
export function ListingPhotos({ hotel }: { hotel: Hotel }) {
  const { canEdit } = usePartnerHotel();
  const roomTypesQuery = useRoomTypes(hotel.id);
  const roomTypes = roomTypesQuery.data ?? [];
  /** A room type id; undefined is the hotel itself. */
  const [selectedId, setSelectedId] = useState<string>();
  // Another import may have removed the room type: back to the hotel then.
  const selected = roomTypes.find((type) => type.id === selectedId);

  const targets = [
    { id: undefined, label: "Khách sạn", count: hotel.images.length },
    ...roomTypes.map((type) => ({ id: type.id, label: type.name, count: type.images.length })),
  ];

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Chọn nơi thêm ảnh" className="flex flex-wrap gap-2">
        {targets.map((target) => {
          const active = target.id === selected?.id;
          return (
            <button
              key={target.id ?? "hotel"}
              type="button"
              aria-pressed={active}
              onClick={() => setSelectedId(target.id)}
              className={cn(
                "inline-flex min-h-10 max-w-full items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                active
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-foreground hover:border-primary/60",
              )}
            >
              {target.count > 0 ? (
                <CircleCheck size={15} className={cn("shrink-0", !active && "text-success")} aria-hidden />
              ) : (
                <CircleDashed size={15} className={cn("shrink-0", !active && "text-muted-foreground")} aria-hidden />
              )}
              <span className="truncate">{target.label}</span>
              <span className={cn("shrink-0 text-xs tabular-nums", !active && "text-muted-foreground")}>
                {target.count} ảnh
              </span>
            </button>
          );
        })}
      </div>
      {roomTypesQuery.error && (
        <ErrorPanel error={roomTypesQuery.error} onRetry={() => void roomTypesQuery.refetch()} />
      )}
      {selected ? (
        <RoomTypeImagesManager key={selected.id} roomType={selected} canEdit={canEdit} />
      ) : (
        <HotelImagesManager hotel={hotel} />
      )}
    </div>
  );
}
