import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import type { ContentSchedule } from '@stayreco/shared';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { alert } from '@/lib/alert';
import { cancelSchedule, getSchedules, getSocialAccounts, scheduleContent } from '@/services/marketing.service';
import { dateTime, marketingError, scheduleStatus } from './marketing';
import { Card } from './ui';

/** Một dòng lịch đăng: trang, giờ, trạng thái, lý do lỗi của nền tảng, huỷ khi còn chờ (dùng ở chi tiết bài và Lịch đăng). */
export function ScheduleRow({ schedule: sc, showContent, onOpen }: { schedule: ContentSchedule; showContent?: boolean; onOpen?: () => void }) {
  const queryClient = useQueryClient();
  const cancel = useMutation({
    mutationFn: () => cancelSchedule(sc.id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['staff', 'marketing'] }),
    onError: (e) => alert('Không huỷ được', marketingError(e, 'Vui lòng thử lại.')),
  });
  const confirmCancel = () =>
    alert('Huỷ lịch đăng?', `Bài sẽ không được đăng lên ${sc.accountName}.`, [
      { text: 'Giữ lại', style: 'cancel' },
      { text: 'Huỷ lịch', style: 'destructive', onPress: () => cancel.mutate() },
    ]);
  return (
    <View className="gap-1.5 border-t border-surface-container py-3">
      <Pressable disabled={!onOpen} onPress={onOpen} className="gap-1">
        <View className="flex-row items-center gap-2">
          <Chip label={scheduleStatus[sc.status].label} tone={scheduleStatus[sc.status].tone} />
          <Text variant="caption" color={colors.onSurfaceVariant} className="flex-1" numberOfLines={1}>
            {sc.platform === 'INSTAGRAM' ? 'Instagram' : 'Facebook'} · {sc.accountName}
          </Text>
        </View>
        {showContent && (
          <Text variant="small" weight="semibold" numberOfLines={2}>
            {sc.title || sc.body}
          </Text>
        )}
        <Text variant="caption" color={colors.onSurfaceVariant}>
          {sc.publishedAt ? `Đăng lúc ${dateTime(sc.publishedAt)}` : `Hẹn: ${dateTime(sc.scheduledAt)}`}
        </Text>
        {!!sc.failureReason && (
          <Text variant="caption" color={colors.error}>
            Lỗi từ nền tảng: {sc.failureReason}
          </Text>
        )}
      </Pressable>
      {sc.status === 'SCHEDULED' && <Button label="Huỷ lịch" variant="ghost" size="sm" className="self-start" disabled={cancel.isPending} onPress={confirmCancel} />}
    </View>
  );
}

/**
 * Lên lịch một bài đã duyệt (như SchedulePanel của web): chọn trang chủ khách sạn đã kết nối, đăng ngay hoặc hẹn giờ,
 * rồi xem các lần đăng của bài. Một bài đăng lên nhiều trang được; cùng trang hai lần thì backend chặn (409).
 */
