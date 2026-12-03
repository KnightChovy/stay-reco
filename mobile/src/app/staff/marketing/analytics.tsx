import { ActivityIndicator, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ContentMetric, ContentSchedule } from '@stayreco/shared';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { dateTime, marketingError } from '@/features/staff/marketing';
import { Card, StaffScreen, useStaffHotel } from '@/features/staff/ui';
import { getScheduleMetrics, getSchedules, refreshScheduleMetrics } from '@/services/marketing.service';

const FIELDS: { key: keyof Pick<ContentMetric, 'views' | 'likes' | 'comments' | 'shares'>; label: string }[] = [
  { key: 'views', label: 'Lượt xem' },
  { key: 'likes', label: 'Thích' },
  { key: 'comments', label: 'Bình luận' },
  { key: 'shares', label: 'Chia sẻ' },
];

/**
 * Số liệu bài đã đăng (như /staff/marketing/analytics của web): lần đọc mới nhất so với lần trước. Không có job tự
 * đọc; bấm "Cập nhật" hỏi nền tảng một lần và thêm một lần đọc.
 */
export default function MarketingAnalyticsScreen() {
  const { hotelId } = useStaffHotel();
  const list = useQuery({
    queryKey: ['staff', 'marketing', 'published', hotelId],
    queryFn: () => getSchedules(hotelId!, { status: ['PUBLISHED'], sort: 'published-desc', pageSize: 30 }),
    enabled: !!hotelId,
  });

  return (
    <StaffScreen title="Số liệu bài đăng">
      {list.isPending && !!hotelId ? (
        <ActivityIndicator color={colors.primary} />
      ) : list.isError ? (
        <Card>
          <Text variant="small" color={colors.error}>
            {marketingError(list.error, 'Không tải được bài đã đăng.')}
          </Text>
        </Card>
      ) : !list.data?.items.length ? (
        <Card>
          <Text variant="small" color={colors.onSurfaceVariant} center>
            Chưa có bài nào được đăng.
          </Text>
        </Card>
      ) : (
        list.data.items.map((sc) => <PostFigures key={sc.id} schedule={sc} />)
      )}
    </StaffScreen>
  );
}

function PostFigures({ schedule: sc }: { schedule: ContentSchedule }) {
  const queryClient = useQueryClient();
  const key = ['staff', 'marketing', 'metrics', sc.id];
  const metrics = useQuery({ queryKey: key, queryFn: () => getScheduleMetrics(sc.id) });
  const refresh = useMutation({
    mutationFn: () => refreshScheduleMetrics(sc.id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: key }),
  });
  const [latest, previous] = metrics.data ?? [];

  return (
    <Card>
      <Text variant="small" weight="semibold" numberOfLines={2}>
        {sc.title || sc.body}
      </Text>
      <Text variant="caption" color={colors.onSurfaceVariant}>
        {sc.platform === 'INSTAGRAM' ? 'Instagram' : 'Facebook'} · {sc.accountName} · đăng {dateTime(sc.publishedAt)}
      </Text>
      {latest ? (
        <>
          <View className="flex-row flex-wrap gap-2">
            {FIELDS.map((f) => {
              const delta = previous ? latest[f.key] - previous[f.key] : 0;
              return (
                <View key={f.key} className="min-w-[45%] flex-1 rounded-md bg-surface-container-low p-2.5">
                  <Text variant="caption" color={colors.onSurfaceVariant}>
                    {f.label}
                  </Text>
                  <Text variant="label" weight="bold">
                    {latest[f.key].toLocaleString('vi-VN')}
                    {delta > 0 && (
                      <Text variant="caption" color={colors.tertiary}>
                        {'  '}+{delta.toLocaleString('vi-VN')}
                      </Text>
                    )}
                  </Text>
                </View>
              );
            })}
          </View>
          <Text variant="caption" color={colors.outline}>
            Đọc lúc {dateTime(latest.recordedAt)}
            {previous ? ` · so với lần đọc ${dateTime(previous.recordedAt)}` : ''}
          </Text>
        </>
      ) : (
        <Text variant="caption" color={colors.onSurfaceVariant}>
          {metrics.isPending ? 'Đang tải…' : 'Chưa đọc số liệu lần nào.'}
        </Text>
      )}
      {refresh.isError && (
        <Text variant="caption" color={colors.error}>
          {/* Ở đây 409 nghĩa là trang không còn token dùng được (metrics.service), không phải lịch sai trạng thái. */}
          {(refresh.error as { response?: { data?: { code?: string } } }).response?.data?.code === 'SCHEDULE_STATUS_CONFLICT'
            ? 'Không đọc được số liệu: trang cần được chủ khách sạn kết nối lại trên web.'
            : marketingError(refresh.error, 'Không lấy được số liệu từ nền tảng.')}
        </Text>
      )}
      <Button label={refresh.isPending ? 'Đang cập nhật…' : 'Cập nhật số liệu'} leadingIcon="refresh" variant="secondary" size="sm" disabled={refresh.isPending} onPress={() => refresh.mutate()} />
    </Card>
  );
}
