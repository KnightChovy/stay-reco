"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Loader2, Lock } from "lucide-react";
import type { Room } from "@stayreco/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { getApiErrorCode, getApiErrorDetails, getApiErrorMessage } from "@/lib/api-error";
import { useLockRoom } from "@/features/staff/api/staff-queries";

/** `details` of 409 ROOM_LOCK_SHORTAGE: `{ field: "force", message: "<date>: <booking code> has no other room" }`, one per night. */
function parseShortage(message: string): { date: string; code: string } | null {
  const match = message.match(/^(.+?): (.+) has no other room$/);
  return match ? { date: match[1], code: match[2] } : null;
}

/**
 * "Khoá phòng" (`POST /rooms/:id/lock`, FRONT_DESK like the owner). Booked guests are moved to a free room of the same
 * type by the backend; with no free room it answers ROOM_LOCK_SHORTAGE, the dialog lists the affected nights and
 * "Vẫn khoá" repeats the call with `force: true`.
 */
export function LockRoomDialog({ room, onClose }: { room: Room | null; onClose: () => void }) {
  return (
    <Dialog open={!!room} onOpenChange={(open) => !open && onClose()}>
      {/* Keyed by room so the reason and the shortage list never carry over to another room. */}
      {room && <LockRoomForm key={room.id} room={room} onClose={onClose} />}
    </Dialog>
  );
}

function LockRoomForm({ room, onClose }: { room: Room; onClose: () => void }) {
  const { t } = useTranslation("staff");
  const [reason, setReason] = useState("");
  const lock = useLockRoom();

  const shortage = getApiErrorCode(lock.error) === "ROOM_LOCK_SHORTAGE";
  const lines = shortage ? getApiErrorDetails(lock.error).map((detail) => parseShortage(detail.message) ?? detail.message) : [];

  const submit = (force: boolean) =>
    lock.mutate({ roomId: room.id, reason: reason.trim() || undefined, force }, { onSuccess: onClose });

  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{t("rooms.lock.title", { room: room.roomNumber })}</DialogTitle>
        <DialogDescription>{t("rooms.lock.description")}</DialogDescription>
      </DialogHeader>

      <label className="block space-y-1.5 text-sm font-medium text-foreground">
        {t("rooms.lock.reason")}
        <Textarea
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          maxLength={500}
          placeholder={t("rooms.lock.reasonPlaceholder")}
          disabled={lock.isPending}
        />
      </label>

      {shortage ? (
        <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="alert">
          <p className="flex items-start gap-2 font-semibold">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {t("rooms.lock.shortageTitle")}
          </p>
          <p>{t("rooms.lock.shortageWarning")}</p>
          {lines.length > 0 && (
            <ul className="max-h-40 space-y-1 overflow-y-auto">
              {lines.map((line, index) => (
                <li key={index} className="flex justify-between gap-3 rounded bg-white/70 px-2 py-1">
                  {typeof line === "string" ? (
                    line
                  ) : (
                    <>
                      <span>{line.date}</span>
                      <span className="font-mono font-semibold">{line.code}</span>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        lock.error && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
            {getApiErrorMessage(lock.error, t("rooms.updateError"))}
          </p>
        )
      )}

      <DialogFooter>
        <Button variant="outline" className="h-10" onClick={onClose} disabled={lock.isPending}>
          {t("rooms.lock.cancel")}
        </Button>
        {shortage ? (
          <Button variant="destructive" className="h-10 gap-1.5" onClick={() => submit(true)} disabled={lock.isPending}>
            {lock.isPending ? <Loader2 className="size-4 animate-spin" /> : <Lock className="size-4" />}
            {t("rooms.lock.force")}
          </Button>
        ) : (
          <Button className="h-10 gap-1.5" onClick={() => submit(false)} disabled={lock.isPending}>
            {lock.isPending ? <Loader2 className="size-4 animate-spin" /> : <Lock className="size-4" />}
            {t("rooms.lock.confirm")}
          </Button>
        )}
      </DialogFooter>
    </DialogContent>
  );
}
