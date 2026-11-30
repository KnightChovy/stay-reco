"use client";
import { bookingRoomsLabel } from "@/features/booking/lib/booking-labels";

import { useState, type ReactNode } from "react";
import { Check, LogOut, X } from "lucide-react";
import {
  BOOKING_LIMITS,
  DISPUTE_LIMITS,
  rejectChangeSchema,
  rejectRefundSchema,
  type Booking,
  type RefundRejectReason,
} from "@stayreco/shared";
import { useQueryClient } from "@tanstack/react-query";
import {
  DisputeSummary,
  EvidenceHints,
  EvidencePicker,
  disputeKeys,
  useBookingDispute,
  type PickedFile,
} from "@/features/disputes";
import * as disputesService from "@/services/disputes.service";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { BookingInvoice } from "@/features/booking/components/BookingInvoice";
import { BookingTimeline } from "@/features/booking/components/BookingTimeline";
import { FrontDeskAddOns } from "@/features/booking/components/FrontDeskAddOns";
import { validateWith } from "@/lib/api-error";
import * as partnerService from "@/services/partner.service";
import { partnerKeys, useBooking, useCheckOutQuote, usePartnerMutation } from "../api/partner-queries";
import { ConfirmDialog, ErrorPanel, FormField, StatusBadge, usePartnerHotel } from "../components";
import { CheckInPanel, frontDeskQueries } from "./CheckInPanel";
import {
  bookingStatusLabels,
  formatDate,
  formatDateTime,
  formatMoney,
  paymentStatusLabels,
} from "../lib/labels";

/**
 * Rejecting is only allowed for the BR-20 reasons (money-rules §7.3); the details go to the customer with it. A
 * customer refused without one can take it to StayReco ("Báo sự cố").
 */
const rejectReasons: { code: RefundRejectReason; label: string; placeholder: string }[] = [
  {
    code: "DUPLICATE",
    label: "Đơn đã được hoàn hoặc yêu cầu bị trùng",
    placeholder: "Ví dụ: Đã hoàn ngày 12/11 qua yêu cầu trước đó.",
  },
  {
    code: "FRAUD_SUSPECTED",
    label: "Nghi ngờ gian lận (có bằng chứng)",
    placeholder: "Ghi rõ bằng chứng: ví dụ ngân hàng báo thẻ bị đánh cắp.",
  },
];

