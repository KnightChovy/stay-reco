import { ActivityIndicator, Pressable, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Chip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { dateInput, formatDate, itemsLabel } from '@/lib/stay';
import { getHotelBookings } from '@/services/staff.service';
import { Card } from './ui';

/**
 * Danh sách sẵn ở quầy (như DeskParts của web): khách đến hôm nay (đã thanh toán, chờ check-in) hoặc khách trả phòng
 * hôm nay và quá hạn. Bấm một đơn là tra đơn đó như khi gõ mã.
 */
export function DeskList({ hotelId, mode, onPick }: { hotelId: string | undefined; mode: 'arrivals' | 'departures'; onPick: (code: string) => void }) {
  const today = dateInput();
  const { data, isPending, isError } = useQuery({
    queryKey: ['staff', 'desk', mode, hotelId, today],
    queryFn: () =>
      mode === 'arrivals'
        ? getHotelBookings(hotelId!, { status: ['CONFIRMED'], paymentStatus: ['PAID'], checkInFrom: today, checkInTo: today, sort: 'check-in-asc', pageSize: 50 })
        : // shortcut: 100 khách đang ở đầu tiên, đủ cho một khách sạn boutique; lọc ngày trả phòng ở máy vì API chỉ lọc ngày nhận.
          getHotelBookings(hotelId!, { status: ['CHECKED_IN'], sort: 'check-in-asc', pageSize: 100 }),
    enabled: !!hotelId,
  });
  const rows = (data?.bookings ?? []).filter((b) => mode === 'arrivals' || b.checkOut <= today).sort((a, b) => a.checkOut.localeCompare(b.checkOut));

  return (
    <Card>
      <Text variant="h3">{mode === 'arrivals' ? 'Khách đến hôm nay' : 'Trả phòng hôm nay & quá hạn'}</Text>
      {isPending && !!hotelId ? (
        <ActivityIndicator color={colors.primary} />
      ) : isError ? (
        <Text variant="small" color={colors.error}>
          Không tải được danh sách.
        </Text>
      ) : rows.length === 0 ? (
        <Text variant="small" color={colors.onSurfaceVariant}>
          {mode === 'arrivals' ? 'Không còn khách nào chờ check-in hôm nay.' : 'Không có khách nào cần trả phòng hôm nay.'}
        </Text>
      ) : (
        rows.map((b) => {
          const overdue = mode === 'departures' && b.checkOut < today;
          return (
            <Pressable
              key={b.id}
              accessibilityRole="button"
              accessibilityLabel={`Xử lý đơn ${b.code}`}
              onPress={() => onPick(b.code)}
              className="flex-row items-center gap-3 border-t border-surface-container py-3"
            >
              <View className="flex-1 gap-0.5">
                <Text variant="small" weight="semibold">
                  #{b.code} · {b.guestName}
                </Text>
                <Text variant="caption" color={colors.onSurfaceVariant}>
                  {itemsLabel(b.items)} · {b.guests} khách
                  {mode === 'departures' ? ` · trả ${formatDate(b.checkOut)}` : ''}
                </Text>
              </View>
              {overdue && <Chip label="Quá hạn" tone="danger" />}
              <Icon name="chevron_right" size={18} color={colors.outline} />
            </Pressable>
          );
        })
      )}
    </Card>
  );
}
