import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import type { WalletTxnType } from '@stayreco/shared';
import { ScreenHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { usePagedList } from '@/lib/paged';
import { formatDate, formatVnd } from '@/lib/stay';
import { getMyBookings } from '@/services/bookings.service';
import { getMyWallet, getWalletTransactions } from '@/services/rewards.service';
import { usePullRefresh } from '@/components/ui/pull-refresh';

const txnLabel: Record<WalletTxnType, string> = {
  BOOKING_PAYMENT: 'Thanh toán đặt phòng',
  COMMISSION: 'Hoa hồng',
  PAYOUT: 'Rút tiền',
  REFUND: 'Hoàn tiền hủy phòng',
  TOPUP: 'Nạp tiền',
  ADJUSTMENT: 'Điều chỉnh',
  SETTLEMENT: 'Đối soát',
};

// Ví khách có tiền hoàn và tiền nạp cho một đơn (W4) vào, tiền trả đơn ra; các loại khác thuộc ví khách sạn.
const filters: { label: string; type?: WalletTxnType }[] = [
  { label: 'Tất cả' },
  { label: 'Tiền hoàn', type: 'REFUND' },
  { label: 'Nạp ví', type: 'TOPUP' },
  { label: 'Trả đặt phòng', type: 'BOOKING_PAYMENT' },
];

export default function WalletScreen() {
  const refresh = usePullRefresh();
  const wallet = useQuery({ queryKey: ['wallet'], queryFn: getMyWallet });
  // Như web: hoàn tiền đang chờ và đơn chờ thanh toán đều nằm trong "sắp tới"; 100 đơn đầu là đủ.
  const upcoming = useQuery({ queryKey: ['bookings', 'mine', 'upcoming', 'wallet'], queryFn: () => getMyBookings({ tab: 'upcoming', page: 1, pageSize: 100 }) });
  const upcomingBookings = upcoming.data?.bookings ?? [];
  const waitingRefunds = upcomingBookings.filter((b) => b.paymentStatus === 'REFUND_PENDING');
  const balance = wallet.data?.balanceAvailable ?? 0;
  // Đơn chờ thanh toán ví trả được: ngay, hoặc sau khi nạp phần còn thiếu (W4).
  const payable = balance > 0 ? upcomingBookings.find((b) => b.status === 'PENDING') : undefined;
  const shortfall = payable ? payable.totalAmount - balance : 0;
  const [type, setType] = useState<WalletTxnType>();
  const txns = usePagedList(['wallet', 'transactions', type ?? 'all'], (page) =>
    getWalletTransactions({ page, pageSize: 20, ...(type ? { type: [type] } : {}) }).then((r) => ({
      items: r.transactions,
      meta: r.meta,
    })),
  );

  return (
    <View className="flex-1 bg-surface">
      <ScreenHeader title="Ví StayReco" />
      <ScrollView refreshControl={refresh} contentContainerClassName="gap-4 p-4 pb-8" showsVerticalScrollIndicator={false}>
        {wallet.isError ? (
          <View className="items-center gap-3 py-6">
            <Text variant="small" color={colors.onSurfaceVariant} center>
              Không tải được ví. Vui lòng kiểm tra kết nối.
            </Text>
            <Button label="Thử lại" leadingIcon="refresh" variant="secondary" size="sm" onPress={() => wallet.refetch()} />
          </View>
        ) : (
          <View className="gap-2 rounded-lg bg-primary-container p-4">
            <Text variant="caption" weight="semibold" color={colors.onPrimaryContainer}>
              SỐ DƯ KHẢ DỤNG
            </Text>
            <Text variant="h2" color={colors.white}>
              {wallet.data ? formatVnd(wallet.data.balanceAvailable) : '...'}
            </Text>
            <Button label="Nạp tiền" leadingIcon="add" variant="secondary" size="sm" onPress={() => router.push('/account/wallet-top-up')} />
          </View>
        )}

        {payable && (
          <View className="gap-2.5 rounded-lg bg-surface-container-lowest p-4 shadow-card">
            <View className="flex-row gap-2.5">
              <Icon name="payments" size={20} color={colors.primary} />
              <View className="flex-1">
                <Text variant="small" weight="semibold">
                  Đơn #{payable.code} đang chờ thanh toán
                </Text>
                <Text variant="caption" color={colors.onSurfaceVariant}>
                  {payable.hotel.name} · {formatVnd(payable.totalAmount)}.{' '}
                  {shortfall > 0
                    ? `Ví còn thiếu ${formatVnd(shortfall)}: nạp thêm số này với mã đơn, ví sẽ tự trả trọn đơn.`
                    : 'Số dư ví của bạn đủ để trả toàn bộ đơn này.'}
                </Text>
              </View>
            </View>
            <Button
              label={shortfall > 0 ? 'Nạp thêm và thanh toán' : 'Thanh toán bằng ví'}
              leadingIcon="account_balance_wallet"
              onPress={() => router.push({ pathname: '/booking/payment', params: { id: payable.id } })}
            />
          </View>
        )}

        {waitingRefunds.length > 0 && (
          <View className="gap-2.5 rounded-lg bg-[#fff0d9] p-4">
            <Text variant="small" weight="bold" color="#7a4600">
              Đang chờ khách sạn duyệt hoàn tiền
            </Text>
            <Text variant="caption" color="#7a4600">
              Tiền hoàn chưa vào số dư cho đến khi khách sạn duyệt. Nếu khách sạn chưa duyệt trước giờ nhận phòng, hệ thống tự duyệt.
            </Text>
            {waitingRefunds.map((b) => (
              <Pressable
                key={b.id}
                accessibilityRole="button"
                onPress={() => router.push({ pathname: '/booking/detail', params: { id: b.id } })}
                className="flex-row items-center justify-between gap-3 rounded-md bg-surface-container-lowest px-3 py-3"
              >
                <View className="flex-1">
                  <Text variant="small" weight="semibold" numberOfLines={1}>
                    {b.hotel.name}
                  </Text>
                  <Text variant="caption" color={colors.onSurfaceVariant}>
                    #{b.code} · nhận phòng {formatDate(b.checkIn)}
                  </Text>
                </View>
                <Text variant="caption" weight="semibold" color={colors.primary}>
                  Xem số tiền hoàn ›
                </Text>
              </Pressable>
            ))}
          </View>
        )}

        <View className="flex-row gap-2.5 rounded-md bg-surface-container p-3.5">
          <Icon name="info" size={18} color={colors.primaryContainer} />
          <Text variant="caption" color={colors.onSurfaceVariant} className="flex-1">
            Tiền hoàn từ các đơn đã hủy và tiền nạp thêm khi thanh toán một đơn được cộng vào ví. Số dư dùng để trả cả một đơn đặt
            phòng ở bước thanh toán; chưa rút về tài khoản ngân hàng được.
          </Text>
        </View>

        <View className="gap-3 rounded-lg bg-surface-container-lowest p-4 shadow-card">
          <Text variant="h3">Giao dịch</Text>
          <View className="flex-row flex-wrap gap-2">
            {filters.map((f) => (
              <Chip
                key={f.label}
                label={f.label}
                tone={f.type === type ? 'selected' : 'outline'}
                onPress={() => setType(f.type)}
              />
            ))}
          </View>
          {txns.isError ? (
            <Text variant="small" color={colors.onSurfaceVariant}>
              Không tải được giao dịch.
            </Text>
          ) : txns.items?.length === 0 ? (
            <Text variant="small" color={colors.onSurfaceVariant}>
              Chưa có giao dịch nào.
            </Text>
          ) : (
            txns.items?.map((t) => (
              <View key={t.id} className="flex-row items-center justify-between gap-2">
                <View className="flex-1">
                  <Text variant="small" weight="semibold">
                    {t.type === 'TOPUP' && !t.booking ? 'Nạp tiền vào ví' : txnLabel[t.type]}
                    {t.booking ? ` • ${t.booking.code}` : ''}
                  </Text>
                  <Text variant="caption" color={colors.onSurfaceVariant}>
                    {new Date(t.createdAt).toLocaleString('vi-VN')}
                  </Text>
                </View>
                <Text variant="small" weight="bold" color={t.amount < 0 ? colors.error : colors.tertiary}>
                  {t.amount > 0 ? '+' : '-'}
                  {formatVnd(Math.abs(t.amount))}
                </Text>
              </View>
            ))
          )}
          {txns.hasMore && (
            <Button
              label={txns.loadingMore ? 'Đang tải...' : 'Xem thêm'}
              variant="ghost"
              size="sm"
              disabled={txns.loadingMore}
              onPress={txns.loadMore}
            />
          )}
        </View>
      </ScrollView>
    </View>
  );
}
