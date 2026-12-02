import "../../global.css";
import "@/lib/nativewind";
import { useEffect } from "react";
import { Stack } from "expo-router";
import {
  BeVietnamPro_400Regular,
  BeVietnamPro_500Medium,
  BeVietnamPro_600SemiBold,
  BeVietnamPro_700Bold,
  useFonts,
} from "@expo-google-fonts/be-vietnam-pro";
import { QueryProvider } from "../provider/query-provider";
import { colors } from "@/constants/theme";
import * as Notifications from "expo-notifications";
import { useAuthStore } from "@/stores/auth.store";
import { openNotificationLink, registerPushToken } from "@/lib/push";

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    BeVietnamPro_400Regular,
    BeVietnamPro_500Medium,
    BeVietnamPro_600SemiBold,
    BeVietnamPro_700Bold,
  });

  const accountId = useAuthStore((s) => s.account?.id);

  useEffect(() => {
    void useAuthStore.getState().hydrate();
  }, []);

  // Token gắn với phiên đăng nhập: đăng ký lại mỗi lần đăng nhập và khi token của máy đổi. Đăng xuất thì server tự ngừng push.
  useEffect(() => {
    if (!accountId) return;
    void registerPushToken();
    const sub = Notifications.addPushTokenListener(() => void registerPushToken());
    return () => sub.remove();
  }, [accountId]);

  // Bấm vào push: lúc app đang chạy, hoặc app đã tắt và được mở bằng chính push đó (đợi Stack render xong mới điều hướng).
  useEffect(() => {
    if (!fontsLoaded) return;
    const open = (r: Notifications.NotificationResponse | null) => openNotificationLink(r?.notification.request.content.data?.link);
    void Notifications.getLastNotificationResponseAsync().then((r) => {
      open(r);
      void Notifications.clearLastNotificationResponseAsync();
    });
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, [fontsLoaded]);

  if (!fontsLoaded) return null;

  return (
    <QueryProvider>
      <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right', contentStyle: { backgroundColor: colors.surface } }} />
    </QueryProvider>
  );
}
