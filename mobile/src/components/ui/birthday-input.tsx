import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { colors } from '@/constants/theme';
import { formatDate, parseDate, toDate } from '@/lib/stay';
import { Icon } from './icon';
import { Input } from './input';
import { Text } from './text';

/** Ô chọn ngày sinh; `value`/`onChange` là "YYYY-MM-DD" (dạng backend nhận), '' là chưa chọn. */
export function BirthdayInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const [picking, setPicking] = useState(false);

  if (Platform.OS === 'web') {
    // shortcut: DateTimePicker của @expo/ui không có bản web nên web vẫn gõ DD/MM/YYYY; sai dạng thì trả nguyên chuỗi để màn gọi báo lỗi.
    return (
      <Input
        label={label}
        icon="cake"
        placeholder="DD/MM/YYYY"
        defaultValue={value && formatDate(value)}
        onChangeText={(text) => onChange(parseDate(text) ?? text)}
      />
    );
  }

  return (
    <View className="gap-2">
      <Text variant="label" weight="semibold">
        {label}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value ? formatDate(value) : 'chưa chọn'}`}
        onPress={() => setPicking((open) => !open)}
        className="min-h-[44px] flex-row items-center gap-2.5 rounded-md border border-surface-container-high bg-surface-container-lowest px-3.5 shadow-card"
      >
        <Icon name="cake" size={20} color={colors.outline} />
        <Text variant="small" color={value ? colors.onSurface : colors.outline} className="flex-1 py-3">
          {value ? formatDate(value) : 'Chọn ngày sinh'}
        </Text>
        <Icon name="calendar_month" size={20} color={colors.outline} />
      </Pressable>
      {picking && (
        <DateTimePicker
          value={value ? new Date(`${value}T00:00:00`) : new Date(2000, 0, 1)}
          maximumDate={new Date()}
          minimumDate={new Date(1900, 0, 1)}
          // iOS: vòng quay (lướt năm nhanh hơn lịch). Android "spinner" lại là ô gõ tay, nên để lịch mặc định.
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          locale="vi_VN"
          // App chỉ có giao diện sáng; máy để Dark Mode thì chữ vòng quay thành trắng trên nền sáng.
          themeVariant="light"
          accentColor={colors.primary}
          positiveButton={{ label: 'Chọn' }}
          negativeButton={{ label: 'Huỷ' }}
          onValueChange={(_, date) => {
            onChange(toDate(date));
            // Android là hộp thoại: chọn xong thì đóng. iOS là vòng quay ngay dưới ô, bấm lại ô để đóng.
            if (Platform.OS === 'android') setPicking(false);
          }}
          onDismiss={() => setPicking(false)}
        />
      )}
    </View>
  );
}
