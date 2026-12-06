import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { alert } from '@/lib/alert';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AxiosError } from 'axios';
import { BOOKING_LIMITS, cancelBookingSchema } from '@stayreco/shared';
import { ScreenHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { PriceLine } from '@/features/booking/PriceLine';
import { itemsLabel, formatDate, formatVnd } from '@/lib/stay';
import { cancelBooking, getBooking, getCancellationQuote } from '@/services/bookings.service';

type ApiError = AxiosError<{ code?: string; message?: string }>;

/** Cùng danh sách và cùng chữ gửi tới khách sạn với trang huỷ của web. */
const REASONS = [
  { value: 'schedule_change', label: 'Thay đổi lịch trình' },
  { value: 'found_other', label: 'Tìm được chỗ nghỉ khác phù hợp hơn' },
  { value: 'health', label: 'Vấn đề sức khoẻ' },
  { value: 'weather', label: 'Thời tiết không thuận lợi' },
  { value: 'other', label: 'Lý do khác' },
];
const FEEDBACK_MAX = 400;

export default function CancelBookingScreen() {
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const booking = useQuery({ queryKey: ['bookings', id], queryFn: () => getBooking(id), enabled: !!id });
  // Phí phụ thuộc thời điểm hủy nên không giữ cache cũ.
  const quote = useQuery({
    queryKey: ['bookings', id, 'cancellation-quote'],
    queryFn: () => getCancellationQuote(id),
    enabled: !!id,
    gcTime: 0,
  });
  const [reason, setReason] = useState('schedule_change');
  const [feedback, setFeedback] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    // Như web: "Lý do: góp ý", cắt ở giới hạn của backend.
    const text = `${REASONS.find((r) => r.value === reason)?.label ?? 'Huỷ đặt phòng'}${feedback.trim() ? `: ${feedback.trim()}` : ''}`.slice(0, BOOKING_LIMITS.cancelReasonMax);
    const input = cancelBookingSchema.safeParse({ reason: text });
    if (!input.success) {
      setError('Vui lòng chọn lý do hủy phòng.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const result = await cancelBooking(id, input.data);
      void queryClient.invalidateQueries({ queryKey: ['bookings'] });
      alert(
        result.status === 'CANCELLED' ? 'Đã hủy đặt phòng' : 'Đã gửi yêu cầu hoàn tiền',
        result.status === 'CANCELLED'
          ? `Đơn ${result.code} đã được hủy.`
          : `Khách sạn sẽ xem xét và hoàn ${formatVnd(result.refund?.amount ?? 0)} cho bạn. Đơn vẫn giữ phòng cho đến khi khách sạn quyết định.`,
        [{ text: 'Về chuyến đi của tôi', onPress: () => router.navigate('/trips') }],
      );
    } catch (err) {
      const body = (err as ApiError).response?.data;
      setError(
        body?.code === 'CANCELLATION_NOT_ALLOWED'
          ? 'Không thể hủy đơn sau khi đã nhận phòng.'
          : body?.code === 'BOOKING_STATUS_CONFLICT'
            ? 'Đơn này không còn hủy được hoặc đang chờ khách sạn duyệt hoàn tiền.'
            : body?.message || 'Không hủy được đơn. Vui lòng kiểm tra kết nối và thử lại.',
      );
      void queryClient.invalidateQueries({ queryKey: ['bookings', id] });
    } finally {
      setSubmitting(false);
    }
  };

  const b = booking.data;
  const q = quote.data;

  if (!b || !q) {
    const failed = booking.isError || quote.isError || !id;
    return (
      <View className="flex-1 bg-surface">
        <ScreenHeader title="Hủy Đặt Phòng" />
        <View className="flex-1 items-center justify-center gap-3 p-6">
          <Text variant="small" color={colors.onSurfaceVariant} center>
            {failed ? 'Đơn này hiện không thể hủy hoặc không tải được thông tin.' : 'Đang tải...'}
          </Text>
          {failed && (
            <Button label="Về chuyến đi của tôi" variant="secondary" onPress={() => router.navigate('/trips')} />
          )}
        </View>
      </View>
    );
  }

  const free = q.fee === 0;

  return (
    <KeyboardAvoidingView className="flex-1 bg-surface" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScreenHeader title="Hủy Đặt Phòng" />
      <ScrollView contentContainerClassName="gap-4 p-4 pb-8" showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View className="rounded-lg p-4 flex-row items-center gap-2" style={{ backgroundColor: free ? colors.tertiaryFixed : colors.surfaceContainerHigh }}>
          <Icon name={free ? 'check_circle' : 'info'} size={22} color={free ? colors.tertiaryContainer : colors.secondary} />
          <Text variant="small" className="flex-1">
            {free
              ? q.freeUntil
                ? `Bạn đang trong thời gian hủy miễn phí (đến ${new Date(q.freeUntil).toLocaleString('vi-VN')}).`
                : 'Hủy đơn này không mất phí.'
              : `Đã quá thời gian hủy miễn phí, phí hủy là ${q.feePercent}% tiền phòng; dịch vụ đặt kèm được hoàn đủ.`}
          </Text>
        </View>

        <View className="gap-2 rounded-lg bg-surface-container-lowest p-4 shadow-card">
          <Text variant="caption" weight="semibold" color={colors.onSurfaceVariant}>
            MÃ ĐƠN: {b.code}
          </Text>
          <Text variant="h3">{b.hotel.name}</Text>
          <Text variant="small" color={colors.onSurfaceVariant}>
            {itemsLabel(b.items)} • {b.guests} khách
          </Text>
          <Text variant="small" color={colors.onSurfaceVariant}>
            {formatDate(b.checkIn)} - {formatDate(b.checkOut)} ({b.nights} đêm)
          </Text>
        </View>

        <View className="gap-2 rounded-lg bg-surface-container-lowest p-4 shadow-card">
          <Text variant="h3">Chi tiết hoàn tiền</Text>
          <PriceLine label="Đã thanh toán" value={formatVnd(q.paid)} />
          <PriceLine label={`Phí hủy${free ? '' : ` (${q.feePercent}%)`}`} value={free ? 'Miễn phí' : `-${formatVnd(q.fee)}`} />
          <View className="h-px bg-surface-container-high" />
          <View className="flex-row items-center justify-between gap-2">
            <Text variant="label" weight="bold">
              Số tiền hoàn lại
            </Text>
            <Text variant="price" color={colors.primary}>
              {formatVnd(q.refund)}
            </Text>
          </View>
          {q.needsApproval && (
            <Text variant="caption" color={colors.onSurfaceVariant}>
              Khách sạn cần duyệt yêu cầu hoàn tiền; đơn vẫn giữ phòng cho đến khi khách sạn quyết định.
            </Text>
          )}
        </View>

        <View className="gap-2 rounded-lg bg-surface-container-lowest p-4 shadow-card">
          <Text variant="label" weight="bold">
            Lý do hủy phòng
          </Text>
          <View accessibilityRole="radiogroup" className="gap-2">
            {REASONS.map((r) => {
              const on = r.value === reason;
              return (
                <Pressable
                  key={r.value}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  onPress={() => setReason(r.value)}
                  className={`min-h-11 flex-row items-center gap-2.5 rounded-md border px-3 py-2.5 ${on ? 'border-primary bg-primary-fixed' : 'border-outline-variant'}`}
                >
                  <Icon name={on ? 'radio_button_checked' : 'radio_button_unchecked'} size={20} color={on ? colors.primary : colors.outline} />
                  <Text variant="small" weight={on ? 'semibold' : 'regular'} className="flex-1">
                    {r.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <TextInput
            multiline
            maxLength={FEEDBACK_MAX}
            accessibilityLabel="Góp ý thêm cho khách sạn"
            placeholder="Góp ý thêm (không bắt buộc)"
            placeholderTextColor={colors.outline}
            value={feedback}
            onChangeText={setFeedback}
            className="min-h-20 rounded-md bg-surface-container-low p-3 font-be-regular text-sm text-on-surface"
          />
          <Text variant="caption" color={colors.onSurfaceVariant}>
            Lý do sẽ được gửi tới khách sạn.
          </Text>
        </View>

        <View className="flex-row items-center gap-2" style={{ alignItems: 'flex-start' }}>
          <Checkbox checked={agreed} onChange={setAgreed} />
          <Text variant="caption" color={colors.onSurfaceVariant} className="flex-1">
            Tôi hiểu rằng thao tác hủy phòng không thể hoàn tác.
          </Text>
        </View>
        {!!error && (
          <Text variant="small" color={colors.error}>
            {error}
          </Text>
        )}
      </ScrollView>

      <View className="flex-row gap-3 bg-surface-container-lowest px-4 pt-3 shadow-card" style={{ paddingBottom: insets.bottom + 12 }}>
        <Button label="Giữ đơn" variant="secondary" size="sm" className="flex-1" onPress={() => router.back()} />
        <Button
          label={submitting ? 'Đang hủy...' : q.needsApproval ? 'Gửi yêu cầu hủy' : 'Xác nhận hủy'}
          leadingIcon="cancel"
          size="sm"
          className="flex-1"
          disabled={!agreed || submitting}
          onPress={() => void submit()}
        />
      </View>
    </KeyboardAvoidingView>
  );
}
