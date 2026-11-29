import { View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { Card, StaffTabScreen } from '@/features/staff/ui';

/** Chat với khách chưa có API (như /staff/inbox bên web): báo sắp có thay vì hiện hội thoại mẫu. */
export default function StaffInboxScreen() {
  return (
    <StaffTabScreen>
      <Text variant="h1">Hộp thư khách</Text>
      <Card>
        <View className="items-center gap-2 py-4">
          <Icon name="forum" size={36} color={colors.outline} />
          <Text variant="label" weight="bold" center>
            Sắp ra mắt
          </Text>
          <Text variant="small" color={colors.onSurfaceVariant} center>
            Nhắn tin trực tiếp với khách sẽ có ở bản cập nhật tới. Hiện các việc cần xử lý nằm ở mục &quot;Cần xử lý ngay&quot; trên Tổng quan và trong Thông báo.
          </Text>
        </View>
      </Card>
    </StaffTabScreen>
  );
}
