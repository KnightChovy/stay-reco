import { useState, type ReactNode } from 'react';
import { Keyboard, Modal, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { BOOKING_LIMITS } from '@stayreco/shared';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { addDays, dateInput, formatDate, nightsBetween, toDate, type Stay } from '@/lib/stay';
import { getBookingLimits, getDestinations } from '@/services/stays.service';

/** Bỏ dấu và chữ hoa để "da nang" vẫn tìm ra "Đà Nẵng". */
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().trim();

/** Thành phố có khách sạn đang mở bán (`GET /destinations`), dùng chung cho mọi ô chọn điểm đến. */
export const destinationsQuery = { queryKey: ['stays', 'destinations'], queryFn: () => getDestinations(20), staleTime: 60 * 60_000 };

/** Điểm đến gõ vào khớp (bỏ dấu, không phân biệt hoa thường) một thành phố có khách sạn; chưa tải được danh sách thì không chặn. */
/**
 * Giới hạn đặt phòng đang áp dụng (`GET /booking-limits`) đè lên `BOOKING_LIMITS`: giá trị mặc định khi đang tải hoặc
 * lỗi, và các giới hạn endpoint không trả (`maxUnpaid`, `maxDaysAhead`…). Backend vẫn tự kiểm tra.
 */
export function useBookingLimits() {
  const { data } = useQuery({ queryKey: ['stays', 'booking-limits'], queryFn: getBookingLimits, staleTime: 5 * 60_000 });
  return { ...BOOKING_LIMITS, ...data };
}

export function useKnownDestination(value: string) {
  const { data = [] } = useQuery(destinationsQuery);
  return !data.length || data.some((d) => fold(d.city) === fold(value));
}

const asDate = (d: string) => new Date(`${d}T00:00:00`);

/** Khung tìm chỗ nghỉ ở trang chủ: điểm đến có trên hệ thống, lịch nhận/trả phòng, người lớn/trẻ em/phòng (như web). */
export function HomeSearch({
  stay,
  onChange,
  onSearch,
  submitLabel = 'Tìm kiếm chỗ nghỉ',
}: {
  stay: Stay;
  onChange: (stay: Stay) => void;
  onSearch: () => void;
  submitLabel?: string;
}) {
  const known = useKnownDestination(stay.destination);
  return (
    <View className="gap-2">
      <DestinationField value={stay.destination} onChange={(destination) => onChange({ ...stay, destination })} onSubmit={onSearch} />
      <StayFields stay={stay} onChange={onChange} />
      <Button label={submitLabel} leadingIcon="search" disabled={!stay.destination.trim() || !known} onPress={onSearch} />
    </View>
  );
}

/** Hai ô ngày và khách & phòng, mỗi ô mở một bảng chọn; dùng ở trang chủ và trang khách sạn. */
/** `withRooms={false}`: trang khách sạn, nơi số phòng chọn theo từng hạng phòng nên chỉ hỏi số khách. */
export function StayFields({ stay, onChange, withRooms = true }: { stay: Stay; onChange: (stay: Stay) => void; withRooms?: boolean }) {
  const [sheet, setSheet] = useState<'dates' | 'guests' | null>(null);
  // Backend chỉ nhận tổng `guests`; tách người lớn/trẻ em để khách khai rõ, gửi đi là tổng.
  const [children, setChildren] = useState(0);
  const adults = stay.guests - children;
  const nights = nightsBetween(stay.checkIn, stay.checkOut);
  const limits = useBookingLimits();

  return (
    <>
      <Field
        icon="calendar_month"
        label="Nhận phòng – Trả phòng"
        value={`${formatDate(stay.checkIn).slice(0, 5)} – ${formatDate(stay.checkOut).slice(0, 5)} · ${nights} đêm`}
        onPress={() => setSheet('dates')}
      />
      <Field
        icon="group"
        label={withRooms ? 'Khách & phòng' : 'Số khách'}
        value={`${adults} người lớn${children ? `, ${children} trẻ em` : ''}${withRooms ? ` · ${stay.rooms} phòng` : ''}`}
        onPress={() => setSheet('guests')}
      />
      <Sheet title="Chọn ngày" open={sheet === 'dates'} onClose={() => setSheet(null)}>
        <DatesPicker stay={stay} onChange={onChange} />
      </Sheet>
      <Sheet title={withRooms ? 'Khách & phòng' : 'Số khách'} open={sheet === 'guests'} onClose={() => setSheet(null)}>
        <Counter
          label="Người lớn"
          hint="Từ 13 tuổi"
          value={adults}
          min={withRooms ? Math.max(1, stay.rooms - children) : 1}
          max={limits.maxGuests - children}
          onChange={(n) => onChange({ ...stay, guests: n + children })}
        />
        <Counter
          label="Trẻ em"
          hint="Dưới 13 tuổi"
          value={children}
          min={0}
          max={limits.maxGuests - adults}
          onChange={(n) => {
            setChildren(n);
            onChange({ ...stay, guests: adults + n });
          }}
        />
        {withRooms && (
        <Counter
          label="Số phòng"
          hint="Mỗi phòng ít nhất 1 khách"
          value={stay.rooms}
          min={1}
          max={Math.min(limits.maxRooms, stay.guests)}
          onChange={(rooms) => onChange({ ...stay, rooms })}
        />
        )}
      </Sheet>
    </>
  );
}

function DestinationField({ value, onChange, onSubmit }: { value: string; onChange: (v: string) => void; onSubmit: () => void }) {
  const [focused, setFocused] = useState(false);
  // Danh sách thành phố ít đổi, giữ 1 giờ; tải sẵn để biết ngay điểm đến gõ vào có khách sạn hay không.
  const { data = [] } = useQuery(destinationsQuery);
  const typed = fold(value);
  const matches = data.filter((d) => fold(d.city).includes(typed) && fold(d.city) !== typed);
  const unknown = !!typed && data.length > 0 && !data.some((d) => fold(d.city) === typed);

  return (
    <View>
      <View className="flex-row items-center gap-2 rounded-md bg-surface-container-low px-3 py-2.5">
        <Icon name="near_me" size={18} color={colors.primaryContainer} />
        <TextInput
          accessibilityLabel="Điểm đến"
          placeholder="Bạn muốn đi đâu?"
          placeholderTextColor={colors.outline}
          value={value}
          onChangeText={onChange}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          returnKeyType="search"
          onSubmitEditing={() => !unknown && onSubmit()}
          className="flex-1 p-0 font-be-medium text-sm text-on-surface"
        />
        {!!value && (
          <Pressable accessibilityLabel="Xoá điểm đến" hitSlop={10} onPress={() => onChange('')}>
            <Icon name="close" size={18} color={colors.outline} />
          </Pressable>
        )}
      </View>
      {focused && matches.length > 0 && (
        <View className="mt-1 overflow-hidden rounded-md border border-surface-container-high bg-surface-container-lowest">
          {matches.slice(0, 6).map((d) => (
            <Pressable
              key={d.city}
              accessibilityRole="button"
              onPress={() => {
                onChange(d.city);
                Keyboard.dismiss();
              }}
              className="flex-row items-center gap-2.5 border-b border-surface-container px-3 py-3 active:bg-surface-container-low"
            >
              <Icon name="location_on" size={18} color={colors.outline} />
              <Text variant="small" weight="semibold" className="flex-1">
                {d.city}
              </Text>
              <Text variant="caption" color={colors.outline}>
                {d.hotelCount} chỗ nghỉ
              </Text>
            </Pressable>
          ))}
        </View>
      )}
      {unknown && (!focused || !matches.length) && (
        <Text variant="caption" color={colors.error} className="mt-1">
          Chưa có chỗ nghỉ ở “{value.trim()}”. Chọn một điểm đến trong danh sách gợi ý.
        </Text>
      )}
    </View>
  );
}

function DatesPicker({ stay, onChange }: { stay: Stay; onChange: (stay: Stay) => void }) {
  const [editing, setEditing] = useState<'checkIn' | 'checkOut'>('checkIn');
  const limits = useBookingLimits();
  const nights = nightsBetween(stay.checkIn, stay.checkOut);
  const pick = (date: string) => {
    if (editing === 'checkIn') {
      // Đổi ngày nhận giữ nguyên số đêm, rồi chuyển sang chọn ngày trả.
      onChange({ ...stay, checkIn: date, checkOut: addDays(date, nights) });
      setEditing('checkOut');
    } else onChange({ ...stay, checkOut: date });
  };

  return (
    <View className="gap-3">
      <View className="flex-row gap-2">
        {(['checkIn', 'checkOut'] as const).map((key) => (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityState={{ selected: editing === key }}
            onPress={() => setEditing(key)}
            className={`flex-1 rounded-md border px-3 py-2 ${editing === key ? 'border-primary bg-primary-fixed' : 'border-surface-container-high'}`}
          >
            <Text variant="caption" color={colors.outline}>
              {key === 'checkIn' ? 'Nhận phòng' : 'Trả phòng'}
            </Text>
            <Text variant="small" weight="semibold">
              {formatDate(stay[key])}
            </Text>
          </Pressable>
        ))}
      </View>
      <DateTimePicker
        key={editing}
        value={asDate(stay[editing])}
        minimumDate={asDate(editing === 'checkIn' ? dateInput(0) : addDays(stay.checkIn, 1))}
        maximumDate={asDate(
          editing === 'checkIn' ? dateInput(limits.maxDaysAhead) : addDays(stay.checkIn, limits.maxNights),
        )}
        display={Platform.OS === 'ios' ? 'inline' : 'default'}
        presentation="inline"
        locale="vi_VN"
        themeVariant="light"
        accentColor={colors.primary}
        onValueChange={(_, date) => pick(toDate(date))}
      />
      <Text variant="small" color={colors.onSurfaceVariant} className="text-center">
        {nights} đêm · tối đa {limits.maxNights} đêm
      </Text>
    </View>
  );
}

function Field({ icon, label, value, onPress }: { icon: IconName; label: string; value: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      onPress={onPress}
      className="flex-row items-center gap-2 rounded-md bg-surface-container-low px-3 py-2"
    >
      <Icon name={icon} size={18} color={colors.primaryContainer} />
      <View className="flex-1">
        <Text variant="caption" weight="semibold" color={colors.outline} style={{ fontSize: 11 }}>
          {label.toUpperCase()}
        </Text>
        <Text variant="small" weight="semibold" numberOfLines={1}>
          {value}
        </Text>
      </View>
      <Icon name="expand_more" size={20} color={colors.outline} />
    </Pressable>
  );
}

function Counter({ label, hint, value, min, max, onChange }: { label: string; hint: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  const step = (n: number) => n >= min && n <= max && onChange(n);
  return (
    <View className="flex-row items-center gap-3 border-b border-surface-container py-3">
      <View className="flex-1">
        <Text variant="body" weight="semibold">
          {label}
        </Text>
        <Text variant="caption" color={colors.outline}>
          {hint}
        </Text>
      </View>
      {([
        ['remove', `Giảm ${label}`, value - 1, value <= min],
        ['add', `Tăng ${label}`, value + 1, value >= max],
      ] as const).map(([icon, a11y, next, disabled], i) => (
        <View key={icon} className="flex-row items-center gap-3">
          {i === 1 && (
            <Text variant="body" weight="bold" className="min-w-6 text-center">
              {value}
            </Text>
          )}
          <Pressable
            accessibilityLabel={a11y}
            accessibilityState={{ disabled }}
            disabled={disabled}
            onPress={() => step(next)}
            className={`h-9 w-9 items-center justify-center rounded-full border ${disabled ? 'border-surface-container-high' : 'border-primary'}`}
          >
            <Icon name={icon} size={18} color={disabled ? colors.outlineVariant : colors.primary} />
          </Pressable>
        </View>
      ))}
    </View>
  );
}

function Sheet({ title, open, onClose, children }: { title: string; open: boolean; onClose: () => void; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable className="flex-1 bg-scrim" accessibilityLabel="Đóng" onPress={onClose} />
      <View className="max-h-[90%] rounded-t-xl bg-surface" style={{ paddingBottom: insets.bottom + 16 }}>
        <View className="flex-row items-center px-5 pb-1 pt-4">
          <Text variant="h2" className="flex-1">
            {title}
          </Text>
          <Pressable accessibilityLabel="Đóng" onPress={onClose} className="h-10 w-10 items-center justify-center">
            <Icon name="close" color={colors.onSurface} />
          </Pressable>
        </View>
        <ScrollView contentContainerClassName="px-5 pb-2">{children}</ScrollView>
        <View className="px-5 pt-2">
          <Button label="Xong" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}
