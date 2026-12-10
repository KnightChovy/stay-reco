import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { alert } from '@/lib/alert';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AxiosError } from 'axios';
import { ADD_ON_LIMITS, BOOKING_LIMITS, createBookingSchema, type ErrorDetail } from '@stayreco/shared';
import { ScreenHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Chip } from '@/components/ui/chip';
import { Icon, type IconName } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { BookingProgress } from '@/features/booking/BookingProgress';
import { PriceLine } from '@/features/booking/PriceLine';
import { images } from '@/lib/mock-data';
import { arrivalWindows, tooManyExpiredHoldsMessage, bookingItemsFromParams, bookingItemsParam, formatDate, formatVnd, nightsBetween, stayFromParams } from '@/lib/stay';
import { createBooking } from '@/services/bookings.service';
import { getDiscountQuote, getMyVouchers } from '@/services/rewards.service';
import { hotelListingQuery } from '@/services/stays.service';
import { useAuthStore } from '@/stores/auth.store';

function CardTitle({ icon, title }: { icon: IconName; title: string }) {
  return (
    <View className="flex-row items-center gap-2">
      <Icon name={icon} size={20} color={colors.primaryContainer} />
      <Text variant="label" weight="bold" style={{ fontSize: 15, flexShrink: 1 }}>
        {title}
      </Text>
    </View>
  );
}

function QtyButton({ icon, label, disabled, onPress }: { icon: IconName; label: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className={`h-10 w-10 items-center justify-center rounded-md border border-primary ${disabled ? 'opacity-40' : ''}`}
    >
      <Icon name={icon} size={18} color={colors.primary} />
    </Pressable>
  );
}

type ApiError = AxiosError<{ code?: string; message?: string; details?: ErrorDetail[] }>;

const codeErrors: Record<string, string> = {
  VOUCHER_NOT_FOUND: 'Mã giảm giá không tồn tại.',
  VOUCHER_ALREADY_USED: 'Mã này đã được dùng cho một đơn khác.',
  VOUCHER_EXPIRED: 'Mã này đã hết hạn.',
  // Mức tối thiểu của mã giờ so với tiền phòng sau khuyến mãi (PR #204).
  VOUCHER_NOT_APPLICABLE: 'Mã không dùng được cho đơn này: mã của khách sạn khác, hoặc tiền phòng sau khuyến mãi chưa đạt mức tối thiểu của mã.',
};