export function SchedulePanel({ hotelId, contentId }: { hotelId: string; contentId: string }) {
  const queryClient = useQueryClient();
  const accounts = useQuery({ queryKey: ['staff', 'marketing', 'accounts', hotelId], queryFn: () => getSocialAccounts(hotelId) });
  const schedules = useQuery({
    queryKey: ['staff', 'marketing', 'schedules', hotelId, contentId],
    queryFn: () => getSchedules(hotelId, { contentId, pageSize: 50 }),
    // Bài đang chờ đăng thì hỏi lại để thấy lúc nó lên trang.
    refetchInterval: (q) => (q.state.data?.items.some((s) => s.status === 'SCHEDULED' || s.status === 'PUBLISHING') ? 20_000 : false),
  });
  const usable = accounts.data?.filter((a) => a.usable) ?? [];
  const [accountId, setAccountId] = useState<string>();
  const chosen = accountId ?? usable[0]?.id;
  const [mode, setMode] = useState<'now' | 'later'>('now');
  const [when, setWhen] = useState(() => new Date(Date.now() + 60 * 60_000));
  const [picking, setPicking] = useState<'date' | 'time' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const schedule = useMutation({
    mutationFn: () =>
      scheduleContent(contentId, mode === 'now' ? { socialAccountId: chosen!, publishNow: true } : { socialAccountId: chosen!, scheduledAt: when.toISOString() }),
    onSuccess: (sc) => {
      void queryClient.invalidateQueries({ queryKey: ['staff', 'marketing'] });
      if (sc.status === 'FAILED') setError(`Đăng lỗi: ${sc.failureReason ?? 'không rõ lý do'}`);
      else alert(sc.status === 'PUBLISHED' ? 'Đã đăng bài' : 'Đã lên lịch', sc.status === 'PUBLISHED' ? `Bài đã lên ${sc.accountName}.` : `Bài sẽ đăng lúc ${dateTime(sc.scheduledAt)}.`);
    },
    onError: (e) => setError(marketingError(e, 'Không lên lịch được.')),
  });
  const submit = () => {
    setError(null);
    if (mode === 'later' && when.getTime() < Date.now()) return setError('Chọn thời điểm trong tương lai.');
    schedule.mutate();
  };

  return (
    <Card>
      <Text variant="h3">Đăng bài</Text>
      {accounts.isPending ? (
        <ActivityIndicator color={colors.primary} />
      ) : usable.length === 0 ? (
        <Text variant="small" color={colors.onSurfaceVariant}>
          Khách sạn chưa kết nối trang Facebook nào còn dùng được. Nhờ chủ khách sạn kết nối trang trên web StayReco.
        </Text>
      ) : (
        <>
          <Text variant="caption" color={colors.onSurfaceVariant}>
            Trang đăng
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {usable.map((a) => (
              <Chip key={a.id} label={`${a.platform === 'INSTAGRAM' ? 'Instagram' : 'Facebook'} · ${a.accountName}`} tone={chosen === a.id ? 'selected' : 'outline'} onPress={() => setAccountId(a.id)} />
            ))}
          </View>
          <View className="flex-row gap-2">
            <Chip label="Đăng ngay" tone={mode === 'now' ? 'selected' : 'outline'} onPress={() => setMode('now')} />
            <Chip label="Hẹn giờ" tone={mode === 'later' ? 'selected' : 'outline'} onPress={() => setMode('later')} />
          </View>
          {mode === 'later' &&
            (Platform.OS === 'ios' ? (
              // iOS: ô ngày giờ gọn, chạm vào mở lịch của hệ thống.
              <DateTimePicker value={when} mode="datetime" display="compact" minimumDate={new Date()} locale="vi_VN" themeVariant="light" onValueChange={(_, d) => setWhen(d)} />
            ) : (
              <View className="flex-row gap-2">
                <Button label={when.toLocaleDateString('vi-VN')} leadingIcon="calendar_month" variant="secondary" size="sm" className="flex-1" onPress={() => setPicking('date')} />
                <Button label={when.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} leadingIcon="schedule" variant="secondary" size="sm" className="flex-1" onPress={() => setPicking('time')} />
                {picking && (
                  <DateTimePicker
                    value={when}
                    mode={picking}
                    minimumDate={new Date()}
                    is24Hour
                    onValueChange={(_, d) => {
                      setWhen(d);
                      setPicking(null);
                    }}
                    onDismiss={() => setPicking(null)}
                  />
                )}
              </View>
            ))}
          <Button
            label={schedule.isPending ? 'Đang gửi…' : mode === 'now' ? 'Đăng ngay' : 'Lên lịch'}
            leadingIcon="send"
            disabled={!chosen || schedule.isPending}
            onPress={submit}
          />
        </>
      )}
      {!!error && (
        <Text variant="small" color={colors.error}>
          {error}
        </Text>
      )}
      {!!schedules.data?.items.length && (
        <View>
          <Text variant="label" weight="bold" className="mt-2">
            Các lần đăng của bài
          </Text>
          {schedules.data.items.map((sc) => (
            <ScheduleRow key={sc.id} schedule={sc} onOpen={sc.status === 'PUBLISHED' ? () => router.push('/staff/marketing/analytics') : undefined} />
          ))}
        </View>
      )}
    </Card>
  );
}
