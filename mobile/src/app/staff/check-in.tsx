import { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { QrScanner } from '@/features/staff/QrScanner';
import { Banner, Card, CardHead, CleanRoomButton, KV, StaffScreen, SuccessSheet, accent, s, useStaffHotel } from '@/features/staff/ui';
import { bookingStatusLabel, formatDate, formatVnd } from '@/lib/stay';
import { apiErrorMessage } from '@/services/ApiService';
import { checkInBooking, getRoomOptions, lookupBooking, toLookup } from '@/services/staff.service';

export default function StaffCheckInScreen() {
  // `scan=1`: mở từ nút "Quét QR" trên thanh tab, bật camera ngay.
  const params = useLocalSearchParams<{ code?: string; scan?: string }>();
  const { hotelId } = useStaffHotel();
  const queryClient = useQueryClient();
  const [input, setInput] = useState(params.code ?? '');
  const [query, setQuery] = useState(params.code?.trim() || '');
  const [chosen, setChosen] = useState<string[] | null>(null);
  const [scanning, setScanning] = useState(params.scan === '1');

  const lookup = useQuery({
    queryKey: ['staff', 'lookup', hotelId, query],
    queryFn: () => lookupBooking(hotelId!, toLookup(query)),
    enabled: !!hotelId && !!query,
  });
  const booking = lookup.data;
  const checkIn = useMutation({
    mutationFn: (roomIds: string[]) => checkInBooking(booking!.id, { roomIds }),
    // Không await (để màn chuyển ngay sang trạng thái thành công) và bỏ qua 'room-options': đơn đã đổi trạng thái nên API đó trả 409.
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['staff'], predicate: (q) => q.queryKey[1] !== 'room-options' }),
  });
  const canCheckIn = booking?.status === 'CONFIRMED' && booking.paymentStatus === 'PAID';
  // Sau khi check-in xong đơn là CHECKED_IN, gọi lại room-options sẽ trả 409.
  const options = useQuery({
    queryKey: ['staff', 'room-options', booking?.id],
    queryFn: () => getRoomOptions(booking!.id),
    enabled: !!canCheckIn && !checkIn.isSuccess,
  });

  // Ưu tiên phòng đang giữ mà đã sẵn sàng (phòng giữ có thể còn CLEANING), thiếu thì lấy phòng trống cùng hạng.
  const defaults = booking
    ? [
        ...(options.data?.held.filter((r) => r.status === 'AVAILABLE').map((r) => r.id) ?? []),
        ...(options.data?.available.map((r) => r.id) ?? []),
      ].slice(0, booking.rooms)
    : [];
  const selected = chosen ?? defaults;
  const ready = !!booking && selected.length === booking.rooms;
  const rooms = [...(options.data?.held ?? []), ...(options.data?.available ?? [])];
  const roomNumbers = rooms.filter((r) => selected.includes(r.id)).map((r) => r.roomNumber);

  const search = (raw = input) => {
    const value = raw.trim();
    if (!value) return;
    setInput(value);
    setChosen(null);
    checkIn.reset();
    setQuery(value);
  };
  const toggle = (id: string) => {
    if (!booking) return;
    if (selected.includes(id)) setChosen(selected.filter((x) => x !== id));
    else if (selected.length < booking.rooms) setChosen([...selected, id]);
  };

  return (
    <StaffScreen
      title="Check-in & gán phòng"
      right={
        booking ? (
          <Button label="Chi tiết đơn" variant="ghost" size="sm" onPress={() => router.push({ pathname: '/staff/bookings/[id]', params: { id: booking.id } })} />
        ) : undefined
      }
      footer={
        canCheckIn && !checkIn.isSuccess ? (
          <Button
            label={checkIn.isPending ? 'Đang check-in…' : 'Hoàn tất check-in'}
            leadingIcon="check_circle"
            size="lg"
            disabled={!ready || checkIn.isPending}
            className={s.flex} style={{ backgroundColor: accent }}
            onPress={() => checkIn.mutate(selected)}
          />
        ) : undefined
      }
    >
      <Card>
        <Input
          icon="search"
          placeholder="Mã đơn (SR-261031-1234) hoặc token QR"
          autoCapitalize="characters"
          value={input}
          onChangeText={setInput}
          onSubmitEditing={() => search()}
          returnKeyType="search"
          accessibilityLabel="Mã đơn hoặc token QR"
        />
        <View className={s.row}>
          <Button label="Quét QR" leadingIcon="qr_code_scanner" className={s.flex} disabled={!hotelId} onPress={() => setScanning(true)} style={{ backgroundColor: accent }} />
          <Button label="Tìm mã" leadingIcon="search" variant="secondary" className={s.flex} disabled={!input.trim() || !hotelId} onPress={() => search()} />
        </View>
        <Text variant="caption" color={colors.onSurfaceVariant}>
          Có thể nhập mã không dấu gạch, ví dụ SR2610311234. Chỉ check-in được từ ngày nhận phòng đến trước ngày trả phòng.
        </Text>
      </Card>

      {lookup.isFetching && <ActivityIndicator color={colors.primary} />}
      {lookup.isError && <Banner icon="error" tone="danger" title="Không tìm thấy đơn" text={apiErrorMessage(lookup.error, 'Mã đơn hoặc token QR không hợp lệ.')} />}

      {booking && (
        <>
          <Card>
            <CardHead icon="person" title={`Đơn #${booking.code}`} right={<Chip label={bookingStatusLabel[booking.status]} tone={canCheckIn ? 'primary' : 'neutral'} />} />
            <Text variant="label" weight="bold">
              {booking.guestName}
            </Text>
            <Text variant="caption" color={colors.onSurfaceVariant}>
              SĐT: {booking.contactPhone}
              {booking.arrivalTime ? ` · Đến khoảng ${booking.arrivalTime}` : ''}
            </Text>
            <View className={s.box}>
              <KV label="Hạng phòng" value={booking.roomType.name} strong />
              <KV label="Lưu trú" value={`${booking.nights} đêm (${formatDate(booking.checkIn)} - ${formatDate(booking.checkOut)})`} />
              <KV label="Số khách / phòng" value={`${booking.guests} khách · ${booking.rooms} phòng`} />
              <KV label="Tổng tiền" value={formatVnd(booking.totalAmount)} strong />
            </View>
            {!!booking.specialRequests && <Text variant="small">Yêu cầu: {booking.specialRequests}</Text>}
          </Card>

          {!canCheckIn && !checkIn.isSuccess && (
            <Banner
              icon="info"
              tone="amber"
              title="Đơn chưa thể check-in"
              text={booking.paymentStatus === 'REFUND_PENDING' ? 'Đơn đang chờ quyết định hoàn tiền; khách sạn cần xử lý trước.' : 'Chỉ đơn đã xác nhận và đã thanh toán mới check-in được.'}
            />
          )}

          {canCheckIn && !checkIn.isSuccess && (
            <Card>
              <CardHead icon="apartment" title={`Chọn ${booking.rooms} phòng (${selected.length}/${booking.rooms})`} />
              {options.isPending && <ActivityIndicator color={colors.primary} />}
              {options.isError && <Text variant="small" color={colors.error}>{apiErrorMessage(options.error, 'Không tải được danh sách phòng.')}</Text>}
              {options.data && rooms.length === 0 && (
                <Text variant="small" color={colors.onSurfaceVariant}>
                  Không còn phòng trống thuộc hạng này.
                </Text>
              )}
              {rooms.map((r) => {
                const on = selected.includes(r.id);
                const held = options.data?.held.some((h) => h.id === r.id);
                // Backend chỉ nhận phòng AVAILABLE: phòng đang dọn phải được đánh dấu dọn xong trước.
                const clean = r.status === 'AVAILABLE';
                return (
                  <Pressable
                    key={r.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on, disabled: !clean }}
                    disabled={!clean}
                    accessibilityLabel={`Phòng ${r.roomNumber}`}
                    onPress={() => toggle(r.id)}
                    className={`flex-row items-center gap-2.5 rounded-lg p-3 ${on ? 'border-2 border-secondary bg-[#fbf3f0]' : 'border border-surface-container-high'}`}
                  >
                    <Icon name={on ? 'check_box' : 'check_box_outline_blank'} color={on ? accent : colors.outline} />
                    <Text variant="label" weight="bold" className={s.flex}>
                      {r.roomNumber}
                    </Text>
                    {held && <Chip label="Đang giữ" tone="primary" />}
                    {clean ? <Chip label="Sẵn sàng" tone="tertiary" /> : <CleanRoomButton roomId={r.id} roomNumber={r.roomNumber} />}
                  </Pressable>
                );
              })}
              {checkIn.isError && <Text variant="small" color={colors.error}>{apiErrorMessage(checkIn.error, 'Check-in không thành công.')}</Text>}
            </Card>
          )}
        </>
      )}

      <QrScanner
        visible={scanning}
        onClose={() => setScanning(false)}
        onScanned={(value) => {
          setScanning(false);
          search(value);
        }}
      />

      <SuccessSheet
        visible={checkIn.isSuccess}
        onClose={() => router.back()}
        title="Check-in thành công!"
        text={`Đã gán phòng cho khách ${booking?.guestName ?? ''}.`}
        printLabel="Đóng"
        rows={
          <>
            <KV label="Mã đặt phòng" value={`#${booking?.code ?? ''}`} strong />
            <KV label="Phòng đã gán" value={(checkIn.data?.assignedRooms.map((r) => r.roomNumber) ?? roomNumbers).join(', ')} strong color={accent} />
          </>
        }
      />
    </StaffScreen>
  );
}
