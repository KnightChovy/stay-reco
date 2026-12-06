import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Link, router, useLocalSearchParams } from 'expo-router';
import { loginSchema, Role } from '@stayreco/shared';
import { BrandMark, ScreenHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { AuthSocialActions } from '@/features/auth/AuthSocialActions';
import { useAuthStore } from '@/stores/auth.store';

export default function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const login = useAuthStore((s) => s.login);
  const { back } = useLocalSearchParams<{ back?: string }>();

  const submit = async () => {
    if (loading) return;
    if (!loginSchema.safeParse({ email, password }).success) {
      setError('Email hoặc mật khẩu chưa hợp lệ.');
      return;
    }
    setError('');
    setLoading(true);
    const result = await login(email.trim(), password, remember);
    setLoading(false);
    await afterSignIn(result);
  };

  const afterSignIn = async (result: { success: true } | { success: false; message: string }) => {
    if (!result.success) return setError(result.message);
    setError('');
    const role = useAuthStore.getState().account?.role;
    // The app only serves customers and hotel staff; partners, managers and admins work on the web.
    if (role !== Role.CUSTOMER && role !== Role.HOTEL_STAFF) {
      await useAuthStore.getState().logout();
      return setError('Tài khoản đối tác và quản trị chỉ dùng trên web StayReco.');
    }
    // Staff vào portal của mình; khách về trang chủ, trừ khi bị chặn giữa lúc đặt phòng/báo cáo (`back=1`) thì quay lại làm tiếp.
    // Không `back()` mặc định: sau khi đăng xuất, màn phía sau chính là màn vừa đăng xuất.
    if (role === Role.HOTEL_STAFF) router.replace('/staff');
    else if (back === '1' && router.canGoBack()) router.back();
    else router.replace('/');
  };

  return (
    <View className="flex-1 bg-surface">
      <ScreenHeader title="Đăng nhập" />
      <ScrollView contentContainerClassName="gap-[18px] p-4 pb-10" automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View className="flex-row items-center gap-3">
          <BrandMark size={48} />
          <View>
            <Text variant="h2" color={colors.primary}>
              StayReco
            </Text>
            <Text variant="caption" weight="semibold" color={colors.secondary} className="tracking-[1px]">
              BOUTIQUE HOSPITALITY
            </Text>
          </View>
        </View>

        <View className="gap-2">
          <Text variant="hero">Chào mừng bạn trở lại</Text>
          <Text variant="body" color={colors.onSurfaceVariant}>
            Tiếp tục hành trình khám phá những chốn nghỉ dưỡng boutique tinh tế và đậm bản sắc.
          </Text>
        </View>

        <Input
          label="Email hoặc số điện thoại"
          icon="mail"
          placeholder="Nhập email hoặc số điện thoại"
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          value={email}
          onChangeText={setEmail}
        />
        <Input
          label="Mật khẩu"
          icon="lock"
          placeholder="Nhập mật khẩu của bạn"
          secureTextEntry={!showPassword}
          autoComplete="password"
          value={password}
          onChangeText={setPassword}
          onSubmitEditing={submit}
          right={
            <Pressable
              accessibilityLabel={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              onPress={() => setShowPassword(!showPassword)}
              hitSlop={8}
            >
              <Icon name={showPassword ? 'visibility_off' : 'visibility'} size={20} color={colors.outline} />
            </Pressable>
          }
        />
        {!!error && (
          <Text variant="small" color={colors.error} accessibilityLiveRegion="polite">
            {error}
          </Text>
        )}

        <View className="flex-row items-center justify-between gap-2">
          <Checkbox checked={remember} onChange={setRemember}>
            <Text variant="small">Ghi nhớ đăng nhập</Text>
          </Checkbox>
          <Link href="/forgot-password">
            <Text variant="small" weight="bold" color={colors.secondary}>
              Quên mật khẩu?
            </Text>
          </Link>
        </View>

        <Button
          label={loading ? 'Đang đăng nhập...' : 'Đăng nhập'}
          icon="arrow_forward"
          size="lg"
          onPress={submit}
          disabled={loading}
        />
        <AuthSocialActions onResult={afterSignIn} />

        <View className="gap-3 rounded-lg bg-surface-container-lowest p-4">
          <Pressable onPress={() => router.push('/register')} className="flex-row items-center justify-between gap-2">
            <Text variant="small" color={colors.onSurfaceVariant}>
              Chưa có tài khoản?
            </Text>
            <View className="flex-row items-center gap-1.5">
              <Text variant="small" weight="bold" color={colors.primary}>
                Đăng ký ngay
              </Text>
              <Icon name="chevron_right" size={18} color={colors.primary} />
            </View>
          </Pressable>
        </View>

        <View className="flex-row items-center gap-1.5 justify-center">
          <Icon name="verified_user" size={16} color={colors.onSurfaceVariant} />
          <Text variant="caption" color={colors.onSurfaceVariant}>
            Mã hóa SSL 256-bit
          </Text>
          <Text variant="caption" color={colors.outline}>
            •
          </Text>
          <Icon name="shield" size={16} color={colors.onSurfaceVariant} />
          <Text variant="caption" color={colors.onSurfaceVariant}>
            Bảo mật chuẩn quốc tế
          </Text>
        </View>
        <Text variant="caption" color={colors.onSurfaceVariant} center>
          StayReco cam kết giữ an toàn tuyệt đối mọi thông tin hồ sơ và hành trình lưu trú của bạn.
        </Text>
      </ScrollView>
    </View>
  );
}
