import { useState } from 'react';
import { Pressable, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';

/** Một dòng thông tin chuyển khoản có nút sao chép (số tài khoản, nội dung, số tiền), như web. */
export function CopyLine({ label, value, copyValue = value, strong }: { label: string; value: string; copyValue?: string; strong?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await Clipboard.setStringAsync(copyValue);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <View className="flex-row items-center justify-between gap-2">
      <Text variant="small" color={colors.onSurfaceVariant}>
        {label}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`Sao chép ${label}`} onPress={() => void copy()} className="flex-shrink flex-row items-center gap-1.5">
        <Text variant={strong ? 'label' : 'small'} weight={strong ? 'bold' : 'semibold'} selectable className="flex-shrink text-right">
          {value}
        </Text>
        <Icon name={copied ? 'check' : 'content_copy'} size={16} color={copied ? colors.tertiary : colors.primary} />
      </Pressable>
    </View>
  );
}
