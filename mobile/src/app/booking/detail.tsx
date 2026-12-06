import { ActivityIndicator, ScrollView, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ScreenHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { BookingInvoice, bookingEventLabel } from '@/features/booking/BookingInvoice';
import { itemsLabel, bookingStatusLabel, formatDate, formatVnd } from '@/lib/stay';
import { ReviewAction } from '@/features/booking/ReviewAction';
import { DisputeCard } from '@/features/booking/DisputeCard';
import { getBooking } from '@/services/bookings.service';
import { usePullRefresh } from '@/components/ui/pull-refresh';

const card = 'gap-3 rounded-lg bg-surface-container-lowest p-4 shadow-card';

/** Chi tiết đơn của khách (như /account/bookings/[id] bên web): thông tin lưu trú, hoá đơn và lịch sử. */
export default function BookingDetailScreen() {
  const refresh = usePullRefresh();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: b, isPending, isError, refetch } = useQuery({ queryKey: ['bookings', id], queryFn: () => getBooking(id), enabled: !!id });

  if (!b)
    return (
      <View className="flex-1 bg-surface">
        <ScreenHeader title="Chi tiết đặt phòng" />
        <View className="flex-1 items-center justify-center gap-3 p-6">
          {isPending && !!id ? (
            <ActivityIndicator color={colors.primary} />
          ) : (
            <>
              <Text variant="small" color={colors.onSurfaceVariant} center>
                {isError ? 'Không tải được đơn đặt phòng.' : 'Thiếu mã đơn.'}
              </Text>
              {isError && <Button label="Thử lại" leadingIcon="refresh" variant="secondary" size="sm" onPress={() => void refetch()} />}
            </>
          )}
        </View>
      </View>
    );

  const hasVoucher = b.status === 'CONFIRMED' || b.status === 'CHECKED_IN';

  return (
    <View className="flex-1 bg-surface">
      <ScreenHeader title={`Đơn #${b.code}`} />
      <ScrollView refreshControl={refresh} contentContainerClassName="gap-4 p-4 pb-8" showsVerticalScrollIndicator={false}>
        <View className={card}>
          <View className="flex-row items-start justify-between gap-2">
            <View className="flex-1">
              <Text variant="h3">{b.hotel.name}</Text>
              <Text variant="caption" color={colors.onSurfaceVariant}>
                {b.hotel.city}
              </Text>
            </View>
            <Chip label={bookingStatusLabel[b.status]} tone={hasVoucher ? 'tertiary' : b.status === 'PENDING' ? 'secondary' : 'neutral'} />
          </View>
          <Text variant="small">
            {formatDate(b.checkIn)} – {formatDate(b.checkOut)} · {b.nights} đêm
          </Text>
          <Text variant="small" color={colors.onSurfaceVariant}>
            {itemsLabel(b.items)} · {b.guests} khách · {b.guestName}
          </Text>
          {b.status === 'PENDING' && <Button label="Tiếp tục thanh toán" leadingIcon="payments" onPress={() => router.push({ pathname: '/booking/payment', params: { id: b.id } })} />}
          {hasVoucher && <Button label="Voucher check-in" leadingIcon="qr_code_2" variant="secondary" onPress={() => router.push({ pathname: '/confirmation', params: { id: b.id } })} />}
          {b.status === 'COMPLETED' && <ReviewAction bookingId={b.id} />}
          {b.status === 'CONFIRMED' && b.paymentStatus !== 'REFUND_PENDING' && (
            <View className="flex-row gap-2">
              <Button label="Đổi thông tin" leadingIcon="edit_note" variant="ghost" size="sm" className="flex-1" onPress={() => router.push({ pathname: '/booking/change', params: { id: b.id } })} />
              <Button label="Huỷ đặt phòng" leadingIcon="cancel" variant="ghost" size="sm" className="flex-1" onPress={() => router.push({ pathname: '/booking/cancel', params: { id: b.id } })} />
            </View>
          )}
        </View>
        <View className={card}>
          <Text variant="h3">Thông tin khách lưu trú</Text>
          <Info label="Khách nhận phòng" value={b.guestName} />
          <Info label="Số điện thoại" value={b.contactPhone} />
          <Info label="Giờ đến dự kiến" value={b.arrivalTime ?? 'Chưa chọn'} />
          <Info label="Yêu cầu đặc biệt" value={b.specialRequests ?? 'Không có'} />
          {b.assignedRooms.length > 0 && <Info label="Phòng" value={b.assignedRooms.map((r) => r.roomNumber).join(', ')} />}
        </View>
        <View className={card}>
          <Text variant="h3">Chính sách huỷ</Text>
          <Text variant="small" color={colors.onSurfaceVariant}>
            {b.cancellation.freeUntil
              ? `Miễn phí huỷ trước ${new Date(b.cancellation.freeUntil).toLocaleString('vi-VN')}. Sau đó phí huỷ là ${b.cancellation.feePercent}% tiền phòng.`
              : `Đơn không huỷ miễn phí. Phí huỷ là ${b.cancellation.feePercent}% tiền phòng.`}
            {b.invoice.addOnsTotal > 0 && ' Dịch vụ đặt kèm luôn được hoàn đủ.'}
          </Text>
          {!!b.cancelReason && (
            <Text variant="small" color={colors.onSurfaceVariant}>
              Lý do huỷ: {b.cancelReason}
            </Text>
          )}
          {b.refundRejection && (
            <Text variant="small" color={colors.error}>
              Khách sạn từ chối hoàn tiền ({new Date(b.refundRejection.at).toLocaleString('vi-VN')}): {b.refundRejection.reason}
            </Text>
          )}
          {b.refund && (
            <View className="gap-2 rounded-md bg-surface-container-low p-3">
              <Text variant="small" weight="semibold">
                Hoàn tiền {formatVnd(b.refund.amount)}
              </Text>
              <Text variant="caption" color={colors.onSurfaceVariant}>
                {b.refund.status === 'REFUND_PENDING'
                  ? 'Đang chờ khách sạn duyệt. Tiền về Ví StayReco ngay khi được duyệt.'
                  : 'Tiền đã vào Ví StayReco của bạn.'}
              </Text>
              {b.refund.status !== 'REFUND_PENDING' && (
                <Button label="Xem ví" leadingIcon="account_balance_wallet" variant="secondary" size="sm" onPress={() => router.push('/account/wallet')} />
              )}
            </View>
          )}
        </View>

        <DisputeCard booking={b} className={card} />
        <View className={card}>
          <Text variant="h3">Hoá đơn</Text>
          <BookingInvoice booking={b} />
        </View>

        <View className={card}>
          <Text variant="h3">Lịch sử đơn</Text>
          {b.timeline.map((t, i) => (
            <View key={`${t.at}-${i}`} className="flex-row items-center gap-2.5">
              <View className="h-2 w-2 rounded bg-primary" />
              <View className="flex-1">
                <Text variant="small" weight="semibold">
                  {bookingEventLabel(t.event)}
                </Text>
                <Text variant="caption" color={colors.onSurfaceVariant}>
                  {new Date(t.at).toLocaleString('vi-VN')}
                </Text>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row justify-between gap-3">
      <Text variant="small" color={colors.onSurfaceVariant}>
        {label}
      </Text>
      <Text variant="small" weight="semibold" className="flex-1 text-right">
        {value}
      </Text>
    </View>
  );
}
