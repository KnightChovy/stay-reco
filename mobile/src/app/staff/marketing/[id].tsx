import { useState } from 'react';
import { ActivityIndicator, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MarketingContent } from '@stayreco/shared';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { SchedulePanel } from '@/features/staff/SchedulePanel';
import { AiBudgetCard, contentStatus, contentType, dateTime, marketingError } from '@/features/staff/marketing';
import { Banner, Card, StaffScreen, useStaffHotel } from '@/features/staff/ui';
import { alert } from '@/lib/alert';
import { pickImageForm } from '@/lib/pick-image';
import {
  deleteContent,
  generateContentImage,
  getContent,
  removeContentImage,
  submitContent,
  updateContent,
  uploadContentImage,
} from '@/services/marketing.service';

const inputClass = 'rounded-md border border-surface-container-high bg-surface-container-lowest p-3 font-be-regular text-sm text-on-surface';

/** Một bài marketing (như /staff/marketing/content/[id] của web): sửa khi còn nháp / bị từ chối, ảnh, gửi duyệt, đăng. */
export default function MarketingContentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { hotelId } = useStaffHotel();
  const query = useQuery({ queryKey: ['staff', 'marketing', 'content', id], queryFn: () => getContent(id), enabled: !!id });
  const c = query.data;

  return (
    <StaffScreen title="Bài marketing">
      {!c ? (
        query.isError ? (
          <Card>
            <Text variant="small" color={colors.error}>
              {marketingError(query.error, 'Không tải được bài viết.')}
            </Text>
          </Card>
        ) : (
          <ActivityIndicator color={colors.primary} />
        )
      ) : (
        // key: tải lại bài (sau lưu, đổi ảnh) thì ô sửa lấy lại chữ mới nhất.
        <ContentEditor key={`${c.id}:${c.status}`} content={c} hotelId={hotelId} />
      )}
    </StaffScreen>
  );
}

