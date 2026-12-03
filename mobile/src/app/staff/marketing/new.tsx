import { useState } from 'react';
import { ActivityIndicator, Pressable, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CONTENT_VARIANTS, type ContentType, type ContentVariant } from '@stayreco/shared';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { AiBudgetCard, contentType, ideaKind, marketingError } from '@/features/staff/marketing';
import { Card, StaffScreen, useStaffHotel } from '@/features/staff/ui';
import { createContent, generateVariants, getContentIdeas } from '@/services/marketing.service';

const TYPES: ContentType[] = ['POST', 'PROMOTION', 'CAPTION', 'BLOG'];
const inputClass = 'rounded-md border border-surface-container-high bg-surface-container-lowest p-3 font-be-regular text-sm text-on-surface';


/**
 * Viết bài mới (như GenerateContentDialog của web): chọn gợi ý từ số liệu khách sạn (miễn phí) hoặc tự nhập ý tưởng,
 * AI viết 3 phiên bản để chọn một, sửa rồi lưu thành bản nháp. Bỏ qua AI thì tự viết.
 */
export default function NewMarketingContentScreen() {
  const { hotelId } = useStaffHotel();
  const queryClient = useQueryClient();
  const [type, setType] = useState<ContentType>('POST');
  const [brief, setBrief] = useState('');
  const [variants, setVariants] = useState<ContentVariant[] | null>(null);
  // null: chưa chọn bản nào; có giá trị: đang sửa bản sẽ lưu.
  const [draft, setDraft] = useState<{ title: string; body: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ideas = useQuery({ queryKey: ['staff', 'marketing', 'ideas', hotelId], queryFn: () => getContentIdeas(hotelId!), enabled: !!hotelId });
  const write = useMutation({
    mutationFn: () => generateVariants(hotelId!, { contentType: type, brief: brief.trim() }),
    onSuccess: (v) => {
      setVariants(v);
      void queryClient.invalidateQueries({ queryKey: ['staff', 'ai-budget'] });
    },
    onError: (e) => setError(marketingError(e, 'AI chưa viết được. Vui lòng thử lại.')),
  });
  const save = useMutation({
    mutationFn: () => createContent(hotelId!, { contentType: type, title: draft!.title.trim() || null, body: draft!.body.trim() }),
    onSuccess: (c) => {
      void queryClient.invalidateQueries({ queryKey: ['staff', 'marketing'] });
      router.replace({ pathname: '/staff/marketing/[id]', params: { id: c.id } });
    },
    onError: (e) => setError(marketingError(e, 'Không lưu được bài.')),
  });

  if (draft)
    return (
      <StaffScreen title="Sửa trước khi lưu">
        <Card>
          <Input label="Tiêu đề (không bắt buộc)" value={draft.title} onChangeText={(title) => setDraft({ ...draft, title })} maxLength={255} />
          <TextInput
            multiline
            value={draft.body}
            onChangeText={(body) => setDraft({ ...draft, body })}
            maxLength={10_000}
            placeholder="Nội dung bài…"
            placeholderTextColor={colors.outline}
            accessibilityLabel="Nội dung bài"
            className={`min-h-[220px] ${inputClass}`}
            style={{ textAlignVertical: 'top' }}
          />
        </Card>
        {!!error && (
          <Text variant="small" color={colors.error}>
            {error}
          </Text>
        )}
        <Button label={save.isPending ? 'Đang lưu…' : 'Lưu thành bản nháp'} leadingIcon="save" disabled={!draft.body.trim() || save.isPending} onPress={() => save.mutate()} />
        <Button label={variants ? 'Chọn phiên bản khác' : 'Quay lại'} variant="ghost" onPress={() => setDraft(null)} />
      </StaffScreen>
    );

  return (
    <StaffScreen title="Viết bài mới">
      <Card>
        <Text variant="label" weight="bold">
          Loại bài
        </Text>
        <View className="flex-row flex-wrap gap-2">
          {TYPES.map((t) => (
            <Chip key={t} label={contentType[t]} tone={type === t ? 'selected' : 'outline'} onPress={() => setType(t)} />
          ))}
        </View>
      </Card>

      <Card>
        <Text variant="label" weight="bold">
          Gợi ý từ số liệu khách sạn
        </Text>
        {ideas.isPending && !!hotelId ? (
          <ActivityIndicator color={colors.primary} />
        ) : ideas.isError ? (
          <Text variant="small" color={colors.error}>
            {marketingError(ideas.error, 'Không tải được gợi ý.')}
          </Text>
        ) : !ideas.data?.length ? (
          <Text variant="small" color={colors.onSurfaceVariant}>
            Chưa có gợi ý lúc này. Bạn tự nhập ý tưởng ở dưới.
          </Text>
        ) : (
          ideas.data.map((idea) => (
            <Pressable
              key={idea.brief}
              accessibilityRole="button"
              onPress={() => setBrief(idea.brief)}
              className={`gap-1 rounded-md border p-3 ${brief === idea.brief ? 'border-primary bg-primary-fixed' : 'border-surface-container-high'}`}
            >
              <Text variant="caption" weight="bold" color={colors.primary}>
                {ideaKind[idea.kind]}
              </Text>
              <Text variant="small">{idea.brief}</Text>
              <Text variant="caption" color={colors.onSurfaceVariant}>
                {idea.detail}
              </Text>
            </Pressable>
          ))
        )}
      </Card>

      <Card>
        <Text variant="label" weight="bold">
          Ý tưởng bài viết
        </Text>
        <TextInput
          multiline
          value={brief}
          onChangeText={setBrief}
          maxLength={500}
          placeholder="Ví dụ: Giới thiệu phòng hướng biển mới sửa, giảm 15% cuối tuần này"
          placeholderTextColor={colors.outline}
          accessibilityLabel="Ý tưởng bài viết"
          className={`min-h-24 ${inputClass}`}
          style={{ textAlignVertical: 'top' }}
        />
        <Button
          label={write.isPending ? 'AI đang viết… (tới 1 phút)' : `AI viết ${CONTENT_VARIANTS} phiên bản`}
          leadingIcon="auto_awesome"
          disabled={brief.trim().length < 5 || write.isPending}
          onPress={() => {
            setError(null);
            write.mutate();
          }}
        />
        <Button label="Tự viết, không dùng AI" variant="ghost" onPress={() => setDraft({ title: '', body: '' })} />
      </Card>
      <AiBudgetCard hotelId={hotelId} />

      {!!error && (
        <Text variant="small" color={colors.error}>
          {error}
        </Text>
      )}
      {variants?.map((v, i) => (
        <Card key={i}>
          <Text variant="caption" weight="bold" color={colors.primary}>
            Phiên bản {i + 1}
          </Text>
          {!!v.title && (
            <Text variant="label" weight="bold">
              {v.title}
            </Text>
          )}
          <Text variant="small">{v.body}</Text>
          <Button label="Chọn bản này" variant="secondary" size="sm" onPress={() => setDraft({ title: v.title ?? '', body: v.body })} />
        </Card>
      ))}
    </StaffScreen>
  );
}
