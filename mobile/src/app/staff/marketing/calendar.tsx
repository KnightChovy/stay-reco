import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import type { ScheduleStatus } from '@stayreco/shared';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { ScheduleRow } from '@/features/staff/SchedulePanel';
import { isForbidden, marketingError } from '@/features/staff/marketing';
import { Card, FilterChips, StaffScreen, useStaffHotel } from '@/features/staff/ui';
import { getSchedules } from '@/services/marketing.service';

type Tab = 'upcoming' | 'done' | 'failed';
const tabs: { key: Tab; label: string }[] = [
  { key: 'upcoming', label: 'Sắp đăng' },
  { key: 'done', label: 'Đã đăng' },
  { key: 'failed', label: 'Lỗi / đã huỷ' },
];
const statuses: Record<Tab, ScheduleStatus[]> = { upcoming: ['SCHEDULED', 'PUBLISHING'], done: ['PUBLISHED'], failed: ['FAILED', 'CANCELLED'] };

/** Lịch đăng (như /staff/marketing/calendar của web): bài chờ đăng gần nhất trước, huỷ được; hỏi lại khi còn bài chờ. */
export default function MarketingCalendarScreen() {
  const { hotelId } = useStaffHotel();
  const [tab, setTab] = useState<Tab>('upcoming');
  const list = useQuery({
    queryKey: ['staff', 'marketing', 'schedules', hotelId, tab],
    queryFn: () => getSchedules(hotelId!, { status: statuses[tab], sort: tab === 'upcoming' ? 'scheduled-asc' : 'published-desc', pageSize: 50 }),
    enabled: !!hotelId,
    refetchInterval: tab === 'upcoming' ? 30_000 : false,
  });
  // Gom theo ngày hẹn (hoặc ngày đăng) để đọc như một lịch.
  const groups = new Map<string, NonNullable<typeof list.data>['items']>();
  for (const sc of list.data?.items ?? []) {
    const at = sc.publishedAt ?? sc.scheduledAt;
    const day = at ? new Date(at).toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit' }) : 'Lần chạy kế tiếp';
    groups.set(day, [...(groups.get(day) ?? []), sc]);
  }

  return (
    <StaffScreen title="Lịch đăng">
      <FilterChips items={tabs} value={tab} onChange={setTab} />
      {list.isPending && !!hotelId ? (
        <ActivityIndicator color={colors.primary} />
      ) : list.isError ? (
        <Card>
          <Text variant="small" color={colors.error}>
            {marketingError(list.error, 'Không tải được lịch đăng.')}
          </Text>
          {!isForbidden(list.error) && <Button label="Thử lại" leadingIcon="refresh" variant="secondary" onPress={() => void list.refetch()} />}
        </Card>
      ) : groups.size === 0 ? (
        <Card>
          <Text variant="small" color={colors.onSurfaceVariant} center>
            {tab === 'upcoming' ? 'Chưa có bài nào chờ đăng. Mở một bài đã duyệt để lên lịch.' : 'Chưa có bài nào.'}
          </Text>
        </Card>
      ) : (
        [...groups.entries()].map(([day, items]) => (
          <Card key={day}>
            <Text variant="label" weight="bold">
              {day}
            </Text>
            <View>
              {items.map((sc) => (
                <ScheduleRow key={sc.id} schedule={sc} showContent onOpen={() => router.push({ pathname: '/staff/marketing/[id]', params: { id: sc.contentId } })} />
              ))}
            </View>
          </Card>
        ))
      )}
    </StaffScreen>
  );
}
