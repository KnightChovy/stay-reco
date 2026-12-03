import { useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, TextInput, View, type ScrollViewInstance } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AssistantMessage } from '@stayreco/shared';
import { ScreenHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { useStaffHotel } from '@/features/staff/ui';
import { alert } from '@/lib/alert';
import { apiErrorMessage } from '@/services/ApiService';
import { getInboxConversation, inboxAction, replyToConversation } from '@/services/staff.service';
import { useAuthStore } from '@/stores/auth.store';

const inboxTime = (iso: string) => new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });

const roleLabel: Record<AssistantMessage['role'], string> = { USER: 'Khách', ASSISTANT: 'Trợ lý AI', STAFF: 'Nhân viên', SYSTEM: 'Hệ thống' };

/** Một cuộc trò chuyện của hộp thư (như ConversationPanel của web): đọc lại mỗi 5 giây, nhận / trả lại / kết thúc, trả lời. */
export default function InboxConversationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { hotelId } = useStaffHotel();
  const me = useAuthStore((s) => s.account?.id);
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const scroll = useRef<ScrollViewInstance>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['staff', 'inbox', hotelId, 'conversation', id],
    queryFn: () => getInboxConversation(hotelId!, id),
    enabled: !!hotelId && !!id,
    refetchInterval: 5_000,
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['staff', 'inbox', hotelId] });
  const action = useMutation({
    mutationFn: (kind: 'take-over' | 'release' | 'close') => inboxAction(hotelId!, id, kind),
    onSuccess: (_c, kind) => {
      refresh();
      if (kind !== 'take-over') router.back();
    },
    onError: (e) => setError(apiErrorMessage(e, 'Không thực hiện được. Vui lòng thử lại.')),
  });
  const reply = useMutation({
    mutationFn: (content: string) => replyToConversation(hotelId!, id, content),
    onSuccess: () => {
      setText('');
      refresh();
    },
    onError: (e) => setError(apiErrorMessage(e, 'Không gửi được tin nhắn.')),
  });

  const c = query.data;
  const mine = c?.status === 'ESCALATED' && c.handledBy?.id === me;
  const waiting = c?.status === 'ESCALATED' && !c.handledBy;
  const run = (kind: 'take-over' | 'release' | 'close') => {
    setError(null);
    action.mutate(kind);
  };
  const confirmClose = () =>
    alert(
      'Kết thúc cuộc trò chuyện?',
      `${c?.customer.name ?? 'Khách'} sẽ được báo và không gửi thêm được vào cuộc này; nếu cần, khách mở cuộc trò chuyện mới với trợ lý.`,
      [
        { text: 'Huỷ', style: 'cancel' },
        { text: 'Kết thúc', style: 'destructive', onPress: () => run('close') },
      ],
    );
  const send = () => {
    const content = text.trim();
    if (!content || reply.isPending) return;
    setError(null);
    reply.mutate(content);
  };

  return (
    <KeyboardAvoidingView className="flex-1 bg-surface" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScreenHeader title={c?.customer.name ?? 'Cuộc trò chuyện'} />
      {!c ? (
        <View className="flex-1 items-center justify-center gap-3 p-6">
          {query.isError ? (
            <>
              <Text variant="small" color={colors.error} center>
                {apiErrorMessage(query.error, 'Không tải được cuộc trò chuyện.')}
              </Text>
              <Button label="Thử lại" leadingIcon="refresh" variant="secondary" onPress={() => void query.refetch()} />
            </>
          ) : (
            <ActivityIndicator color={colors.primary} />
          )}
        </View>
      ) : (
        <>
          <View className="gap-2 border-b border-surface-container-high px-4 pb-3">
            <Text variant="caption" color={colors.onSurfaceVariant}>
              {c.status === 'CLOSED' ? 'Đã kết thúc' : c.handledBy ? (mine ? 'Bạn đang hỗ trợ' : `${c.handledBy.name} đang hỗ trợ`) : 'Chưa ai nhận'}
              {c.reason ? ` · Lý do: ${c.reason}` : ''}
            </Text>
            {(waiting || mine) && (
              <View className="flex-row gap-2">
                {waiting && <Button label="Nhận xử lý" size="sm" className="flex-1" disabled={action.isPending} onPress={() => run('take-over')} />}
                {mine && (
                  <Button label="Trả lại trợ lý AI" leadingIcon="smart_toy" variant="secondary" size="sm" className="flex-1" disabled={action.isPending} onPress={() => run('release')} />
                )}
                <Button label="Kết thúc" variant="ghost" size="sm" disabled={action.isPending} onPress={confirmClose} />
              </View>
            )}
            {!!error && (
              <Text variant="caption" color={colors.error}>
                {error}
              </Text>
            )}
          </View>

          <ScrollView
            ref={scroll}
            onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
            contentContainerClassName="gap-3 p-4"
            keyboardShouldPersistTaps="handled"
          >
            {c.messages.map((m) =>
              m.role === 'SYSTEM' ? (
                <Text key={m.id} variant="caption" color={colors.onSurfaceVariant} center>
                  {m.content}
                </Text>
              ) : (
                <View key={m.id} className={`gap-1 ${m.role === 'STAFF' ? 'items-end' : 'items-start'}`}>
                  <Text variant="caption" color={colors.onSurfaceVariant}>
                    {m.role === 'STAFF' && m.author ? m.author : roleLabel[m.role]} · {inboxTime(m.createdAt)}
                  </Text>
                  <View
                    className={`max-w-[85%] rounded-xl px-3 py-2 ${
                      m.role === 'STAFF' ? 'bg-primary' : m.role === 'USER' ? 'bg-surface-container' : 'border border-surface-container-high bg-surface-container-lowest'
                    }`}
                  >
                    <Text variant="small" color={m.role === 'STAFF' ? colors.onPrimary : colors.onSurface}>
                      {m.content}
                    </Text>
                  </View>
                </View>
              ),
            )}
          </ScrollView>

          <View className="border-t border-surface-container-high bg-surface-container-lowest px-4 pt-3" style={{ paddingBottom: insets.bottom + 12 }}>
            {mine ? (
              <View className="flex-row items-end gap-2">
                <TextInput
                  multiline
                  value={text}
                  onChangeText={setText}
                  placeholder="Nhập câu trả lời…"
                  placeholderTextColor={colors.outline}
                  accessibilityLabel="Trả lời khách"
                  className="max-h-32 min-h-11 flex-1 rounded-md bg-surface-container-low px-3 py-2.5 font-be-regular text-sm text-on-surface"
                />
                <Button label="Gửi" leadingIcon="send" disabled={!text.trim() || reply.isPending} onPress={send} />
              </View>
            ) : (
              <Text variant="caption" color={colors.onSurfaceVariant}>
                {c.status === 'CLOSED'
                  ? 'Cuộc trò chuyện đã kết thúc; khách sẽ mở cuộc mới nếu cần.'
                  : waiting
                    ? 'Nhận xử lý để trả lời khách.'
                    : 'Chỉ nhân viên đã nhận mới trả lời được.'}
              </Text>
            )}
          </View>
        </>
      )}
    </KeyboardAvoidingView>
  );
}
