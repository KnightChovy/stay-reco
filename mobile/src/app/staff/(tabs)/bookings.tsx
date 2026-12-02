import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import type { BookingStatus, PaymentStatus } from '@stayreco/shared';
import { usePagedList } from '@/lib/paged';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { Card, FilterChips, StaffTabScreen, accent, s, useStaffHotel } from '@/features/staff/ui';
import { itemsLabel, bookingStatusLabel, dateInput, formatDate, formatVnd } from '@/lib/stay';
import { getHotelBookings } from '@/services/staff.service';

// `CHANGES`: đơn có yêu cầu đổi thông tin chờ khách sạn duyệt.
type Filter = 'all' | 'CHANGES' | 'ARRIVALS' | BookingStatus;
const filters: { key: Filter; label: string }[] = [
  { key: 'all', label: 'Tất cả' },
  { key: 'ARRIVALS', label: 'Hôm nay đến' },
  { key: 'CONFIRMED', label: 'Sắp đến' },
  { key: 'CHECKED_IN', label: 'Đang ở' },
  { key: 'CHANGES', label: 'Chờ duyệt đổi' },
  { key: 'PENDING', label: 'Chờ thanh toán' },
  { key: 'COMPLETED', label: 'Hoàn tất' },
  { key: 'CANCELLED', label: 'Đã hủy' },
];

// Như bộ lọc thanh toán của web; chỉ các trạng thái lễ tân hay cần.
type PayFilter = 'all' | PaymentStatus;
const payFilters: { key: PayFilter; label: string }[] = [
  { key: 'all', label: 'Mọi thanh toán' },
  { key: 'UNPAID', label: 'Chưa thanh toán' },
  { key: 'PAID', label: 'Đã thanh toán' },
  { key: 'REFUND_PENDING', label: 'Chờ hoàn tiền' },
  { key: 'REFUNDED', label: 'Đã hoàn tiền' },
];
// shortcut: khoảng ngày nhận phòng theo mốc có sẵn thay cho ô từ/đến của web; thêm ô chọn ngày khi lễ tân cần.
type DateFilter = 'all' | 'today' | 'week' | 'month';
const dateFilters: { key: DateFilter; label: string }[] = [
  { key: 'all', label: 'Mọi ngày nhận' },
  { key: 'today', label: 'Nhận hôm nay' },
  { key: 'week', label: '7 ngày tới' },
  { key: 'month', label: '30 ngày tới' },
];
const dateRange: Record<Exclude<DateFilter, 'all'>, number> = { today: 0, week: 6, month: 29 };

