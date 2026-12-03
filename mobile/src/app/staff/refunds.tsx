import { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import type { PaymentStatus } from '@stayreco/shared';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { Banner, Card, FilterChips, KV, StaffScreen, accent, s, useStaffHotel } from '@/features/staff/ui';
import { itemsLabel, formatDate, formatVnd } from '@/lib/stay';
import { getHotelBookings } from '@/services/staff.service';

// Như /staff/refunds của web: đang chờ, và các đơn đã hoàn (một phần hoặc toàn bộ).
type Tab = 'pending' | 'done';
const tabs: { key: Tab; label: string }[] = [
  { key: 'pending', label: 'Đang chờ' },
  { key: 'done', label: 'Đã hoàn tiền' },
];

export default function StaffRefundsScreen() {
  const { hotelId } = useStaffHotel();
  const [tab, setTab] = useState<Tab>('pending');
  const params = {
    paymentStatus: tab === 'pending' ? (['REFUND_PENDING'] as PaymentStatus[]) : (['REFUNDED', 'PARTIALLY_REFUNDED'] as PaymentStatus[]),
    sort: 'created-desc' as const,
    pageSize: 50,
  };
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['staff', 'bookings', hotelId, params],
    queryFn: () => getHotelBookings(hotelId!, params),
    enabled: !!hotelId,
  });

  return (
    <StaffScreen title="Yêu cầu hoàn tiền">
      <Banner
        icon="currency_exchange"
        tone="clay"
        title="Quy trình hoàn tiền"
        text="Khách hủy đơn có tiền hoàn → bạn kiểm tra và chuyển lên chủ khách sạn kèm ghi chú → chủ khách sạn duyệt hoặc từ chối. Chạm vào một đơn để xử lý."
      />
      <FilterChips items={tabs} value={tab} onChange={setTab} />
      {isPending ? (
        <ActivityIndicator color={colors.primary} />
      ) : isError ? (
        <Card>
          <Text variant="small" color={colors.error}>
            Không tải được yêu cầu hoàn tiền (cần quyền REFUND).
          </Text>
          <Button label="Thử lại" leadingIcon="refresh" variant="secondary" onPress={() => void refetch()} />
        </Card>
      ) : data.bookings.length === 0 ? (
        <Text variant="small" color={colors.onSurfaceVariant} center>
          {tab === 'pending' ? 'Không có yêu cầu hoàn tiền nào đang chờ.' : 'Chưa có đơn nào được hoàn tiền.'}
        </Text>
      ) : (
        data.bookings.map((b) => (
          <Card key={b.id}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Đơn ${b.code}`} onPress={() => router.push({ pathname: '/staff/bookings/[id]', params: { id: b.id } })} style={{ gap: 8 }}>
              <View className={s.between}>
                <Text variant="label" weight="bold" color={accent}>
                  #{b.code}
                </Text>
                <Icon name="chevron_right" size={18} color={colors.outline} />
              </View>
              <KV label="Hạng phòng" value={itemsLabel(b.items)} />
              <KV label="Lưu trú" value={`${formatDate(b.checkIn)} - ${formatDate(b.checkOut)}`} />
              <KV label="Khách" value={b.guestName} />
              <KV label="Đã thanh toán" value={formatVnd(b.totalAmount)} strong />
              {tab === 'done' && <KV label="Trạng thái" value={b.paymentStatus === 'REFUNDED' ? 'Đã hoàn toàn bộ' : 'Đã hoàn một phần'} />}
            </Pressable>
          </Card>
        ))
      )}
    </StaffScreen>
  );
}