function ContentEditor({ content: c, hotelId }: { content: MarketingContent; hotelId: string | undefined }) {
  const queryClient = useQueryClient();
  const editable = c.status === 'DRAFT' || c.status === 'REJECTED';
  const [title, setTitle] = useState(c.title ?? '');
  const [body, setBody] = useState(c.body);
  const [prompt, setPrompt] = useState('');
  const [error, setError] = useState<string | null>(null);
  const dirty = title !== (c.title ?? '') || body !== c.body;

  const done = (next?: MarketingContent) => {
    if (next) queryClient.setQueryData(['staff', 'marketing', 'content', c.id], next);
    void queryClient.invalidateQueries({ queryKey: ['staff', 'marketing'] });
    void queryClient.invalidateQueries({ queryKey: ['staff', 'ai-budget'] });
  };
  const fail = (fallback: string) => (e: unknown) => setError(marketingError(e, fallback));
  const save = () => updateContent(c.id, { title: title.trim() || null, body: body.trim() });

  const saveMut = useMutation({ mutationFn: save, onSuccess: done, onError: fail('Không lưu được bài.') });
  const submitMut = useMutation({
    // Còn chữ chưa lưu thì lưu trước rồi mới gửi, để chủ duyệt đúng bản đang thấy.
    mutationFn: async () => {
      if (dirty) await save();
      return submitContent(c.id);
    },
    onSuccess: (next) => {
      done(next);
      alert('Đã gửi chủ duyệt', 'Chủ khách sạn sẽ duyệt hoặc góp ý; bạn nhận thông báo khi có kết quả.');
    },
    onError: fail('Không gửi duyệt được.'),
  });
  const deleteMut = useMutation({
    mutationFn: () => deleteContent(c.id),
    onSuccess: () => {
      // Bỏ bài đã xoá khỏi cache trước, để danh sách tải lại mà màn này không hỏi lại một bài 404.
      queryClient.removeQueries({ queryKey: ['staff', 'marketing', 'content', c.id] });
      router.back();
      void queryClient.invalidateQueries({ queryKey: ['staff', 'marketing'] });
    },
    onError: fail('Không xoá được bài.'),
  });
  const imageMut = useMutation({
    mutationFn: async (kind: 'upload' | 'ai' | 'remove') => {
      if (kind === 'remove') return removeContentImage(c.id);
      if (kind === 'ai') return generateContentImage(c.id, prompt.trim() ? { prompt: prompt.trim() } : {});
      const form = await pickImageForm();
      return form ? uploadContentImage(c.id, form) : undefined;
    },
    onSuccess: (next) => next && done(next),
    onError: fail('Không cập nhật được ảnh.'),
  });
  const busy = saveMut.isPending || submitMut.isPending || deleteMut.isPending || imageMut.isPending;
  const run = (fn: () => void) => {
    setError(null);
    fn();
  };

  return (
    <>
      <View className="flex-row flex-wrap items-center gap-2">
        <Chip label={contentStatus[c.status].label} tone={contentStatus[c.status].tone} />
        <Text variant="caption" color={colors.onSurfaceVariant}>
          {contentType[c.contentType]} · {c.authorName ?? 'Chủ khách sạn'} · {dateTime(c.createdAt)}
        </Text>
      </View>
      {c.status === 'REJECTED' && !!c.rejectedReason && <Banner icon="report" tone="danger" title="Chủ khách sạn góp ý" text={c.rejectedReason} />}
      {c.status === 'PENDING_APPROVAL' && <Banner icon="schedule" tone="clay" title="Đang chờ chủ khách sạn duyệt" text="Bài bị khoá trong lúc chờ duyệt; bạn nhận thông báo khi có kết quả." />}

      <Card>
        <Text variant="h3">Nội dung</Text>
        {editable ? (
          <>
            <Input label="Tiêu đề (không bắt buộc)" value={title} onChangeText={setTitle} maxLength={255} />
            <TextInput
              multiline
              value={body}
              onChangeText={setBody}
              maxLength={10_000}
              accessibilityLabel="Nội dung bài"
              className={`min-h-[200px] ${inputClass}`}
              style={{ textAlignVertical: 'top' }}
            />
            {dirty && <Button label={saveMut.isPending ? 'Đang lưu…' : 'Lưu thay đổi'} leadingIcon="save" variant="secondary" disabled={busy || !body.trim()} onPress={() => run(() => saveMut.mutate())} />}
          </>
        ) : (
          <>
            {!!c.title && (
              <Text variant="label" weight="bold">
                {c.title}
              </Text>
            )}
            <Text variant="small" selectable>
              {c.body}
            </Text>
          </>
        )}
      </Card>

      <Card>
        <Text variant="h3">Ảnh</Text>
        {c.mediaUrl ? (
          <Image source={c.mediaUrl} className="aspect-square w-full rounded-md" contentFit="cover" />
        ) : (
          <Text variant="small" color={colors.onSurfaceVariant}>
            Chưa có ảnh. Bài Instagram bắt buộc phải có ảnh.
          </Text>
        )}
        {editable && (
          <>
            <View className="flex-row gap-2">
              <Button label="Chọn ảnh" leadingIcon="photo_library" variant="secondary" size="sm" className="flex-1" disabled={busy} onPress={() => run(() => imageMut.mutate('upload'))} />
              {!!c.mediaUrl && <Button label="Xoá ảnh" leadingIcon="delete" variant="ghost" size="sm" disabled={busy} onPress={() => run(() => imageMut.mutate('remove'))} />}
            </View>
            <TextInput
              value={prompt}
              onChangeText={setPrompt}
              maxLength={500}
              placeholder="Mô tả ảnh cho AI vẽ (bỏ trống thì AI vẽ theo nội dung bài)"
              placeholderTextColor={colors.outline}
              className={inputClass}
            />
            <Button
              label={imageMut.isPending && imageMut.variables === 'ai' ? 'AI đang vẽ… (tới 1 phút)' : 'AI vẽ ảnh (~$0,07)'}
              leadingIcon="auto_awesome"
              variant="secondary"
              size="sm"
              disabled={busy}
              onPress={() => run(() => (prompt.trim() && prompt.trim().length < 5 ? setError('Mô tả ảnh cần từ 5 đến 500 ký tự.') : imageMut.mutate('ai')))}
            />
            <AiBudgetCard hotelId={hotelId} />
          </>
        )}
      </Card>

      {!!error && (
        <Text variant="small" color={colors.error}>
          {error}
        </Text>
      )}
      {editable && (
        <View className="gap-2">
          <Button label={submitMut.isPending ? 'Đang gửi…' : 'Gửi chủ duyệt'} leadingIcon="send" disabled={busy || !body.trim()} onPress={() => run(() => submitMut.mutate())} />
          <Button
            label="Xoá bài"
            leadingIcon="delete"
            variant="ghost"
            disabled={busy}
            onPress={() =>
              alert('Xoá bài này?', 'Bài và ảnh sẽ bị xoá, không khôi phục được.', [
                { text: 'Giữ lại', style: 'cancel' },
                { text: 'Xoá', style: 'destructive', onPress: () => run(() => deleteMut.mutate()) },
              ])
            }
          />
        </View>
      )}
      {hotelId && (c.status === 'APPROVED' || c.status === 'SCHEDULED' || c.status === 'PUBLISHED') && <SchedulePanel hotelId={hotelId} contentId={c.id} />}
    </>
  );
}
