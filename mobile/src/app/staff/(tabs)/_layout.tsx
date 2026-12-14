import { router } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { useQuery } from '@tanstack/react-query';
import { BottomTabBar, type TabItem } from '@/components/layout/BottomTabBar';
import { colors } from '@/constants/theme';
import { useStaffHotel } from '@/features/staff/ui';
import { getUnreadCount } from '@/services/notifications.service';
import { getActionItems, getInbox } from '@/services/staff.service';

// Những việc đặt phòng mà sidebar staff của web đếm: hoàn tiền chờ, trả phòng quá hạn, yêu cầu đổi thông tin.
const BOOKING_WORK = ['REFUND_REQUESTS_PENDING', 'OVERDUE_CHECKOUTS', 'DEPARTURES_NEEDED_FOR_ARRIVALS', 'CHANGE_REQUESTS_PENDING'];

const items: TabItem[] = [
  { name: 'index', label: 'Tổng quan', icon: 'dashboard' },
  { name: 'bookings', label: 'Đặt phòng', icon: 'receipt_long' },
  // Giống nút "Quét QR Voucher" bên web: mở thẳng quy trình check-in.
  { name: 'scan', label: 'Quét QR', icon: 'qr_code_scanner', onPress: () => router.push({ pathname: '/staff/check-in', params: { scan: '1' } }) },
  { name: 'inbox', label: 'Hộp thư', icon: 'inbox' },
  { name: 'more', label: 'Thêm', icon: 'grid_view' },
];

export default function StaffTabsLayout() {
  const { hotelId } = useStaffHotel();
  // Cùng key với Tổng quan nên không gọi thêm; hỏi lại mỗi phút để số trên tab bar không cũ.
  const actions = useQuery({ queryKey: ['staff', 'action-items', hotelId], queryFn: () => getActionItems(hotelId!), enabled: !!hotelId, refetchInterval: 60_000 });
  // Khách đang chờ nhân viên nhận (sidebar web đếm số này); 403 khi chưa có quyền Chăm sóc khách hàng thì không hiện số.
  const waiting = useQuery({ queryKey: ['staff', 'inbox', hotelId, 'waiting-count'], queryFn: () => getInbox(hotelId!, { tab: 'waiting', pageSize: 1 }), enabled: !!hotelId, refetchInterval: 30_000, retry: false });
  const unread = useQuery({ queryKey: ['notifications', 'unread-count'], queryFn: getUnreadCount, refetchInterval: 60_000 });
  const bookingWork = (actions.data?.items ?? []).filter((i) => BOOKING_WORK.includes(i.type)).reduce((n, i) => n + i.count, 0);
  const badges: Record<string, number | undefined> = {
    bookings: bookingWork || undefined,
    inbox: waiting.data?.meta.total || undefined,
    more: unread.data?.count || undefined,
  };
  const withBadges = items.map((i) => ({ ...i, badge: badges[i.name] }));

  return (
    <Tabs
      tabBar={(props) => <BottomTabBar {...props} items={withBadges} parents={{}} />}
      screenOptions={{ headerShown: false, animation: 'shift', sceneStyle: { backgroundColor: colors.surface } }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="bookings" />
      <Tabs.Screen name="inbox" />
      <Tabs.Screen name="more" />
    </Tabs>
  );
}