export function BookingDetailDialog({
  bookingId,
  hotelId,
  onOpenChange,
}: {
  bookingId: string | undefined;
  hotelId: string;
  onOpenChange: (open: boolean) => void;
}) {
  const bookingQuery = useBooking(bookingId);
  const booking = bookingQuery.data;

  return (
    <Dialog open={!!bookingId} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Booking {booking?.code ?? ""}</DialogTitle>
          <DialogDescription>
            {booking ? `${bookingRoomsLabel(booking.items)} · ${booking.guests} khách` : "Đang tải..."}
          </DialogDescription>
        </DialogHeader>
        {bookingQuery.isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : bookingQuery.error || !booking ? (
          <ErrorPanel error={bookingQuery.error} onRetry={() => void bookingQuery.refetch()} />
        ) : (
          <BookingDetail booking={booking} hotelId={hotelId} onDecided={() => onOpenChange(false)} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium">{children}</span>
    </div>
  );
}

function BookingDetail({ booking, hotelId, onDecided }: { booking: Booking; hotelId: string; onDecided: () => void }) {
  const { canEdit, isSuspended, hotel } = usePartnerHotel();
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reasonCode, setReasonCode] = useState<RefundRejectReason | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string>();
  const status = bookingStatusLabels[booking.status];
  const payment = paymentStatusLabels[booking.paymentStatus];
  const isOwner = hotel?.myRole === "OWNER";
  const refundPending = booking.paymentStatus === "REFUND_PENDING";

  // Approving releases the nights, so the calendar changes too.
  const invalidate = () => [
    partnerKeys.bookingsOf(hotelId),
    partnerKeys.booking(booking.id),
    partnerKeys.availabilityOf(hotelId),
  ];
  const approve = usePartnerMutation(() => partnerService.approveRefund(booking.id), {
    invalidate,
    successMessage: (result) => `Đã duyệt hoàn ${formatMoney(result.refund?.amount)} cho booking ${result.code}.`,
    onSuccess: onDecided,
  });
  const reject = usePartnerMutation(
    (input: { code: RefundRejectReason; note: string }) => partnerService.rejectRefund(booking.id, input),
    {
    invalidate,
      successMessage: (result) => `Đã từ chối hoàn tiền booking ${result.code}. Khách nhận được lý do qua email.`,
      onSuccess: onDecided,
    },
  );

  function submitReject() {
    if (!reasonCode) {
      setReasonError("Chọn một lý do được phép từ chối.");
      return;
    }
    const result = validateWith(rejectRefundSchema, { code: reasonCode, note: reason });
    if (result.errors) {
      setReasonError("Ghi rõ chi tiết, ít nhất 10 ký tự: khách sẽ đọc phần này.");
      return;
    }
    setReasonError(undefined);
    reject.mutate(result.data);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
        <StatusBadge tone={payment.tone}>{payment.label}</StatusBadge>
      </div>

      {refundPending && booking.refund && (
        <div className="space-y-3 rounded-xl bg-warning-soft p-4 text-sm">
          <p className="font-semibold text-warning">
            Khách yêu cầu huỷ và hoàn {formatMoney(booking.refund.amount)}
          </p>
          {booking.cancelReason && <p className="text-foreground">Lý do của khách: {booking.cancelReason}</p>}
          <p className="text-xs text-muted-foreground">
            Số tiền hoàn đã được chốt theo chính sách huỷ lúc khách huỷ. Nếu yêu cầu gửi trước giờ nhận phòng mà chưa xử
            lý, hệ thống sẽ tự duyệt đúng giờ nhận phòng.
          </p>
          {isOwner && (
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setConfirmApprove(true)} disabled={approve.isPending || reject.isPending}>
                <Check />
                Duyệt hoàn tiền
              </Button>
              {canEdit && !rejecting && (
                <Button variant="outline" onClick={() => setRejecting(true)} disabled={approve.isPending}>
                  <X />
                  Từ chối
                </Button>
              )}
            </div>
          )}
          {isSuspended && (
            <p className="text-xs text-danger">Tài khoản đang tạm ngưng: bạn chỉ có thể duyệt, không thể từ chối hoàn tiền.</p>
          )}
          {rejecting && (
            <div className="space-y-2 rounded-lg bg-card p-3">
              <p className="text-xs text-muted-foreground">
                Chỉ được từ chối vì một trong các lý do dưới đây. Khách bị từ chối có thể báo sự cố để StayReco phân xử.
              </p>
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Lý do từ chối">
                {rejectReasons.map((item) => (
                  <button
                    key={item.code}
                    type="button"
                    role="radio"
                    aria-checked={reasonCode === item.code}
                    onClick={() => setReasonCode(item.code)}
                    className={
                      reasonCode === item.code
                        ? "rounded-full border border-primary bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary"
                        : "rounded-full border px-2.5 py-1 text-xs hover:bg-muted"
                    }
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <FormField label="Chi tiết (gửi cho khách)" required error={reasonError}>
                <Textarea
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  maxLength={BOOKING_LIMITS.refundNoteMax}
                  rows={3}
                  placeholder={rejectReasons.find((item) => item.code === reasonCode)?.placeholder}
                />
              </FormField>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setRejecting(false)} disabled={reject.isPending}>
                  Huỷ
                </Button>
                <Button variant="destructive" onClick={submitReject} disabled={reject.isPending}>
                  Xác nhận từ chối
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {booking.status === "CONFIRMED" && booking.paymentStatus === "PAID" && isOwner && canEdit && (
        <CheckInPanel booking={booking} hotelId={hotelId} onDone={onDecided} />
      )}

      {booking.status === "CHECKED_IN" && isOwner && (
        <CheckOutPanel booking={booking} hotelId={hotelId} canEdit={canEdit} onDone={onDecided} />
      )}

      {booking.changeRequest?.status === "PENDING" && (
        <ChangeRequestPanel
          booking={booking}
          hotelId={hotelId}
          canDecide={isOwner && canEdit}
          onDone={onDecided}
        />
      )}

      <DisputePanel bookingId={booking.id} canAnswer={isOwner} />

      {booking.refundRejection && !refundPending && (
        <p className="rounded-xl bg-muted p-3 text-sm">
          Đã từ chối hoàn tiền lúc {formatDateTime(booking.refundRejection.at)}: {booking.refundRejection.reason}
        </p>
      )}

      <section className="grid gap-5 md:grid-cols-2">
        <div>
          <h3 className="mb-1 text-sm font-bold text-primary">Khách</h3>
          <Row label="Tên khách">{booking.guestName}</Row>
          <Row label="Điện thoại">
            <a href={`tel:${booking.contactPhone}`} className="text-primary hover:underline">
              {booking.contactPhone}
            </a>
          </Row>
          <Row label="Giờ đến dự kiến">{booking.arrivalTime ?? "—"}</Row>
          {booking.specialRequests && <Row label="Yêu cầu đặc biệt">{booking.specialRequests}</Row>}
        </div>
        <div>
          <h3 className="mb-1 text-sm font-bold text-primary">Lưu trú</h3>
          <Row label="Nhận phòng">{formatDate(booking.checkIn)}</Row>
          <Row label="Trả phòng">{formatDate(booking.checkOut)}</Row>
          <Row label="Số đêm">{booking.nights}</Row>
          <Row label="Đặt lúc">{formatDateTime(booking.createdAt)}</Row>
        </div>
      </section>

      <section>
        <h3 className="mb-2 text-sm font-bold text-primary">Hoá đơn</h3>
        <BookingInvoice booking={booking} />
        <div className="mt-2 divide-y rounded-xl border px-3">
          <Row label="Huỷ miễn phí đến">
            {booking.cancellation.freeUntil ? formatDateTime(booking.cancellation.freeUntil) : "Không có"}
          </Row>
          <Row label="Phí huỷ sau hạn">{booking.cancellation.feePercent}%</Row>
        </div>
      </section>

      {isOwner && canEdit && (
        <section>
          <h3 className="mb-2 text-sm font-bold text-primary">Dịch vụ thêm</h3>
          <FrontDeskAddOns booking={booking} />
        </section>
      )}

      <section>
        <h3 className="mb-2 text-sm font-bold text-primary">Lịch sử</h3>
        <BookingTimeline timeline={booking.timeline} />
      </section>

      <ConfirmDialog
        open={confirmApprove}
        onOpenChange={setConfirmApprove}
        title={`Duyệt hoàn ${formatMoney(booking.refund?.amount)}?`}
        description="Booking chuyển sang Đã huỷ, các đêm được trả lại lịch bán và tiền chuyển từ ví khách sạn sang ví của khách. Không thể hoàn tác."
        confirmLabel="Duyệt hoàn tiền"
        pending={approve.isPending}
        onConfirm={() => approve.mutate()}
      />
    </div>
  );
}

/** 135 → "2 giờ 15 phút". */
function formatMinutes(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} phút`;
  return rest === 0 ? `${hours} giờ` : `${hours} giờ ${rest} phút`;
}

/**
 * UC39 for the owner: what checking out now means (from `check-out-quote`, the FE computes nothing), then the check-out.
 * The late fee of the hotel policy is recorded as computed; it is paid at the front desk, not through StayReco.
 */
function CheckOutPanel({
  booking,
  hotelId,
  canEdit,
  onDone,
}: {
  booking: Booking;
  hotelId: string;
  canEdit: boolean;
  onDone: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const quote = useCheckOutQuote(booking.id, canEdit);
  const checkOut = usePartnerMutation(() => partnerService.checkOutBooking(booking.id), {
    invalidate: () => frontDeskQueries(hotelId, booking.id),
    successMessage: (result) =>
      result.lateCheckout && result.lateCheckout.fee > 0
        ? `Đã check-out booking ${result.code}. Thu phí trả muộn ${formatMoney(result.lateCheckout.fee)} tại quầy.`
        : `Đã check-out booking ${result.code}.`,
    onSuccess: onDone,
  });

  if (!canEdit) {
    return (
      <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">
        Tài khoản đang tạm ngưng: không thể check-out. Nhân viên lễ tân vẫn có thể check-out cho khách.
      </p>
    );
  }

  const data = quote.data;
  const late = !!data && data.minutesLate > 0;

  return (
    <div className={`space-y-3 rounded-xl p-4 text-sm ${late ? "bg-danger-soft" : "bg-info-soft"}`}>
      <p className={`font-semibold ${late ? "text-danger" : "text-info"}`}>
        {late ? `Khách đã quá giờ trả phòng ${formatMinutes(data.minutesLate)}` : "Khách đang lưu trú"}
      </p>
      {quote.isLoading ? (
        <Skeleton className="h-12 w-full" />
      ) : quote.error || !data ? (
        <ErrorPanel error={quote.error} onRetry={() => void quote.refetch()} />
      ) : (
        <div className="space-y-1 text-foreground">
          <p>Giờ trả phòng: {formatDateTime(data.scheduledAt)}</p>
          {data.lateFee && (
            <p>
              Phí trả muộn: <strong>{formatMoney(data.lateFee.amount)}</strong> ({data.lateFee.percent}% giá đêm cuối{" "}
              {formatMoney(data.lateFee.nightPrice)}), thu tại quầy, không qua StayReco.
            </p>
          )}
          {late && !data.lateFee && (
            <p className="text-xs text-muted-foreground">Không tính phí trả muộn (trong thời gian ân hạn hoặc khách sạn chưa có chính sách).</p>
          )}
          {data.early && (
            <p>
              Trả phòng sớm: {data.releasedNights.length} đêm còn lại được mở bán lại, khách không được hoàn tiền.
            </p>
          )}
        </div>
      )}
      <Button onClick={() => setConfirming(true)} disabled={!data || checkOut.isPending}>
        <LogOut />
        Check-out
      </Button>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Check-out booking ${booking.code}?`}
        description={
          data?.lateFee
            ? `Booking chuyển sang Hoàn tất, phòng chuyển sang Đang dọn. Phí trả muộn ${formatMoney(data.lateFee.amount)} được ghi nhận, nhớ thu tại quầy.`
            : "Booking chuyển sang Hoàn tất, phòng chuyển sang Đang dọn. Không thể hoàn tác."
        }
        confirmLabel="Check-out"
        pending={checkOut.isPending}
        onConfirm={() => checkOut.mutate()}
      />
    </div>
  );
}

const changeFieldLabels = {
  guestName: "Tên khách",
  contactPhone: "Điện thoại",
  arrivalTime: "Giờ đến dự kiến",
  specialRequests: "Yêu cầu đặc biệt",
} as const;

/** UC43: the guest details the customer asked to change, current → requested, with accept / reject. */
function ChangeRequestPanel({
  booking,
  hotelId,
  canDecide,
  onDone,
}: {
  booking: Booking;
  hotelId: string;
  canDecide: boolean;
  onDone: () => void;
}) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string>();
  const invalidate = () => frontDeskQueries(hotelId, booking.id);
  const accept = usePartnerMutation(() => partnerService.acceptBookingChange(booking.id), {
    invalidate,
    successMessage: (result) => `Đã cập nhật thông tin booking ${result.code}. Khách nhận được email xác nhận.`,
    onSuccess: onDone,
  });
  const reject = usePartnerMutation((text: string) => partnerService.rejectBookingChange(booking.id, { reason: text }), {
    invalidate,
    successMessage: (result) => `Đã từ chối yêu cầu đổi thông tin booking ${result.code}. Khách nhận được lý do qua email.`,
    onSuccess: onDone,
  });
  const request = booking.changeRequest;
  if (!request) return null;

  const changes = (Object.keys(changeFieldLabels) as (keyof typeof changeFieldLabels)[]).filter(
    (field) => request.changes[field] !== undefined,
  );
  const pending = accept.isPending || reject.isPending;

  function submitReject() {
    const result = validateWith(rejectChangeSchema, { reason });
    if (result.errors) {
      setReasonError(result.errors.reason);
      return;
    }
    setReasonError(undefined);
    reject.mutate(result.data.reason);
  }

  return (
    <div className="space-y-3 rounded-xl bg-warning-soft p-4 text-sm">
      <p className="font-semibold text-warning">
        Khách yêu cầu đổi thông tin lúc {formatDateTime(request.requestedAt)}
      </p>
      <dl className="divide-y rounded-lg bg-card px-3">
        {changes.map((field) => (
          <div key={field} className="grid gap-1 py-2 sm:grid-cols-[140px_1fr]">
            <dt className="text-muted-foreground">{changeFieldLabels[field]}</dt>
            <dd>
              <span className="text-muted-foreground line-through">{booking[field] || "—"}</span>
              <span aria-hidden> → </span>
              <span className="sr-only"> đổi thành </span>
              <strong>{request.changes[field] ?? "(xoá)"}</strong>
            </dd>
          </div>
        ))}
      </dl>
      {canDecide ? (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => accept.mutate()} disabled={pending}>
            <Check />
            Chấp nhận
          </Button>
          {!rejecting && (
            <Button variant="outline" onClick={() => setRejecting(true)} disabled={pending}>
              <X />
              Từ chối
            </Button>
          )}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Tài khoản đang tạm ngưng: không thể xử lý yêu cầu đổi thông tin.</p>
      )}
      {rejecting && (
        <div className="space-y-2 rounded-lg bg-card p-3">
          <FormField label="Lý do từ chối (gửi cho khách)" required error={reasonError}>
            <Textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={BOOKING_LIMITS.refundNoteMax}
              rows={3}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRejecting(false)} disabled={reject.isPending}>
              Huỷ
            </Button>
            <Button variant="destructive" onClick={submitReject} disabled={reject.isPending}>
              Xác nhận từ chối
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** The customer's dispute on this booking, if any, and the hotel's answer to it (money-rules §7.4). */
function DisputePanel({ bookingId, canAnswer }: { bookingId: string; canAnswer: boolean }) {
  const dispute = useBookingDispute(bookingId).data;
  const queryClient = useQueryClient();
  const [response, setResponse] = useState("");
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [error, setError] = useState<string>();
  const answer = usePartnerMutation(
    (text: string) =>
      disputesService.respondDispute(bookingId, {
        response: text,
        ...(files.length ? { evidence: files.map((f) => f.id) } : {}),
      }),
    {
    invalidate: () => [disputeKeys.ofBooking(bookingId)],
    successMessage: "Đã gửi giải trình tới StayReco.",
    onSuccess: (updated) => queryClient.setQueryData(disputeKeys.ofBooking(bookingId), updated),
    },
  );
  if (!dispute) return null;
  const waiting = dispute.status === "OPEN" && dispute.hotelResponse === null;
  return (
    <div className="space-y-3">
      <DisputeSummary dispute={dispute} viewer="hotel" canSupplement={canAnswer} />
      {waiting && canAnswer && (
        <div className="space-y-2 rounded-xl bg-muted/50 p-3">
          <FormField label="Giải trình của khách sạn (gửi một lần)" required error={error}>
            <Textarea
              value={response}
              onChange={(event) => setResponse(event.target.value)}
              maxLength={DISPUTE_LIMITS.textMax}
              rows={3}
              placeholder="Chuyện gì đã xảy ra từ phía khách sạn, kèm thời gian và người xử lý."
            />
          </FormField>
          <EvidenceHints reason={dispute.reason} side="HOTEL" />
          <EvidencePicker value={files} onChange={setFiles} />
          <div className="flex justify-end">
            <Button
              disabled={answer.isPending}
              onClick={() => {
                if (response.trim().length < 10) {
                  setError("Ít nhất 10 ký tự.");
                  return;
                }
                setError(undefined);
                answer.mutate(response.trim());
              }}
            >
              Gửi giải trình
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
