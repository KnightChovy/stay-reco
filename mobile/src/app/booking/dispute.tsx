import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DISPUTE_LIMITS, DISPUTE_REASONS, type DisputeReason } from '@stayreco/shared';
import { ScreenHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { disputeReasons } from '@/features/booking/DisputeCard';
import { alert } from '@/lib/alert';
import { pickImageForm } from '@/lib/pick-image';
import { apiErrorMessage } from '@/services/ApiService';
import { openDispute, supplementDispute, uploadDisputeEvidence } from '@/services/disputes.service';

/**
 * Báo sự cố của đơn (`?id=`), hoặc gửi bổ sung khi StayReco hỏi thêm (`&supplement=1`), như /account/bookings/[id]/dispute của web.
 * shortcut: chỉ đính kèm ảnh từ thư viện; PDF cần thêm expo-document-picker.
 */
export default function DisputeScreen() {
  const insets = useSafeAreaInsets();
  const { id, supplement } = useLocalSearchParams<{ id: string; supplement?: string }>();
  const isSupplement = supplement === '1';
  const queryClient = useQueryClient();
  const [reason, setReason] = useState<DisputeReason | null>(null);
  const [text, setText] = useState('');
  // Mỗi ảnh tải lên ngay khi chọn; chỉ id được gửi kèm (backend giữ tệp chưa gắn trong một ngày).
  const [files, setFiles] = useState<{ id: string; uploading?: boolean }[]>([]);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const addPhoto = async () => {
    const form = await pickImageForm();
    if (!form) return;
    const temp = `uploading-${Date.now()}`;
    setFiles((f) => [...f, { id: temp, uploading: true }]);
    try {
      const evidence = await uploadDisputeEvidence(form);
      setFiles((f) => f.map((x) => (x.id === temp ? { id: evidence.id } : x)));
    } catch (err) {
      setFiles((f) => f.filter((x) => x.id !== temp));
      setError(apiErrorMessage(err, 'Không tải được ảnh. Vui lòng thử lại.'));
    }
  };

  const submit = async () => {
    if (!isSupplement && !reason) return setError('Vui lòng chọn sự cố bạn gặp.');
    if (text.trim().length < 10) return setError('Vui lòng mô tả ít nhất 10 ký tự.');
    setError('');
    setSubmitting(true);
    const evidence = files.filter((f) => !f.uploading).map((f) => f.id);
    try {
      if (isSupplement) await supplementDispute(id, { note: text.trim(), evidence });
      else await openDispute(id, { reason: reason!, description: text.trim(), evidence });
      void queryClient.invalidateQueries({ queryKey: ['bookings', id] });
      alert(
        isSupplement ? 'Đã gửi bổ sung' : 'Đã gửi báo cáo sự cố',
        'Tiền của đơn được giữ lại cho tới khi StayReco phân xử. Bạn sẽ nhận thông báo khi có kết quả.',
        [{ text: 'Về chi tiết đơn', onPress: () => router.back() }],
      );
    } catch (err) {
      setError(apiErrorMessage(err, 'Không gửi được. Vui lòng thử lại.'));
    } finally {
      setSubmitting(false);
    }
  };

  const uploading = files.some((f) => f.uploading);
  return (
    <KeyboardAvoidingView className="flex-1 bg-surface" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScreenHeader title={isSupplement ? 'Bổ sung bằng chứng' : 'Báo sự cố'} />
      <ScrollView contentContainerClassName="gap-4 p-4" contentContainerStyle={{ paddingBottom: insets.bottom + 24 }} keyboardShouldPersistTaps="handled">
        {!isSupplement && (
          <View className="gap-2">
            <Text variant="label" weight="bold">
              Bạn gặp sự cố gì?
            </Text>
            {DISPUTE_REASONS.map((r) => {
              const selected = reason === r;
              return (
                <Pressable
                  key={r}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => setReason(r)}
                  className={`gap-0.5 rounded-md border p-3 ${selected ? 'border-primary bg-primary-fixed' : 'border-surface-container-high bg-surface-container-lowest'}`}
                >
                  <Text variant="small" weight="semibold">
                    {disputeReasons[r].label}
                  </Text>
                  <Text variant="caption" color={colors.onSurfaceVariant}>
                    {disputeReasons[r].hint}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}

        <View className="gap-2">
          <Text variant="label" weight="bold">
            {isSupplement ? 'Thông tin bổ sung' : 'Mô tả chuyện đã xảy ra'}
          </Text>
          <TextInput
            multiline
            value={text}
            onChangeText={setText}
            maxLength={DISPUTE_LIMITS.textMax}
            placeholder="Thời gian, người bạn đã gặp, khách sạn đã nói gì…"
            placeholderTextColor={colors.outline}
            className="min-h-[120px] rounded-md border border-surface-container-high bg-surface-container-lowest p-3 font-be-regular text-sm text-on-surface"
            style={{ textAlignVertical: 'top' }}
          />
        </View>

        <View className="gap-2">
          <Text variant="label" weight="bold">
            Ảnh bằng chứng (không bắt buộc, tối đa {DISPUTE_LIMITS.evidencePerSubmission})
          </Text>
          <Text variant="caption" color={colors.onSurfaceVariant}>
            Ảnh chụp tin nhắn, hoá đơn, biển hiệu khách sạn… giúp StayReco phân xử nhanh hơn.
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {files.map((f, i) => (
              <View key={f.id} className="h-16 flex-row items-center gap-1.5 rounded-md bg-surface-container-low px-3">
                <Icon name="image" size={18} color={colors.primary} />
                <Text variant="caption">{f.uploading ? 'Đang tải…' : `Ảnh ${i + 1}`}</Text>
                {!f.uploading && (
                  <Pressable accessibilityLabel={`Bỏ ảnh ${i + 1}`} hitSlop={8} onPress={() => setFiles((x) => x.filter((y) => y.id !== f.id))}>
                    <Icon name="close" size={16} color={colors.outline} />
                  </Pressable>
                )}
              </View>
            ))}
            {files.length < DISPUTE_LIMITS.evidencePerSubmission && (
              <Pressable accessibilityRole="button" onPress={() => void addPhoto()} className="h-16 flex-row items-center gap-1.5 rounded-md border border-dashed border-outline-variant px-3">
                <Icon name="add" size={18} color={colors.primary} />
                <Text variant="caption" color={colors.primary}>
                  Thêm ảnh
                </Text>
              </Pressable>
            )}
          </View>
        </View>

        {!!error && (
          <Text variant="small" color={colors.error}>
            {error}
          </Text>
        )}
        <Button label={isSupplement ? 'Gửi bổ sung' : 'Gửi báo cáo'} leadingIcon="send" disabled={submitting || uploading} onPress={() => void submit()} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
