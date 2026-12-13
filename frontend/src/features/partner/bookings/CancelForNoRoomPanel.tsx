"use client";

import { useState } from "react";
import { DoorClosed } from "lucide-react";
import { BOOKING_LIMITS, cancelForNoRoomSchema, type Booking } from "@stayreco/shared";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { validateWith } from "@/lib/api-error";
import * as partnerService from "@/services/partner.service";
import { partnerKeys, usePartnerMutation } from "../api/partner-queries";
import { ConfirmDialog, FormField } from "../components";
import { formatDateTime, formatMoney } from "../lib/labels";
import { frontDeskQueries } from "./CheckInPanel";

/**
 * The hotel cannot give the guest a room and could not upgrade them (money-rules §7.5). For a CONFIRMED and PAID
 * booking; the owner may do it while suspended too, since the money goes back to the customer.
 */
export function CancelForNoRoomPanel({ booking, hotelId }: { booking: Booking; hotelId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string>();
  // The detail stays open: once refetched, it shows `NoRoomCancellationNote` instead of this panel.
  const cancel = usePartnerMutation((text: string) => partnerService.cancelForNoRoom(booking.id, { reason: text }), {
    invalidate: () => [
      ...frontDeskQueries(hotelId, booking.id),
      partnerKeys.walletOf(hotelId),
      partnerKeys.revenueOf(hotelId),
    ],
    successMessage: (result) =>
      `Đã huỷ booking ${result.code} vì hết phòng. Khách được hoàn ${formatMoney(result.noRoomCancellation?.refund)} vào ví.`,
    onSuccess: () => setOpen(false),
  });

  function changeOpen(next: boolean) {
    if (cancel.isPending) return;
    setReasonError(undefined);
    setOpen(next);
  }

  function submit() {
    const result = validateWith(cancelForNoRoomSchema, { reason });
    if (result.errors) {
      setReasonError(`Nhập lý do, tối đa ${BOOKING_LIMITS.cancelReasonMax} ký tự: khách sẽ đọc phần này.`);
      return;
    }
    setReasonError(undefined);
    cancel.mutate(result.data.reason);
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
      <p className="text-muted-foreground">Không còn phòng cho khách và cũng không nâng hạng được?</p>
      <Button variant="destructive" className="shrink-0" onClick={() => changeOpen(true)}>
        <DoorClosed />
        Huỷ vì hết phòng
      </Button>

      <ConfirmDialog
        open={open}
        onOpenChange={changeOpen}
        title={`Huỷ booking ${booking.code} vì hết phòng?`}
        description="Chỉ dùng khi phòng hỏng hoặc bán trùng và không còn phòng nào để nâng hạng cho khách. Không thể hoàn tác."
        confirmLabel="Huỷ vì hết phòng"
        destructive
        pending={cancel.isPending}
        onConfirm={submit}
      >
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>Khách được hoàn 100% số tiền đã thanh toán vào ví StayReco.</li>
          <li>Khách sạn vẫn chịu hoa hồng của booking này.</li>
          <li>Khách sạn không bị tính vi phạm.</li>
        </ul>
        <FormField label="Lý do (gửi cho khách)" required error={reasonError}>
          <Textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={BOOKING_LIMITS.cancelReasonMax}
            rows={3}
            disabled={cancel.isPending}
            aria-invalid={!!reasonError}
            placeholder="Ví dụ: Phòng bị hỏng đường nước, khách sạn không còn phòng trống để thay thế."
          />
        </FormField>
      </ConfirmDialog>
    </div>
  );
}

/** What the hotel's cancellation for no room came to (`Booking.noRoomCancellation`). */
export function NoRoomCancellationNote({ cancellation }: { cancellation: NonNullable<Booking["noRoomCancellation"]> }) {
  return (
    <div className="space-y-1 rounded-xl bg-danger-soft p-4 text-sm">
      <p className="font-semibold text-danger">Khách sạn huỷ vì hết phòng</p>
      <p className="break-words text-foreground">Lý do: {cancellation.reason}</p>
      <p className="text-foreground">
        Đã hoàn cho khách: <strong>{formatMoney(cancellation.refund)}</strong>
      </p>
      <p className="text-xs text-muted-foreground">Huỷ lúc {formatDateTime(cancellation.at)}</p>
    </div>
  );
}
