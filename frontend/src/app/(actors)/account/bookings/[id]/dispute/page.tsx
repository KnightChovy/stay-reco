'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Loader2, ShieldAlert } from 'lucide-react';
import { DISPUTE_LIMITS, DISPUTE_REASONS, openDisputeSchema, type DisputeReason } from '@stayreco/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { EmptyState } from '@/components/common/StateViews';
import { getApiErrorMessage, validateWith } from '@/lib/api-error';
import { cn } from '@/lib/utils';
import { useBooking } from '@/features/booking/api/booking-queries';
import {
  BookingBreadcrumb,
  BookingPageError,
  BookingPageLoading,
  linkButton,
} from '@/features/account/booking-detail/BookingPageParts';
import {
  EvidenceHints,
  EvidencePicker,
  canDispute,
  disputeKeys,
  disputeReasonLabels,
  useBookingDispute,
  type PickedFile,
} from '@/features/disputes';
import { formatDate, formatMoney } from '@/features/stays/lib/format';
import * as disputesService from '@/services/disputes.service';

/**
 * "Báo sự cố" (money-rules §7.4): the customer tells StayReco the hotel did wrong - no room on arrival, a no-show
 * marked on a guest who came, a refund refused. The money of the booking is held until a platform manager decides.
 */
export default function DisputeBookingPage() {
  const params = useParams<{ id: string }>();
  const bookingQuery = useBooking(params.id);
  const booking = bookingQuery.data;
  const disputeQuery = useBookingDispute(params.id);
  const queryClient = useQueryClient();
  const [reason, setReason] = useState<DisputeReason | null>(null);
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [error, setError] = useState<string | null>(null);

  const open = useMutation({
    mutationFn: () =>
      disputesService.openDispute(params.id, {
        reason: reason!,
        description,
        ...(files.length ? { evidence: files.map((f) => f.id) } : {}),
      }),
    onSuccess: (dispute) => queryClient.setQueryData(disputeKeys.ofBooking(params.id), dispute),
    onError: (err) => setError(getApiErrorMessage(err, 'Không gửi được. Vui lòng thử lại.')),
  });

  if (bookingQuery.isLoading || disputeQuery.isLoading) return <BookingPageLoading label="Đang tải đơn đặt phòng…" />;
  if (bookingQuery.error || !booking) {
    return <BookingPageError error={bookingQuery.error} onRetry={() => void bookingQuery.refetch()} />;
  }

  const breadcrumb = (
    <BookingBreadcrumb
      items={[
        { label: 'Tài khoản', href: '/account/profile' },
        { label: 'Chuyến đi của tôi', href: '/account/bookings' },
        { label: `Chi tiết #${booking.code}`, href: `/account/bookings/${booking.id}` },
        { label: 'Báo sự cố', active: true },
      ]}
    />
  );
  const back = (
    <Link href={`/account/bookings/${booking.id}`} className={linkButton('default')}>
      Xem đơn
    </Link>
  );

  if (open.isSuccess || disputeQuery.data) {
    return (
      <>
        {breadcrumb}
        <div className="mx-auto max-w-xl px-4 py-14 text-center">
          <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
            <CheckCircle2 className="size-9" aria-hidden />
          </div>
          <h1 className="mt-4 text-2xl font-bold text-foreground">Đã gửi tới StayReco</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Tiền của đơn {booking.code} được giữ lại, khách sạn chưa nhận được. StayReco sẽ nghe cả hai bên rồi phân xử;
            nếu bạn đúng, tiền được hoàn vào Ví StayReco. Bạn sẽ nhận thông báo khi có kết quả.
          </p>
          <div className="mt-6 flex justify-center">{back}</div>
        </div>
      </>
    );
  }

  if (!canDispute(booking)) {
    return (
      <>
        {breadcrumb}
        <div className="mx-auto max-w-lg px-4 py-14">
          <EmptyState
            icon={ShieldAlert}
            title="Chưa thể báo sự cố cho đơn này"
            description={
              booking.paymentStatus === 'REFUND_PENDING'
                ? 'Khách sạn đang xem yêu cầu hoàn tiền của bạn. Nếu bị từ chối không đúng, bạn có thể quay lại đây.'
                : booking.status === 'CONFIRMED'
                  ? 'Trước ngày nhận phòng, bạn có thể huỷ đơn theo chính sách huỷ. Báo sự cố dành cho khi tới nơi gặp vấn đề, hoặc khi bị từ chối hoàn tiền.'
                  : `Báo sự cố mở tới ${DISPUTE_LIMITS.daysAfterCheckOut} ngày sau ngày trả phòng, cho đơn đã thanh toán.`
            }
            action={back}
          />
        </div>
      </>
    );
  }

  const submit = () => {
    setError(null);
    if (!reason) {
      setError('Chọn điều đã xảy ra.');
      return;
    }
    const result = validateWith(openDisputeSchema, { reason, description });
    if (result.errors) {
      setError('Kể lại sự việc ít nhất 10 ký tự để StayReco hiểu rõ.');
      return;
    }
    open.mutate();
  };

  return (
    <>
      {breadcrumb}
      <div className="mx-auto w-full max-w-2xl space-y-5 px-4 py-8 sm:px-6">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-foreground">
            <AlertTriangle className="size-6 text-amber-600" aria-hidden /> Báo sự cố
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {booking.hotel.name} · {formatDate(booking.checkIn)} – {formatDate(booking.checkOut)} · đã trả{' '}
            {formatMoney(booking.invoice.total)}
          </p>
        </div>

        <Card className="space-y-3 rounded-xl border border-border bg-card p-5 shadow-xs">
          <p className="text-sm font-semibold text-foreground">Điều gì đã xảy ra?</p>
          <div className="grid gap-2" role="radiogroup" aria-label="Lý do">
            {DISPUTE_REASONS.map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={reason === value}
                onClick={() => setReason(value)}
                className={cn(
                  'rounded-lg border px-4 py-3 text-left transition-colors',
                  reason === value ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border hover:bg-muted/50',
                )}
              >
                <span className="block text-sm font-semibold text-foreground">{disputeReasonLabels[value].label}</span>
                <span className="block text-xs text-muted-foreground">{disputeReasonLabels[value].hint}</span>
              </button>
            ))}
          </div>
        </Card>

        <Card className="space-y-2 rounded-xl border border-border bg-card p-5 shadow-xs">
          <label htmlFor="dispute-description" className="text-sm font-semibold text-foreground">
            Kể lại sự việc
          </label>
          <Textarea
            id="dispute-description"
            rows={5}
            maxLength={DISPUTE_LIMITS.textMax}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Ví dụ: Tôi tới lúc 15:00 ngày 20/12, lễ tân báo hết phòng và không sắp xếp chỗ khác."
          />
          <p className="text-xs text-muted-foreground">
            Ghi rõ thời gian, người bạn đã gặp. StayReco sẽ đọc cả phần giải trình của khách sạn trước khi phân xử.
          </p>
        </Card>

        <Card className="space-y-3 rounded-xl border border-border bg-card p-5 shadow-xs">
          <p className="text-sm font-semibold text-foreground">Bằng chứng (không bắt buộc)</p>
          {reason && <EvidenceHints reason={reason} side="CUSTOMER" />}
          <EvidencePicker value={files} onChange={setFiles} />
          <p className="text-xs text-muted-foreground">
            Chỉ StayReco xem được tệp của bạn; khách sạn không thấy.
          </p>
        </Card>

        <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Sau khi gửi, tiền của đơn được giữ lại, khách sạn chưa rút được. Mỗi đơn chỉ báo sự cố một lần.
        </p>
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Link href={`/account/bookings/${booking.id}`} className={linkButton('outline')}>
            Quay lại
          </Link>
          <Button onClick={submit} disabled={open.isPending} className="gap-1.5">
            {open.isPending && <Loader2 className="size-4 animate-spin" />} Gửi tới StayReco
          </Button>
        </div>
      </div>
    </>
  );
}