export default function BookingInfoScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ hotelId: string; roomTypeId?: string; items?: string }>();
  // Một hoặc nhiều hạng phòng của khách sạn, đặt và trả tiền chung một đơn (docs/design/booking-items.md).
  const items = bookingItemsFromParams(params);
  const itemsKey = bookingItemsParam(items);
  const totalRooms = items.reduce((n, i) => n + i.rooms, 0);
  const stay = { ...stayFromParams(params), rooms: totalRooms || 1 };
  const nights = nightsBetween(stay.checkIn, stay.checkOut);
  const account = useAuthStore((s) => s.account);
  const hydrating = useAuthStore((s) => s.hydrating);
  const queryClient = useQueryClient();
  const missing = !params.hotelId || items.length === 0;
  const { data, isError, refetch } = useQuery({ ...hotelListingQuery(params.hotelId, stay), enabled: !missing });
  // Mỗi hạng đã đặt kèm listing và giá; hạng không thuộc khách sạn này thì không tìm thấy.
  const lines = items.map((item) => {
    const listing = data?.roomTypes.find((r) => r.roomType.id === item.roomTypeId);
    return { ...item, roomType: listing?.roomType, offer: listing?.offer ?? null };
  });
  const allFound = items.length > 0 && lines.every((l) => l.roomType && l.offer);
  const offerTotal = lines.reduce((n, l) => n + (l.offer?.perRoomTotal ?? 0) * l.rooms, 0);
  // Điều kiện huỷ chặt nhất trong các hạng: một đơn bị huỷ cả đơn.
  const freeUntil = lines.some((l) => !l.offer?.freeCancellationUntil) ? null : (lines.map((l) => l.offer!.freeCancellationUntil!).sort()[0] ?? null);
  const feePercent = Math.max(0, ...lines.map((l) => l.offer?.cancellationFeePercent ?? 0));

  // Chưa sửa thì lấy theo tài khoản, kể cả khi khách đăng nhập sau khi đã mở màn này.
  const [nameInput, setName] = useState<string>();
  const [phoneInput, setPhone] = useState<string>();
  const name = nameInput ?? account?.fullName ?? '';
  const phone = phoneInput ?? account?.phone ?? '';
  const [requests, setRequests] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState('');
  // Mã các đơn đang chờ thanh toán, lấy từ `details` của 409 UNPAID_BOOKINGS_LIMIT.
  const [unpaidCodes, setUnpaidCodes] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [codeInput, setCodeInput] = useState('');
  const [arrivalTime, setArrivalTime] = useState('');
  const [pickedCode, setCode] = useState<string>();
  const [codeError, setCodeError] = useState('');
  const [applying, setApplying] = useState(false);
  const [usePoints, setUsePoints] = useState(false);
  // Dịch vụ đặt kèm (docs/api/add-ons.md): trả cùng tiền phòng, không giảm giá, hoàn đủ khi huỷ.
  const [addOnQty, setAddOnQty] = useState<Record<string, number>>({});
  const bookableAddOns = data?.hotel.addOns.filter((a) => a.prebookable) ?? [];
  const addOnLines = bookableAddOns.filter((a) => (addOnQty[a.id] ?? 0) > 0).map((a) => ({ addOnId: a.id, quantity: addOnQty[a.id] }));
  const addOns = addOnLines.length > 0 ? addOnLines : undefined;
  const setQty = (id: string, q: number) => setAddOnQty((prev) => ({ ...prev, [id]: Math.max(0, Math.min(ADD_ON_LIMITS.maxQuantity, q)) }));

  // Backend tính giảm giá và điểm (BR-06, BR-11); app chỉ hiển thị và gửi lại đúng expectedTotal.
  const quoteQuery = (pointsToUse: number, withCode: string | undefined = code) => ({
    queryKey: ['discount-quote', itemsKey, stay.checkIn, stay.checkOut, withCode ?? null, pointsToUse, addOns ?? null],
    queryFn: () =>
      getDiscountQuote({
        items,
        checkIn: stay.checkIn,
        checkOut: stay.checkOut,
        ...(withCode ? { code: withCode } : {}),
        ...(pointsToUse ? { pointsToUse } : {}),
        ...(addOns ? { addOns } : {}),
      }),
  });
  // shortcut: gợi ý 20 voucher còn dùng được đầu tiên, đủ cho màn đặt phòng; danh sách đầy đủ ở Điểm thưởng.
  const myVouchers = useQuery({
    queryKey: ['vouchers', 'active', 'suggest'],
    queryFn: () => getMyVouchers({ active: true, page: 1, pageSize: 20 }),
    enabled: !!account,
  });
  // Voucher của khách sạn khác sẽ bị từ chối (VOUCHER_NOT_APPLICABLE), nên chỉ gợi ý voucher dùng được ở đây.
  const suggestions = myVouchers.data?.vouchers.filter((v) => v.hotelId === null || v.hotelId === params.hotelId) ?? [];
  // Như VoucherPicker của web: báo giá từng mã (tối đa 10), chọn sẵn mã giảm nhiều nhất cho tới khi khách tự chọn.
  const voucherQuotes = useQueries({
    queries: suggestions.slice(0, 10).map((v) => ({ ...quoteQuery(0, v.code), enabled: !!account && allFound, retry: false, staleTime: 30_000 })),
  });
  const savingOf = (i: number) => {
    const q = voucherQuotes[i]?.data;
    return q?.voucher?.code?.toUpperCase() === suggestions[i].code.toUpperCase() ? q.voucher.amount : 0;
  };
  const bestIndex = suggestions.slice(0, 10).reduce((best, _, i) => (savingOf(i) > (best < 0 ? 0 : savingOf(best)) ? i : best), -1);
  const bestCode = bestIndex >= 0 ? suggestions[bestIndex].code : undefined;
  const [voucherTouched, setVoucherTouched] = useState(false);
  // Khách chưa tự chọn thì dùng mã tốt nhất; đã chọn (kể cả bỏ mã) thì giữ lựa chọn đó.
  const code: string | undefined = voucherTouched ? pickedCode : bestCode;
  const baseQuote = useQuery({ ...quoteQuery(0), enabled: !!account && allFound });
  const maxPoints = baseQuote.data?.points?.maxPointsUsable ?? 0;
  // Mặc định dùng tối đa; khách gõ số khác thì giữ số đó nhưng không vượt mức tối đa của báo giá hiện tại.
  const [chosenPoints, setChosenPoints] = useState<number>();
  const [pointsInput, setPointsInput] = useState<string>();
  const pointsToUse = usePoints ? Math.min(chosenPoints ?? maxPoints, maxPoints) : 0;
  const pointsQuote = useQuery({ ...quoteQuery(pointsToUse), enabled: !!account && pointsToUse > 0 });
  const quote = pointsToUse > 0 ? pointsQuote.data : baseQuote.data;
  const total = quote?.expectedTotal ?? offerTotal;
  const commitPoints = () => {
    if (pointsInput === undefined) return;
    const n = Number.parseInt(pointsInput.replace(/\D/g, ''), 10);
    setChosenPoints(Number.isNaN(n) ? undefined : Math.max(0, Math.min(n, maxPoints)));
    setPointsInput(undefined);
  };


  const applyCode = async (raw = codeInput) => {
    setVoucherTouched(true);
    const typed = raw.trim().toUpperCase();
    if (!typed) return;
    setCodeError('');
    setApplying(true);
    try {
      await queryClient.fetchQuery(quoteQuery(0, typed));
      setCode(typed);
    } catch (err) {
      const body = (err as ApiError).response?.data;
      setCodeError((body?.code && codeErrors[body.code]) || body?.message || 'Không kiểm tra được mã. Vui lòng thử lại.');
    } finally {
      setApplying(false);
    }
  };
  const removeCode = () => {
    setVoucherTouched(true);
    setCode(undefined);
    setCodeInput('');
    setCodeError('');
  };

  const submit = async (expectedTotal: number) => {
    const input = createBookingSchema.safeParse({
      items,
      checkIn: stay.checkIn,
      checkOut: stay.checkOut,
      guests: stay.guests,
      guestName: name,
      contactPhone: phone,
      ...(requests.trim() ? { specialRequests: requests } : {}),
      ...(arrivalTime ? { arrivalTime } : {}),
      ...(code ? { code } : {}),
      ...(usePoints && quote?.points?.pointsUsed ? { pointsToUse: quote.points.pointsUsed } : {}),
      ...(addOns ? { addOns } : {}),
      expectedTotal,
    });
    if (!input.success) {
      setError('Vui lòng nhập họ tên và số điện thoại hợp lệ.');
      return;
    }
    setError('');
    setUnpaidCodes([]);
    setSubmitting(true);
    try {
      const booking = await createBooking(input.data);
      void queryClient.invalidateQueries({ queryKey: ['bookings'] });
      router.replace({ pathname: '/booking/payment', params: { id: booking.id } });
    } catch (err) {
      const body = (err as ApiError).response?.data;
      if (body?.code === 'BOOKING_PRICE_CHANGED') {
        // MSG13: backend trả tổng mới trong details; khách đồng ý thì gửi lại với tổng đó.
        const newTotal = Number(body.details?.find((d) => d.field === 'expectedTotal')?.message);
        // Tải lại giá để chi tiết giá và tổng tiền trên màn hiện theo giá mới.
        void queryClient.invalidateQueries({ queryKey: ['stays', 'hotel', params.hotelId] });
        void queryClient.invalidateQueries({ queryKey: ['discount-quote'] });
        alert('Giá phòng đã thay đổi', `Tổng tiền mới là ${formatVnd(newTotal)}. Bạn có muốn tiếp tục đặt phòng?`, [
          { text: 'Hủy', style: 'cancel' },
          { text: 'Đặt với giá mới', onPress: () => void submit(newTotal) },
        ]);
      } else if (body?.code && codeErrors[body.code]) {
        // Mã vừa hết lượt / hết hạn giữa lúc báo giá và lúc đặt.
        removeCode();
        setCodeError(codeErrors[body.code]);
      } else if (body?.code === 'LOYALTY_POINTS_INSUFFICIENT') {
        setUsePoints(false);
        void queryClient.invalidateQueries({ queryKey: ['discount-quote'] });
        setError('Số điểm StayMiles không còn đủ. Vui lòng kiểm tra lại tổng tiền.');
      } else if (body?.code === 'TOO_MANY_EXPIRED_HOLDS') {
        // Bị chặn một lúc vì để quá nhiều đơn giữ phòng hết hạn; chưa giữ phòng nào.
        setError(tooManyExpiredHoldsMessage(body.details?.find((d) => d.field === 'retryAt')?.message));
      } else if (body?.code === 'UNPAID_BOOKINGS_LIMIT') {
        // Chưa giữ phòng nào: khách thanh toán hoặc hủy một đơn rồi đặt lại.
        setUnpaidCodes(body.details?.map((d) => d.message) ?? []);
        setError(`Bạn đang có ${BOOKING_LIMITS.maxUnpaid} đơn chưa thanh toán. Vui lòng thanh toán hoặc hủy một đơn trước khi đặt thêm.`);
      } else if (body?.code === 'ROOM_SOLD_OUT') {
        // Backend chỉ ra hạng nào hết (`items.1.rooms`); chưa giữ phòng nào.
        const index = body.details?.map((d) => /^items\.(\d+)/.exec(d.field ?? '')?.[1]).find((v) => v !== undefined);
        const soldName = index !== undefined ? lines[Number(index)]?.roomType?.name : undefined;
        setError(`Rất tiếc, ${soldName ?? 'hạng phòng này'} vừa hết phòng cho ngày bạn chọn. Vui lòng bớt phòng hoặc chọn hạng khác.`);
        void queryClient.invalidateQueries({ queryKey: ['stays', 'hotel', params.hotelId] });
      } else {
        setError(body?.message || 'Không đặt được phòng. Vui lòng kiểm tra kết nối và thử lại.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (!account) {
    return (
      <View className="flex-1 bg-surface">
        <ScreenHeader title="Thông Tin Đặt Phòng" />
        <View className="flex-1 items-center justify-center gap-3 p-6">
          <Text variant="small" color={colors.onSurfaceVariant} center>
            {hydrating ? 'Đang tải...' : 'Vui lòng đăng nhập để đặt phòng.'}
          </Text>
          {!hydrating && <Button label="Đăng nhập" leadingIcon="login" onPress={() => router.push({ pathname: '/login', params: { back: '1' } })} />}
        </View>
      </View>
    );
  }

  if (!data || !allFound) {
    return (
      <View className="flex-1 bg-surface">
        <ScreenHeader title="Thông Tin Đặt Phòng" />
        <View className="flex-1 items-center justify-center gap-3 p-6">
          <Text variant="small" color={colors.onSurfaceVariant} center>
            {missing
              ? 'Thiếu thông tin phòng cần đặt, bạn hãy chọn phòng từ trang khách sạn.'
              : data
                ? 'Hạng phòng này không còn mở bán cho ngày bạn chọn.'
                : isError
                  ? 'Không tải được giá phòng. Vui lòng kiểm tra kết nối.'
                  : 'Đang tải...'}
          </Text>
          {!data && isError && (
            <Button label="Thử lại" leadingIcon="refresh" variant="secondary" size="sm" onPress={() => refetch()} />
          )}
        </View>
      </View>
    );
  }

  const { hotel } = data;

  return (
    // Ô mã giảm giá và số điểm nằm cuối màn: không đẩy lên thì bàn phím iOS che mất.
    <KeyboardAvoidingView className="flex-1 bg-surface" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScreenHeader title="Thông Tin Đặt Phòng" />
      <BookingProgress current={1} />

      <ScrollView contentContainerClassName="gap-4 p-4 pb-8" showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View className="gap-3 rounded-lg bg-surface-container-lowest p-4 shadow-card">
          <View className="flex-row items-center gap-2">
            <View>
              <Image
                source={lines[0].roomType!.images[0]?.url ?? hotel.images[0]?.url ?? images.bookingThumb}
                className="h-[84px] w-[84px] rounded-md"
                contentFit="cover"
              />
              {hotel.starRating != null && (
                <View className="absolute left-1.5 top-1.5 rounded-sm bg-primary-container px-1.5 py-0.5">
                  <Text variant="caption" weight="bold" color={colors.white}>
                    {hotel.starRating} Sao
                  </Text>
                </View>
              )}
            </View>
            <View className="flex-1 gap-1">
              <View className="flex-row items-center gap-2">
                <Icon name="location_on" size={14} color={colors.secondary} />
                <Text variant="caption" color={colors.secondary} className="flex-1">
                  {hotel.city}
                </Text>
              </View>
              <Text variant="h3">{hotel.name}</Text>
              <View className="flex-row items-center gap-2">
                <Icon name="bed" size={14} color={colors.onSurfaceVariant} />
                <Text variant="caption" color={colors.onSurfaceVariant} className="flex-1">
                  {lines.map((l) => `${l.rooms} × ${l.roomType!.name}`).join(', ')}
                </Text>
              </View>
            </View>
          </View>
          <View className="flex-row gap-3 rounded-md bg-surface-container-low p-3">
            <View className="flex-1">
              <Text variant="caption" color={colors.onSurfaceVariant}>
                Nhận phòng
              </Text>
              <Text variant="label" weight="bold">
                {hotel.checkInTime ? `${hotel.checkInTime} • ` : ''}
                {formatDate(stay.checkIn)}
              </Text>
            </View>
            <View className="flex-1">
              <Text variant="caption" color={colors.onSurfaceVariant}>
                Trả phòng
              </Text>
              <Text variant="label" weight="bold">
                {hotel.checkOutTime ? `${hotel.checkOutTime} • ` : ''}
                {formatDate(stay.checkOut)}
              </Text>
              <Text variant="caption" color={colors.onSurfaceVariant}>
                {nights} đêm
              </Text>
            </View>
          </View>
          <View className="flex-row items-center justify-between gap-2">
            <View className="flex-row items-center gap-2">
              <Icon name="group" size={18} color={colors.onSurfaceVariant} />
              <Text variant="small" color={colors.onSurfaceVariant}>
                Số lượng khách:
              </Text>
            </View>
            <Text variant="small" weight="bold">
              {stay.guests} khách ({stay.rooms} phòng)
            </Text>
          </View>
        </View>

        <View className="gap-3 rounded-lg bg-surface-container-lowest p-4 shadow-card">
          <CardTitle icon="person_pin" title="Thông tin người liên hệ" />
          <Input label="Họ và tên khách" placeholder="Nhập họ và tên có dấu" value={name} onChangeText={setName} />
          <Input
            label="Số điện thoại di động"
            placeholder="0912 xxx xxx"
            keyboardType="phone-pad"
            value={phone}
            onChangeText={setPhone}
          />
          <Text variant="caption" color={colors.onSurfaceVariant}>
            Xác nhận đặt phòng sẽ gửi tới {account.email}
          </Text>
        </View>

        <View className="gap-3 rounded-lg bg-surface-container-lowest p-4 shadow-card">
          <CardTitle icon="schedule" title="Giờ đến dự kiến" />
          <Text variant="caption" color={colors.onSurfaceVariant}>
            Không bắt buộc. Giúp khách sạn chuẩn bị phòng đúng lúc bạn tới.
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
            {arrivalWindows(hotel.checkInTime).map((w) => (
              <Chip
                key={w.value}
                label={w.label}
                tone={arrivalTime === w.value ? 'selected' : 'outline'}
                onPress={() => setArrivalTime(arrivalTime === w.value ? '' : w.value)}
              />
            ))}
          </ScrollView>
        </View>

        <View className="gap-3 rounded-lg bg-surface-container-lowest p-4 shadow-card">
          <CardTitle icon="hotel_class" title="Yêu cầu đặc biệt" />
          <TextInput
            multiline
            maxLength={500}
            accessibilityLabel="Ghi chú thêm cho lễ tân"
            placeholder="Ví dụ: Giờ bay dự kiến, phòng tầng cao, dịp kỷ niệm..."
            placeholderTextColor={colors.outline}
            value={requests}
            onChangeText={setRequests}
            className="min-h-20 rounded-md bg-surface-container-low p-3 font-be-regular text-sm text-on-surface"
          />
        </View>

        {bookableAddOns.length > 0 && (
          <View className="gap-3 rounded-lg bg-surface-container-lowest p-4 shadow-card">
            <CardTitle icon="add" title="Dịch vụ đặt kèm" />
            {bookableAddOns.map((a) => {
              const q = addOnQty[a.id] ?? 0;
              const atLineLimit = addOnLines.length >= ADD_ON_LIMITS.maxLines;
              return (
                <View key={a.id} className={`flex-row items-center gap-3 rounded-md border p-3 ${q > 0 ? 'border-primary' : 'border-surface-container-high'}`}>
                  <View className="flex-1">
                    <Text variant="small" weight="bold">
                      {a.name}
                    </Text>
                    {!!a.description && (
                      <Text variant="caption" color={colors.onSurfaceVariant}>
                        {a.description}
                      </Text>
                    )}
                    <Text variant="caption" color={colors.primary} weight="semibold">
                      {formatVnd(a.price)} / lần
                    </Text>
                  </View>
                  <QtyButton icon="remove" label={`Bớt ${a.name}`} disabled={q === 0} onPress={() => setQty(a.id, q - 1)} />
                  <Text variant="label" weight="bold" style={{ minWidth: 20, textAlign: 'center' }}>
                    {q}
                  </Text>
                  <QtyButton
                    icon="add"
                    label={`Thêm ${a.name}`}
                    disabled={q >= ADD_ON_LIMITS.maxQuantity || (q === 0 && atLineLimit)}
                    onPress={() => setQty(a.id, q + 1)}
                  />
                </View>
              );
            })}
            <Text variant="caption" color={colors.onSurfaceVariant}>
              Dịch vụ được trả cùng tiền phòng, không áp dụng voucher hay điểm, và được hoàn đủ nếu bạn huỷ đơn. Dịch vụ khác có thể gọi tại khách sạn và trả khi trả phòng.
            </Text>
          </View>
        )}

        <View className="gap-3 rounded-lg bg-surface-container-lowest p-4 shadow-card">
          <Text variant="h3">Chi tiết giá</Text>
          {lines.map((l) => (
            <View key={l.roomTypeId} className="gap-1.5">
              {lines.length > 1 && (
                <Text variant="small" weight="semibold">
                  {l.rooms} × {l.roomType!.name}
                </Text>
              )}
              {l.offer!.nightlyPrices.map((n) => (
                <PriceLine
                  key={n.date}
                  label={`Đêm ${formatDate(n.date)}${l.rooms > 1 ? ` × ${l.rooms} phòng` : ''}`}
                  value={formatVnd(n.price * l.rooms)}
                />
              ))}
            </View>
          ))}
          <PriceLine label="Thuế VAT & Phí phục vụ" value="Đã bao gồm" />
          {addOns && <PriceLine label="Dịch vụ thêm" value={quote ? `+${formatVnd(quote.addOnsTotal)}` : '—'} />}
          {/* Cộng dồn (PR #204): khuyến mãi trừ trên tiền phòng, rồi mã trừ trên phần còn lại; mỗi phần một dòng. */}
          {quote?.promotion && (
            <PriceLine icon="sell" tone={colors.tertiary} label={quote.promotion.name} value={`-${formatVnd(quote.promotion.amount)}`} />
          )}
          {quote?.voucher && (
            <PriceLine
              icon="confirmation_number"
              tone={colors.tertiary}
              label={`Mã ${quote.voucher.code ?? quote.voucher.name}`}
              value={`-${formatVnd(quote.voucher.amount)}`}
            />
          )}
          {usePoints && !!quote?.points?.amount && (
            <PriceLine
              icon="stars"
              tone={colors.tertiary}
              label={`${quote.points.pointsUsed.toLocaleString('vi-VN')} điểm StayMiles`}
              value={`-${formatVnd(quote.points.amount)}`}
            />
          )}
          <View className="h-px bg-surface-container-high" />
          <View className="flex-row items-center justify-between gap-2">
            <Text variant="label" weight="bold">
              Tổng tiền thanh toán
            </Text>
            <Text variant="price" color={colors.primary}>
              {formatVnd(total)}
            </Text>
          </View>
        </View>

        <View className="gap-3 rounded-lg bg-surface-container-lowest p-4 shadow-card">
          <CardTitle icon="sell" title="Ưu đãi" />
          {code ? (
            <View className="flex-row items-center justify-between gap-2 rounded-md bg-surface-container-low p-3">
              <Text variant="small" weight="bold" className="flex-1">
                Đã áp dụng mã {code}
              </Text>
              <Button label="Bỏ mã" variant="ghost" size="sm" onPress={removeCode} />
            </View>
          ) : (
            <View className="flex-row items-end gap-2">
              <View className="flex-1">
                <Input
                  placeholder="Nhập mã giảm giá"
                  autoCapitalize="characters"
                  autoCorrect={false}
                  value={codeInput}
                  onChangeText={setCodeInput}
                />
              </View>
              <Button
                label={applying ? 'Đang kiểm tra...' : 'Áp dụng'}
                variant="secondary"
                style={{ minHeight: 52 }}
                disabled={applying || !codeInput.trim()}
                onPress={() => void applyCode()}
              />
            </View>
          )}
          {!code && suggestions.length > 0 && (
            <View className="gap-2">
              <Text variant="caption" color={colors.onSurfaceVariant}>
                Voucher của bạn dùng được ở đây:
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {suggestions.map((v) => (
                  <Chip
                    key={v.id}
                    icon="confirmation_number"
                    label={`${v.code} • ${v.discountType === 'PERCENTAGE' ? `${v.discountValue}%` : formatVnd(v.discountValue)}${v.code === bestCode ? ' • Tốt nhất' : ''}`}
                    tone="outline"
                    onPress={
                      applying
                        ? undefined
                        : () => {
                            setCodeInput(v.code);
                            void applyCode(v.code);
                          }
                    }
                  />
                ))}
              </View>
            </View>
          )}
          {!!codeError && (
            <Text variant="caption" color={colors.error}>
              {codeError}
            </Text>
          )}
          {!code && quote?.promotion && (
            <Text variant="caption" color={colors.onSurfaceVariant}>
              Đang tự áp dụng khuyến mãi {quote.promotion.name}. Mã giảm giá (nếu có) được trừ tiếp trên phần còn lại.
            </Text>
          )}
          {maxPoints > 0 && (
            <View className="flex-row items-center gap-2">
              <Checkbox checked={usePoints} onChange={setUsePoints} />
              <Text variant="small" className="flex-1">
                Dùng điểm StayMiles (đang có {baseQuote.data!.points!.pointsBalance.toLocaleString('vi-VN')} điểm, dùng tối đa{' '}
                {maxPoints.toLocaleString('vi-VN')})
              </Text>
            </View>
          )}
          {usePoints && maxPoints > 0 && (
            <Input
              label="Số điểm muốn dùng"
              keyboardType="number-pad"
              returnKeyType="done"
              value={pointsInput ?? String(pointsToUse)}
              onChangeText={setPointsInput}
              onEndEditing={commitPoints}
              onSubmitEditing={commitPoints}
            />
          )}
        </View>

        <View className="flex-row items-center gap-2 rounded-lg bg-tertiary-fixed p-4">
          <Icon name="event_available" size={22} color={colors.tertiaryContainer} />
          <View className="flex-1">
            <Text variant="small" weight="bold" color={colors.tertiary}>
              Chính sách hủy
            </Text>
            <Text variant="caption" color={colors.tertiary}>
              {freeUntil
                ? `Miễn phí hủy phòng trước ${new Date(freeUntil).toLocaleString('vi-VN')}. Sau đó phí hủy ${feePercent}%.`
                : `Phí hủy ${feePercent}% tổng tiền.`}
            </Text>
          </View>
        </View>

        <View className="flex-row items-center gap-2" style={{ alignItems: 'flex-start' }}>
          <Checkbox checked={agreed} onChange={setAgreed} />
          <Text variant="caption" color={colors.onSurfaceVariant} className="flex-1">
            Tôi đã đọc và đồng ý với Điều khoản dịch vụ, chính sách lưu trú của {hotel.name} và quy chuẩn bảo mật StayReco.
          </Text>
        </View>
        {!!error && (
          <Text variant="small" color={colors.error}>
            {error}
          </Text>
        )}
        {unpaidCodes.length > 0 && (
          <View className="gap-2">
            <Text variant="caption" weight="semibold">
              {unpaidCodes.join(' · ')}
            </Text>
            <Button label="Xem đơn chưa thanh toán trong “Sắp tới”" variant="secondary" size="sm" onPress={() => router.push('/(tabs)/trips')} />
          </View>
        )}
      </ScrollView>

      <View className="flex-row items-center gap-3 border-t border-surface-container-high bg-surface-container-lowest px-4 pt-3" style={{ paddingBottom: insets.bottom + 12 }}>
        <View>
          <Text variant="caption" color={colors.onSurfaceVariant}>
            Tổng tiền ({nights} đêm)
          </Text>
          <Text variant="h3" weight="bold" color={colors.primary}>
            {formatVnd(total)}
          </Text>
        </View>
        <Button
          label={submitting ? 'Đang giữ phòng...' : 'Giữ phòng & thanh toán'}
          leadingIcon="lock"
          size="sm"
          className="flex-1" style={{ minHeight: 52 }}
          // Chờ báo giá để không gửi tổng chưa trừ khuyến mãi tự áp dụng.
          disabled={!agreed || submitting || baseQuote.isPending || (!!addOns && !quote) || (pointsToUse > 0 && pointsQuote.isPending) || pointsInput !== undefined}
          onPress={() => void submit(total)}
        />
      </View>
    </KeyboardAvoidingView>
  );
}
