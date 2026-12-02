import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { router, type Href } from 'expo-router';
import { apiService } from '@/services/ApiService';

// App đang mở vẫn hiện banner khi có push.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

/** Xin quyền rồi gửi Expo push token của máy lên phiên đang đăng nhập; lỗi thì bỏ qua (không có push, app vẫn chạy). */
export async function registerPushToken() {
  if (!Device.isDevice) return; // Simulator không nhận được push.
  try {
    if (Platform.OS === 'android') {
      // Android 13+ cần channel trước khi lấy token.
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Thông báo',
        // eslint-disable-next-line import/namespace -- enum có thật (tsc thấy), plugin không lần theo được `export *`.
        importance: Notifications.AndroidImportance.HIGH,
      });
    }
    let { granted } = await Notifications.getPermissionsAsync();
    if (!granted) ({ granted } = await Notifications.requestPermissionsAsync());
    if (!granted) return;
    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    await apiService.put('/me/push-token', { token });
  } catch {
    // Mất mạng hoặc chưa có credentials APNs/FCM: lần mở app sau thử lại.
  }
}

/**
 * Link của thông báo là đường dẫn web. Khách: mobile chưa có màn chi tiết đơn nên mở danh sách chuyến đi;
 * staff: "/staff/bookings/<id>" trùng route của app.
 */
export function openNotificationLink(link: unknown) {
  if (typeof link !== 'string') return;
  if (link.startsWith('/account/bookings')) router.navigate('/trips');
  else if (link.startsWith('/staff/bookings/')) router.navigate(link as Href);
}
