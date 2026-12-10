import { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { HOTEL_CONVERSATION_TABS } from '@stayreco/shared';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { Card, FilterChips, StaffTabScreen, useStaffHotel } from '@/features/staff/ui';
import { apiErrorMessage } from '@/services/ApiService';
import { getInbox } from '@/services/staff.service';

type Tab = (typeof HOTEL_CONVERSATION_TABS)[number];
const tabLabel: Record<Tab, string> = { waiting: 'Chờ nhận', mine: 'Của tôi', handling: 'Đang xử lý', closed: 'Đã kết thúc' };
const emptyText: Record<Tab, string> = {
  waiting: 'Chưa có khách nào chờ. Khi khách hoặc trợ lý AI chuyển cuộc trò chuyện cho khách sạn, nó sẽ hiện ở đây.',
  mine: 'Bạn chưa nhận cuộc trò chuyện nào.',
  handling: 'Chưa có cuộc trò chuyện nào đang được nhân viên xử lý.',
  closed: 'Chưa có cuộc trò chuyện nào kết thúc.',
};

const inboxTime = (iso: string) => new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });

/**
 * Hộp thư khách (như /staff/inbox của web): cuộc trò chuyện khách hoặc trợ lý AI chuyển cho khách sạn. Không có
 * websocket nên hỏi lại mỗi 5 giây; chỉ nhân viên có quyền Chăm sóc khách hàng mới xem và trả lời.
 */
export default function StaffInboxScreen() {
  const { hotelId } = useStaffHotel();
  const [tab, setTab] = useState<Tab>('waiting');
  const list = useQuery({
    queryKey: ['staff', 'inbox', hotelId, tab],
    queryFn: () => getInbox(hotelId!, { tab, pageSize: 50 }),
    enabled: !!hotelId,
    refetchInterval: 5_000,
  });
  const forbidden = (list.error as { response?: { status?: number } } | null)?.response?.status === 403;

  return (
    <StaffTabScreen>
      <Text variant="h1">Hộp thư khách</Text>
      <Text variant="small" color={colors.onSurfaceVariant}>
        Cuộc trò chuyện khách hoặc trợ lý AI chuyển cho khách sạn. Nhận một cuộc để trả lời; trả lại cho trợ lý khi xong việc, hoặc kết thúc.
      </Text>
      <FilterChips items={HOTEL_CONVERSATION_TABS.map((key) => ({ key, label: tabLabel[key] }))} value={tab} onChange={setTab} />

      {list.isPending && !!hotelId ? (
        <ActivityIndicator color={colors.primary} />
      ) : list.isError ? (
        <Card>
          <Text variant="small" color={colors.error}>
            {forbidden
              ? 'Bạn chưa có quyền Chăm sóc khách hàng để xem hộp thư. Liên hệ chủ khách sạn để được cấp quyền.'
              : apiErrorMessage(list.error, 'Không tải được hộp thư.')}
          </Text>
          {!forbidden && <Button label="Thử lại" leadingIcon="refresh" variant="secondary" onPress={() => void list.refetch()} />}
        </Card>
      ) : !list.data?.conversations.length ? (
        <Card>
          <View className="items-center gap-2 py-4">
            <Icon name="inbox" size={32} color={colors.outline} />
            <Text variant="small" color={colors.onSurfaceVariant} center>
              {emptyText[tab]}
            </Text>
          </View>
        </Card>
      ) : (
        list.data.conversations.map((c) => (
          <Card key={c.id}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Cuộc trò chuyện với ${c.customer.name}`}
              onPress={() => router.push({ pathname: '/staff/inbox/[id]', params: { id: c.id } })}
              className="gap-1"
            >
              <View className="flex-row items-center justify-between gap-2">
                <Text variant="label" weight="bold" numberOfLines={1} className="flex-1">
                  {c.customer.name}
                </Text>
                {c.awaitingReply && <Chip label="Chờ trả lời" tone="warning" />}
                <Icon name="chevron_right" size={18} color={colors.outline} />
              </View>
              {!!c.reason && <Text variant="caption">Lý do: {c.reason}</Text>}
              <Text variant="caption" color={colors.onSurfaceVariant} numberOfLines={1}>
                {c.lastMessage?.content ?? '—'}
              </Text>
              <Text variant="caption" color={colors.outline}>
                {c.handledBy ? `${c.handledBy.name} · ` : ''}
                {inboxTime(c.updatedAt)}
              </Text>
            </Pressable>
          </Card>
        ))
      )}
    </StaffTabScreen>
  );
}
