import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import * as AppleAuthentication from 'expo-apple-authentication';
import { GoogleSignin, isSuccessResponse } from '@react-native-google-signin/google-signin';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { useAuthStore } from '@/stores/auth.store';

// Android lấy idToken theo web client id; iOS dùng iOS client id. Cả hai phải nằm trong GOOGLE_CLIENT_IDS của backend.
GoogleSignin.configure({
  webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
  iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
});

type Provider = 'Google' | 'Apple';
type SignInResult = { success: true } | { success: false; message: string };

const providers: { name: Provider; logo: number }[] = [
  { name: 'Google', logo: require('@/assets/images/google-logo.svg') },
  // Sign in with Apple chỉ có trên iOS.
  ...(Platform.OS === 'ios' ? [{ name: 'Apple' as const, logo: require('@/assets/images/apple-logo.svg') }] : []),
];

/** Lấy token từ SDK của nhà cung cấp; `null` khi người dùng tự hủy. */
async function signInWith(provider: Provider) {
  const socialLogin = useAuthStore.getState().socialLogin;
  if (provider === 'Google') {
    await GoogleSignin.hasPlayServices();
    const res = await GoogleSignin.signIn();
    if (!isSuccessResponse(res)) return null;
    if (!res.data.idToken) throw new Error('missing idToken');
    return socialLogin({ provider: 'google', idToken: res.data.idToken });
  }
  try {
    const cred = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
    });
    if (!cred.identityToken) throw new Error('missing identityToken');
    // Apple chỉ trả tên ở lần đăng nhập đầu tiên.
    const fullName = [cred.fullName?.givenName, cred.fullName?.familyName].filter(Boolean).join(' ') || undefined;
    return socialLogin({ provider: 'apple', identityToken: cred.identityToken, fullName });
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') return null;
    throw e;
  }
}

export function AuthSocialActions({ onResult }: { onResult: (result: SignInResult) => void }) {
  const [busy, setBusy] = useState<Provider | null>(null);

  const press = async (provider: Provider) => {
    if (busy) return;
    setBusy(provider);
    try {
      const result = await signInWith(provider);
      if (result) onResult(result);
    } catch {
      onResult({ success: false, message: `Không đăng nhập được bằng ${provider}. Vui lòng thử lại.` });
    } finally {
      setBusy(null);
    }
  };

  return (
    <View className="gap-4">
      <View className="flex-row items-center gap-3">
        <View className="h-px flex-1 bg-outline-variant" />
        <Text variant="caption" weight="medium" color={colors.onSurfaceVariant}>
          HOẶC TIẾP TỤC BẰNG
        </Text>
        <View className="h-px flex-1 bg-outline-variant" />
      </View>
      <View className="flex-row gap-3">
        {providers.map((p) => (
          <Pressable
            key={p.name}
            accessibilityRole="button"
            accessibilityLabel={`Đăng nhập bằng ${p.name}`}
            accessibilityState={{ busy: busy === p.name, disabled: !!busy }}
            disabled={!!busy}
            onPress={() => press(p.name)}
            className={`min-h-12 flex-1 flex-row items-center justify-center gap-2 rounded-md bg-surface-container-lowest shadow-card ${busy ? 'opacity-60' : ''}`}
          >
            <Image source={p.logo} className="h-5 w-5" contentFit="contain" />
            <Text variant="label" weight="semibold">
              {busy === p.name ? 'Đang kết nối...' : p.name}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
