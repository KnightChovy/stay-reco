import { View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { DISPUTE_LIMITS, type Booking, type DisputeReason, type DisputeStatus } from '@stayreco/shared';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { formatVnd } from '@/lib/stay';
import { getBookingDispute } from '@/services/disputes.service';

export const disputeReasons: Record<DisputeReason, { label: string; hint: string }> = {
  NO_ROOM: { label: 'Tới nơi không có phòng', hint: 'Khách sạn báo hết phòng hoặc không nhận đơn khi bạn tới.' },
  WRONG_NO_SHOW: { label: 'Bị ghi không đến dù đã tới', hint: 'Bạn đã tới hoặc đã ở, nhưng đơn bị ghi là không đến.' },
  REFUND_REFUSED: { label: 'Bị từ chối hoàn tiền không đúng', hint: 'Bạn huỷ đúng chính sách mà khách sạn không hoàn.' },
  OTHER: { label: 'Sự cố khác', hint: 'Vấn đề khác liên quan tới tiền của đơn này.' },
};

const statusLabel: Record<DisputeStatus, string> = {
  OPEN: 'Đang chờ StayReco phân xử',
  RESOLVED_FOR_CUSTOMER: 'Đã phân xử: bạn đúng',
  RESOLVED_FOR_HOTEL: 'Đã phân xử: khách sạn đúng',
};

const vnToday = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const plusDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Luật `POST /bookings/:id/dispute` kiểm tra (như canDispute của web), để chỉ hiện nút khi backend sẽ nhận. */
export function canDispute(b: Booking) {
  if (!['CONFIRMED', 'CHECKED_IN', 'COMPLETED', 'NO_SHOW'].includes(b.status)) return false;
  if (b.paymentStatus !== 'PAID' && b.paymentStatus !== 'PARTIALLY_REFUNDED') return false;
  const today = vnToday();
  if (today > plusDays(b.checkOut, DISPUTE_LIMITS.daysAfterCheckOut)) return false;
  // Trước kỳ ở thì khách tự huỷ; chỉ việc bị từ chối hoàn tiền mới lên StayReco.
  if (b.status === 'CONFIRMED' && today < b.checkIn) return !!b.refundRejection;
  return true;
}

const when = (iso: string) => new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });

/** Mục "Báo sự cố" trên chi tiết đơn: nút báo khi được phép, hoặc khiếu nại đã gửi và kết quả. */
export function DisputeCard({ booking, className }: { booking: Booking; className: string }) {
  // Đơn chưa thanh toán (chờ, hết hạn) không thể có khiếu nại: khỏi hỏi backend.
  const paid = booking.status !== 'PENDING' && booking.status !== 'EXPIRED';
  const { data: dispute, isPending } = useQuery({
    queryKey: ['bookings', booking.id, 'dispute'],
    queryFn: () => getBookingDispute(booking.id),
    enabled: paid,
  });
  if (!paid || isPending) return null;
  if (!dispute) {
    if (!canDispute(booking)) return null;
    return (
      <View className={className}>
        <Text variant="h3">Gặp sự cố với đơn này?</Text>
        <Text variant="small" color={colors.onSurfaceVariant}>
          Không có phòng, bị ghi không đến, bị từ chối hoàn tiền: StayReco giữ tiền của đơn lại và phân xử.
        </Text>
        <Button label="Báo sự cố" leadingIcon="report" variant="secondary" onPress={() => router.push({ pathname: '/booking/dispute', params: { id: booking.id } })} />
      </View>
    );
  }

  const asked = dispute.evidenceRequest?.from === 'CUSTOMER' ? dispute.evidenceRequest : null;
  return (
    <View className={className}>
      <View className="flex-row items-start justify-between gap-2">
        <Text variant="h3" className="flex-1">
          Sự cố bạn đã báo
        </Text>
        <Chip label={statusLabel[dispute.status]} tone={dispute.status === 'OPEN' ? 'warning' : dispute.status === 'RESOLVED_FOR_CUSTOMER' ? 'tertiary' : 'neutral'} />
      </View>
      <Text variant="small" weight="semibold">
        {disputeReasons[dispute.reason].label}
      </Text>
      <Text variant="small" color={colors.onSurfaceVariant}>
        {dispute.description}
      </Text>
      {dispute.evidence.length > 0 && (
        <Text variant="caption" color={colors.onSurfaceVariant}>
          Đã gửi {dispute.evidence.length} tệp bằng chứng.
        </Text>
      )}
      {!!dispute.customerAddendum && (
        <Text variant="small" color={colors.onSurfaceVariant}>
          Bạn đã bổ sung: {dispute.customerAddendum}
        </Text>
      )}
      <Text variant="small">
        <Text variant="small" weight="semibold">
          Giải trình của khách sạn:{' '}
        </Text>
        {dispute.hotelResponse ?? 'Chưa có.'}
      </Text>
      {asked && (
        <View className="gap-2 rounded-md bg-[#fff0d9] p-3">
          <Text variant="small" color="#7a4600">
            StayReco cần bạn bổ sung bằng chứng trước {when(asked.dueAt)}: {asked.note}
          </Text>
          <Button label="Gửi bổ sung" leadingIcon="upload" size="sm" onPress={() => router.push({ pathname: '/booking/dispute', params: { id: booking.id, supplement: '1' } })} />
        </View>
      )}
      {dispute.status === 'OPEN' ? (
        <Text variant="caption" color={colors.onSurfaceVariant}>
          Tiền của đơn được giữ lại cho tới khi StayReco phân xử (trước {when(dispute.decideBy)}). Bạn sẽ nhận thông báo khi có kết quả.
        </Text>
      ) : (
        <View className="gap-1 rounded-md bg-surface-container-low p-3">
          <Text variant="small" weight="semibold">
            Kết quả phân xử
          </Text>
          {!!dispute.refundAmount && (
            <Text variant="small">Hoàn {formatVnd(dispute.refundAmount)} vào ví StayReco của bạn.</Text>
          )}
          {!!dispute.resolutionNote && (
            <Text variant="small" color={colors.onSurfaceVariant}>
              {dispute.resolutionNote}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}
