import { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import type { ContentStatus } from '@stayreco/shared';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { AiBudgetCard, contentStatus, contentType, dateTime, isForbidden, marketingError } from '@/features/staff/marketing';
import { Card, FilterChips, StaffScreen, useStaffHotel } from '@/features/staff/ui';
import { usePagedList } from '@/lib/paged';
import { getContents } from '@/services/marketing.service';

type Filter = 'all' | ContentStatus;
const filters: { key: Filter; label: string }[] = [
  { key: 'all', label: 'Tất cả' },
  ...(['DRAFT', 'PENDING_APPROVAL', 'REJECTED', 'APPROVED', 'SCHEDULED', 'PUBLISHED'] as ContentStatus[]).map((key) => ({ key, label: contentStatus[key].label })),
];

/** Bài marketing của khách sạn (như /staff/marketing/content của web): viết, gửi chủ duyệt, rồi lên lịch đăng. */
export default function MarketingScreen() {
  const { hotelId } = useStaffHotel();
  const [filter, setFilter] = useState<Filter>('all');
  const list = usePagedList(
    ['staff', 'marketing', 'contents', hotelId, filter],
    (page) => getContents(hotelId!, { page, pageSize: 20, ...(filter === 'all' ? {} : { status: [filter] }) }),
    !!hotelId,
  );

  return (
    <StaffScreen title="Marketing">
      <View className="flex-row gap-2">
        <Button label="Viết bài mới" leadingIcon="edit_note" className="flex-1" onPress={() => router.push('/staff/marketing/new')} />
        <Button label="Lịch đăng" leadingIcon="calendar_month" variant="secondary" onPress={() => router.push('/staff/marketing/calendar')} />
        <Button label="Số liệu" leadingIcon="insights" variant="secondary" onPress={() => router.push('/staff/marketing/analytics')} />
      </View>
      <AiBudgetCard hotelId={hotelId} />
      <FilterChips items={filters} value={filter} onChange={setFilter} />

      {!list.items && !list.isError ? (
        <ActivityIndicator color={colors.primary} />
      ) : list.isError || !list.items ? (
        <Card>
          <Text variant="small" color={colors.error}>
            {marketingError(list.error, 'Không tải được bài viết.')}
          </Text>
          {!isForbidden(list.error) && <Button label="Thử lại" leadingIcon="refresh" variant="secondary" onPress={list.refetch} />}
        </Card>
      ) : list.items.length === 0 ? (
        <Card>
          <Text variant="small" color={colors.onSurfaceVariant} center>
            Chưa có bài nào. Bấm &quot;Viết bài mới&quot; để AI gợi ý từ phòng trống, khuyến mãi và đánh giá tốt của khách sạn.
          </Text>
        </Card>
      ) : (
        <>
          {list.items.map((c) => (
            <Card key={c.id}>
              <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/staff/marketing/[id]', params: { id: c.id } })} className="flex-row gap-3">
                {c.mediaUrl ? (
                  <Image source={c.mediaUrl} className="h-16 w-16 rounded-md" contentFit="cover" />
                ) : (
                  <View className="h-16 w-16 items-center justify-center rounded-md bg-surface-container-low">
                    <Icon name="article" size={22} color={colors.outline} />
                  </View>
                )}
                <View className="flex-1 gap-1">
                  <View className="flex-row flex-wrap items-center gap-1.5">
                    <Chip label={contentStatus[c.status].label} tone={contentStatus[c.status].tone} />
                    <Text variant="caption" color={colors.onSurfaceVariant}>
                      {contentType[c.contentType]}
                    </Text>
                  </View>
                  <Text variant="small" weight="semibold" numberOfLines={2}>
                    {c.title || c.body}
                  </Text>
                  {c.status === 'REJECTED' && !!c.rejectedReason && (
                    <Text variant="caption" color={colors.error} numberOfLines={2}>
                      Lý do: {c.rejectedReason}
                    </Text>
                  )}
                  <Text variant="caption" color={colors.outline}>
                    {c.authorName ?? 'Chủ khách sạn'} · {dateTime(c.createdAt)}
                  </Text>
                </View>
              </Pressable>
            </Card>
          ))}
          {list.hasMore && <Button label={list.loadingMore ? 'Đang tải…' : 'Xem thêm'} variant="secondary" disabled={list.loadingMore} onPress={list.loadMore} />}
        </>
      )}
    </StaffScreen>
  );
}
