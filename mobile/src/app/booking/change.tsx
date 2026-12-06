import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { alert } from '@/lib/alert';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AxiosError } from 'axios';
import { BOOKING_LIMITS, changeRequestSchema, type Booking, type ChangeRequestInput } from '@stayreco/shared';
import { ScreenHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { Chip } from '@/components/ui/chip';
import { arrivalWindows, formatDate } from '@/lib/stay';
import { getBooking, requestChange } from '@/services/bookings.service';
import { hotelListingQuery } from '@/services/stays.service';

type ApiError = AxiosError<{ code?: string; message?: string }>;

const errorText: Record<string, string> = {
  BOOKING_STATUS_CONFLICT: 'Chỉ đổi được thông tin khi đơn đã xác nhận và chưa nhận phòng.',
  REFUND_DECISION_PENDING: 'Đơn đang chờ khách sạn duyệt hoàn tiền, chưa gửi yêu cầu đổi được.',
  CHANGE_REQUEST_PENDING: 'Bạn đã có một yêu cầu đang chờ khách sạn duyệt.',
};

/** Chỉ gửi các trường khác với đơn; ô để trống ở giờ đến / yêu cầu đặc biệt nghĩa là xóa. */
function diffChanges(b: Booking, form: Record<keyof ChangeRequestInput, string>): Partial<ChangeRequestInput> {
  const out: Partial<ChangeRequestInput> = {};
  if (form.guestName.trim() !== b.guestName) out.guestName = form.guestName;
  // Bỏ khoảng trắng ("091 234 5678"): schema chỉ nhận chữ số.
  const phone = form.contactPhone.replace(/\s/g, '');
  if (phone !== b.contactPhone) out.contactPhone = phone;
  const arrival = form.arrivalTime.trim() || null;
  if (arrival !== b.arrivalTime) out.arrivalTime = arrival;
  const special = form.specialRequests.trim() || null;
  if (special !== b.specialRequests) out.specialRequests = special;
  return out;
}

export default function ChangeBookingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const booking = useQuery({ queryKey: ['bookings', id], queryFn: () => getBooking(id), enabled: !!id });
  const [form, setForm] = useState({ guestName: '', contactPhone: '', arrivalTime: '', specialRequests: '' });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const b = booking.data;
  // Booking không kèm giờ nhận phòng của khách sạn; chưa tải xong thì khung giờ bắt đầu từ 14:00.
  const listing = useQuery({
    ...hotelListingQuery(b?.hotel.id ?? '', { checkIn: b?.checkIn ?? '', checkOut: b?.checkOut ?? '', guests: b?.guests ?? 1, rooms: b?.rooms ?? 1 }),
    enabled: !!b,
  });

  // Điền sẵn mỗi khi đơn được tải lại (cập nhật state lúc render, không cần effect).
  const [filledFrom, setFilledFrom] = useState<typeof b>();
  if (b && filledFrom !== b) {
    setFilledFrom(b);
    setForm({
      guestName: b.guestName,
      contactPhone: b.contactPhone,
      arrivalTime: b.arrivalTime ?? '',
      specialRequests: b.specialRequests ?? '',
    });
  }

  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  const submit = async () => {
    if (!b) return;
    const changes = diffChanges(b, form);
    if (Object.keys(changes).length === 0) {
      setError('Bạn chưa thay đổi thông tin nào.');
      return;
    }
    const input = changeRequestSchema.safeParse(changes);
    if (!input.success) {
      const field = input.error.issues[0]?.path[0];
      setError(
        field === 'contactPhone'
          ? 'Số điện thoại không hợp lệ.'
          : field === 'guestName'
              ? 'Vui lòng nhập tên khách.'
              : 'Thông tin chưa hợp lệ.',
      );
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await requestChange(id, input.data);
      void queryClient.invalidateQueries({ queryKey: ['bookings'] });
      alert('Đã gửi yêu cầu', 'Khách sạn sẽ xem xét và báo lại cho bạn qua email và thông báo.', [
        { text: 'OK', onPress: () => router.back() },
      ]);
    } catch (err) {
      const body = (err as ApiError).response?.data;
      setError((body?.code && errorText[body.code]) || body?.message || 'Không gửi được yêu cầu. Vui lòng thử lại.');
      void queryClient.invalidateQueries({ queryKey: ['bookings', id] });
    } finally {
      setSubmitting(false);
    }
  };

  if (!b) {
    return (
      <View className="flex-1 bg-surface">
        <ScreenHeader title="Đổi thông tin đơn" />
        <View className="flex-1 items-center justify-center p-6">
          <Text variant="small" color={colors.onSurfaceVariant} center>
            {booking.isError || !id ? 'Không tải được thông tin đơn.' : 'Đang tải...'}
          </Text>
        </View>
      </View>
    );
  }

  const windows = arrivalWindows(listing.data?.hotel.checkInTime);
  // Giờ đã lưu ngoài các khung (vd. 14:30 đặt từ web) vẫn hiện thành một chip để không mất.
  const arrival =
    b.arrivalTime && !windows.some((w) => w.value === b.arrivalTime) ? [{ value: b.arrivalTime, label: b.arrivalTime }, ...windows] : windows;
  const pending = b.changeRequest?.status === 'PENDING';
  const rejected = b.changeRequest?.status === 'REJECTED' ? b.changeRequest : null;

  return (
    <KeyboardAvoidingView className="flex-1 bg-surface" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScreenHeader title="Đổi thông tin đơn" />
      <ScrollView contentContainerClassName="gap-4 p-4 pb-8" keyboardShouldPersistTaps="handled">
        <View className="gap-1.5 rounded-lg bg-surface-container-lowest p-4 shadow-card">
          <Text variant="caption" weight="semibold" color={colors.onSurfaceVariant}>
            MÃ ĐƠN: {b.code}
          </Text>
          <Text variant="h3">{b.hotel.name}</Text>
          <Text variant="small" color={colors.onSurfaceVariant}>
            {formatDate(b.checkIn)} - {formatDate(b.checkOut)} • Ngày ở và hạng phòng không đổi được.
          </Text>
        </View>

        {pending && (
          <View className="rounded-lg bg-surface-container-high p-3.5 flex-row items-start gap-2">
            <Icon name="hourglass_top" size={20} color={colors.secondary} />
            <Text variant="small" className="flex-1">
              Yêu cầu gửi lúc {new Date(b.changeRequest!.requestedAt).toLocaleString('vi-VN')} đang chờ khách sạn duyệt.
            </Text>
          </View>
        )}
        {rejected && (
          <View className="rounded-lg bg-surface-container-high p-3.5 flex-row items-start gap-2">
            <Icon name="info" size={20} color={colors.error} />
            <Text variant="small" className="flex-1">
              Khách sạn đã từ chối yêu cầu trước{rejected.reason ? `: ${rejected.reason}` : '.'}
            </Text>
          </View>
        )}

        <Input label="Tên khách nhận phòng" icon="person" value={form.guestName} onChangeText={set('guestName')} editable={!pending} />
        <Input
          label="Số điện thoại liên hệ"
          icon="call"
          keyboardType="phone-pad"
          value={form.contactPhone}
          onChangeText={set('contactPhone')}
          editable={!pending}
        />
        <View className="gap-2">
          <Text variant="label" weight="semibold">
            Giờ đến dự kiến
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
            {arrival.map((w) => (
              <Chip
                key={w.value}
                label={w.label}
                tone={form.arrivalTime === w.value ? 'selected' : 'outline'}
                onPress={pending ? undefined : () => set('arrivalTime')(form.arrivalTime === w.value ? '' : w.value)}
              />
            ))}
          </ScrollView>
          <Text variant="caption" color={colors.onSurfaceVariant}>
            Chạm lại khung đang chọn để bỏ giờ đến.
          </Text>
        </View>
        <Input
          label="Yêu cầu đặc biệt"
          icon="edit_note"
          multiline
          maxLength={BOOKING_LIMITS.specialRequestsMax}
          value={form.specialRequests}
          onChangeText={set('specialRequests')}
          editable={!pending}
        />
        {!!error && (
          <Text variant="small" color={colors.error}>
            {error}
          </Text>
        )}
        {!pending && (
          <Button
            label={submitting ? 'Đang gửi...' : 'Gửi yêu cầu cho khách sạn'}
            leadingIcon="send"
            size="lg"
            disabled={submitting}
            onPress={() => void submit()}
          />
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