export default function StaffBookingsScreen() {
  const { hotelId } = useStaffHotel();
  // Mục "Cần xử lý ngay" trên dashboard mở thẳng vào bộ lọc tương ứng (`?filter=CHANGES`).
  const { filter: initial } = useLocalSearchParams<{ filter?: Filter }>();
  const [filter, setFilter] = useState<Filter>(initial ?? 'all');
  // Tab vẫn mounted khi quay lại, nên đổi bộ lọc theo param mỗi lần được mở bằng link mới.
  const [seenInitial, setSeenInitial] = useState(initial);
  if (initial !== seenInitial) {
    setSeenInitial(initial);
    if (initial && filters.some((f) => f.key === initial)) setFilter(initial);
  }
  const [pay, setPay] = useState<PayFilter>('all');
  const [dates, setDates] = useState<DateFilter>('all');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  // Chờ người dùng ngừng gõ rồi mới gọi API.
  useEffect(() => {
    const t = setTimeout(() => setSearch(query.trim()), 400);
    return () => clearTimeout(t);
  }, [query]);

  // Đơn sắp đến / đang ở: gần nhất trước; tất cả, hoàn tất, đã hủy: mới nhất trước.
  const upcoming = ['CONFIRMED', 'CHECKED_IN', 'PENDING', 'CHANGES', 'ARRIVALS'].includes(filter);
  const today = dateInput();
  // "Hôm nay đến": đơn đã xác nhận nhận phòng hôm nay (tab `arrivals` của web).
  const arrivals = filter === 'ARRIVALS';
  const range = arrivals ? { checkInFrom: today, checkInTo: today } : dates === 'all' ? {} : { checkInFrom: today, checkInTo: dateInput(dateRange[dates]) };
  const params = {
    status: arrivals ? (['CONFIRMED'] as BookingStatus[]) : filter === 'all' || filter === 'CHANGES' ? undefined : [filter as BookingStatus],
    changeRequest: filter === 'CHANGES' ? ('PENDING' as const) : undefined,
    paymentStatus: pay === 'all' ? undefined : [pay],
    search: search || undefined,
    sort: upcoming ? ('check-in-asc' as const) : ('check-in-desc' as const),
    ...range,
  };
  const list = usePagedList(
    ['staff', 'bookings', hotelId, params],
    (page) => getHotelBookings(hotelId!, { ...params, page, pageSize: 20 }).then((r) => ({ items: r.bookings, meta: r.meta })),
    !!hotelId,
  );

  return (
    <StaffTabScreen>
      <Text variant="h1">Đặt phòng</Text>
      <Input icon="search" placeholder="Tìm mã đơn, tên khách hoặc SĐT…" value={query} onChangeText={setQuery} accessibilityLabel="Tìm đặt phòng" />
      <FilterChips items={filters} value={filter} onChange={setFilter} />
      <FilterChips items={payFilters} value={pay} onChange={setPay} />
      {!arrivals && <FilterChips items={dateFilters} value={dates} onChange={setDates} />}

      {!list.items && !list.isError ? (
        <ActivityIndicator color={colors.primary} />
      ) : list.isError || !list.items ? (
        <Card>
          <Text variant="small" color={colors.error}>
            Không tải được danh sách đặt phòng.
          </Text>
          <Button label="Thử lại" leadingIcon="refresh" variant="secondary" onPress={list.refetch} />
        </Card>
      ) : list.items.length === 0 ? (
        <Text variant="small" color={colors.onSurfaceVariant} center>
          Không có đơn nào khớp bộ lọc.
        </Text>
      ) : (
        <>
          <Text variant="caption" color={colors.onSurfaceVariant}>
            {list.total} đơn
          </Text>
          {list.items.map((b) => (
            <Card key={b.id}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Đơn ${b.code}`}
                onPress={() => router.push({ pathname: '/staff/bookings/[id]', params: { id: b.id } })}
                className="gap-2"
              >
                <View className={s.between}>
                  <Text variant="label" weight="bold">
                    #{b.code}
                  </Text>
                  <View className={s.row}>
                    <Chip label={bookingStatusLabel[b.status]} tone={b.status === 'CHECKED_IN' ? 'tertiary' : b.status === 'CONFIRMED' ? 'primary' : 'neutral'} />
                    <Icon name="chevron_right" size={18} color={colors.outline} />
                  </View>
                </View>
                <Text variant="small" weight="semibold">
                  {b.guestName} · {b.contactPhone}
                </Text>
                {/* Đặt hộ: người đặt khác người ở (như danh sách của web). */}
                {b.bookedBy.name !== b.guestName && (
                  <Text variant="caption" color={colors.onSurfaceVariant}>
                    Người đặt: {b.bookedBy.name}
                    {b.bookedBy.phone ? ` · ${b.bookedBy.phone}` : ''}
                  </Text>
                )}
                <Text variant="caption" color={colors.onSurfaceVariant}>
                  {itemsLabel(b.items)} · {b.guests} khách
                </Text>
                <View className="flex-row gap-2 rounded-md bg-surface-container-low p-2.5">
                  <Text variant="caption" weight="semibold" className={s.flex}>
                    {formatDate(b.checkIn)} → {formatDate(b.checkOut)} ({b.nights} đêm)
                  </Text>
                  <Text variant="caption" weight="bold">
                    {formatVnd(b.totalAmount)}
                  </Text>
                </View>
              </Pressable>
              {b.status === 'CONFIRMED' && b.paymentStatus === 'PAID' && b.checkIn <= dateInput() && (
                <Button label="Check-in" size="sm" style={{ backgroundColor: accent }} onPress={() => router.push({ pathname: '/staff/check-in', params: { code: b.code } })} />
              )}
              {b.status === 'CHECKED_IN' && (
                <Button label="Check-out" size="sm" style={{ backgroundColor: accent }} onPress={() => router.push({ pathname: '/staff/check-out', params: { code: b.code } })} />
              )}
            </Card>
          ))}
          {list.hasMore && (
            <Button label={list.loadingMore ? 'Đang tải…' : 'Xem thêm'} variant="secondary" disabled={list.loadingMore} onPress={list.loadMore} />
          )}
        </>
      )}
    </StaffTabScreen>
  );
}
