import { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { RoomOption } from '@stayreco/shared';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { QrScanner } from '@/features/staff/QrScanner';
import { DeskList } from '@/features/staff/DeskList';
import { Banner, Card, CardHead, CleanRoomButton, KV, StaffScreen, SuccessSheet, accent, s, useStaffHotel } from '@/features/staff/ui';
import { bookingStatusLabel, formatDate, formatVnd } from '@/lib/stay';
import { apiErrorInfo, apiErrorMessage } from '@/services/ApiService';
import { checkInBooking, getRoomOptions, getRoomTypes, lookupBooking, toLookup } from '@/services/staff.service';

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

  // Mỗi hạng phòng đã đặt cần đúng số phòng của hạng đó (BR-10), như check-in bên web.
  const quotas = new Map((booking?.items ?? []).map((item) => [item.roomType.id, item.rooms]));
  const held = options.data?.held ?? [];
  const upgrades = options.data?.upgrades ?? [];
  const rooms = [...held, ...(options.data?.available ?? []), ...upgrades];
  // Tên hạng của phòng nâng hạng: đơn chỉ có tên các hạng đã đặt.
  const roomTypes = useQuery({ queryKey: ['staff', 'room-types', hotelId], queryFn: () => getRoomTypes(hotelId!), enabled: !!hotelId && upgrades.length > 0 });
  // Theo từng hạng: phòng đang giữ đã sẵn sàng trước (phòng giữ có thể còn CLEANING), thiếu thì lấy phòng trống cùng hạng.
  const defaults = [...quotas.entries()].flatMap(([typeId, quota]) =>
    [...held.filter((r) => r.status === 'AVAILABLE'), ...(options.data?.available ?? [])]
      .filter((r) => r.roomTypeId === typeId)
      .slice(0, quota)
      .map((r) => r.id),
  );
  const selected = chosen ?? defaults;
  const countOf = (typeId: string) => rooms.filter((r) => r.roomTypeId === typeId && selected.includes(r.id)).length;
  // Phòng nâng hạng lấp chỗ hạng đã đặt còn thiếu; backend tự ghép phòng nâng hạng với hạng được nâng (BR-10).
  const ready = !!booking && quotas.size > 0 && selected.length === booking.rooms && [...quotas.entries()].every(([typeId, quota]) => countOf(typeId) <= quota);
  const roomNumbers = rooms.filter((r) => selected.includes(r.id)).map((r) => r.roomNumber);
  const typeName = (typeId: string) =>
    booking?.items.find((item) => item.roomType.id === typeId)?.roomType.name ?? roomTypes.data?.find((t) => t.id === typeId)?.name ?? '';
  const upgradeTypeIds = [...new Set(upgrades.map((r) => r.roomTypeId))];

  const roomRow = (r: RoomOption) => {
    const on = selected.includes(r.id);
    const isHeld = held.some((h) => h.id === r.id);
    // Backend chỉ nhận phòng AVAILABLE: phòng đang dọn phải được đánh dấu dọn xong trước.
    const clean = r.status === 'AVAILABLE';
    return (
      <Pressable
        key={r.id}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: on, disabled: !clean }}
        disabled={!clean}
        accessibilityLabel={`Phòng ${r.roomNumber}`}
        onPress={() => toggle(r)}
        className={`flex-row items-center gap-2.5 rounded-lg p-3 ${on ? 'border-2 border-secondary bg-[#fbf3f0]' : 'border border-surface-container-high'}`}
      >
        <Icon name={on ? 'check_box' : 'check_box_outline_blank'} color={on ? accent : colors.outline} />
        <Text variant="label" weight="bold" className={s.flex}>
          {r.roomNumber}
        </Text>
        {isHeld && <Chip label="Đang giữ" tone="primary" />}
        {!quotas.has(r.roomTypeId) && <Chip label="Nâng hạng" tone="secondary" />}
        {clean ? <Chip label="Sẵn sàng" tone="tertiary" /> : <CleanRoomButton roomId={r.id} roomNumber={r.roomNumber} />}
      </Pressable>
    );
  };

  const search = (raw = input) => {
    const value = raw.trim();
    if (!value) return;
    setInput(value);
    setChosen(null);
    checkIn.reset();
    setQuery(value);
  };
  const toggle = (room: RoomOption) => {
    if (selected.includes(room.id)) return setChosen(selected.filter((x) => x !== room.id));
    const quota = quotas.get(room.roomTypeId);
    const full = selected.length >= (booking?.rooms ?? 0);
    // Phòng nâng hạng: chỉ thêm khi còn thiếu phòng (bỏ bớt một phòng hạng đã đặt trước).
    if (quota === undefined) return full ? undefined : setChosen([...selected, room.id]);
    // Hạng chỉ cần một phòng: chạm phòng khác là đổi luôn, không phải bỏ chọn trước.
    if (quota === 1 && countOf(room.roomTypeId) === 1)
      return setChosen([...selected.filter((id) => !rooms.some((r) => r.id === id && r.roomTypeId === room.roomTypeId)), room.id]);
    if (countOf(room.roomTypeId) < quota && !full) setChosen([...selected, room.id]);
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

      {!query && <DeskList hotelId={hotelId} mode="arrivals" onPick={(code) => search(code)} />}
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
              <KV label="Hạng phòng" value={booking.items.map((item) => `${item.rooms} × ${item.roomType.name}`).join(', ')} strong />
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
              {options.data &&
                [...quotas.entries()].map(([typeId, quota]) => {
                  const typeRooms = rooms.filter((r) => r.roomTypeId === typeId);
                  return (
                    <View key={typeId} className="gap-2">
                      {quotas.size > 1 && (
                        <Text variant="caption" weight="semibold" color={colors.onSurfaceVariant}>
                          {typeName(typeId)}: chọn {quota} phòng ({countOf(typeId)}/{quota})
                        </Text>
                      )}
                      {typeRooms.length === 0 ? (
                        <Text variant="small" color={colors.onSurfaceVariant}>
                          Không còn phòng trống thuộc hạng {typeName(typeId)}.
                        </Text>
                      ) : (
                        typeRooms.map(roomRow)
                      )}
                    </View>
                  );
                })}
              {upgrades.length > 0 && (
                <View className="gap-2">
                  <Text variant="label" weight="bold">
                    Nâng hạng miễn phí
                  </Text>
                  <Text variant="caption" color={colors.onSurfaceVariant}>
                    Hạng khách đặt không còn đủ phòng, nên được xếp phòng hạng khác có giá và sức chứa không thấp hơn. Khách không trả thêm.
                  </Text>
                  {upgradeTypeIds.map((typeId) => (
                    <View key={typeId} className="gap-2">
                      {!!typeName(typeId) && (
                        <Text variant="caption" weight="semibold" color={colors.onSurfaceVariant}>
                          {typeName(typeId)}
                        </Text>
                      )}
                      {upgrades.filter((r) => r.roomTypeId === typeId).map(roomRow)}
                    </View>
                  ))}
                </View>
              )}
              {checkIn.isError && (
                <Text variant="small" color={colors.error}>
                  {apiErrorInfo(checkIn.error).code === 'ROOM_NOT_ASSIGNABLE'
                    ? 'Phòng đã chọn không còn trống, không đúng hạng, hoặc hạng khách đặt vẫn còn phòng nên chưa được nâng hạng. Hãy chọn lại.'
                    : apiErrorMessage(checkIn.error, 'Check-in không thành công.')}
                </Text>
              )}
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
