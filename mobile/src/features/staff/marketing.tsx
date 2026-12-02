import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import type { ContentIdea, ContentStatus, ContentType, ScheduleStatus } from '@stayreco/shared';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { getAiBudget } from '@/services/marketing.service';
import type { Tone } from './data';
import { Card } from './ui';

/** Nhãn marketing cùng chữ với staffOps.json của web. */
export const contentStatus: Record<ContentStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Bản nháp', tone: 'neutral' },
  PENDING_APPROVAL: { label: 'Chờ chủ duyệt', tone: 'warning' },
  APPROVED: { label: 'Đã duyệt', tone: 'tertiary' },
  SCHEDULED: { label: 'Đã lên lịch', tone: 'primary' },
  PUBLISHED: { label: 'Đã đăng', tone: 'tertiary' },
  REJECTED: { label: 'Bị từ chối', tone: 'danger' },
};
export const contentType: Record<ContentType, string> = { POST: 'Bài đăng', CAPTION: 'Chú thích ảnh', PROMOTION: 'Quảng bá ưu đãi', BLOG: 'Bài blog' };
export const scheduleStatus: Record<ScheduleStatus, { label: string; tone: Tone }> = {
  SCHEDULED: { label: 'Chờ đăng', tone: 'primary' },
  PUBLISHING: { label: 'Đang đăng', tone: 'warning' },
  PUBLISHED: { label: 'Đã đăng', tone: 'tertiary' },
  FAILED: { label: 'Đăng lỗi', tone: 'danger' },
  CANCELLED: { label: 'Đã huỷ', tone: 'neutral' },
};
export const ideaKind: Record<ContentIdea['kind'], string> = { FREE_ROOMS: 'Phòng còn trống', PROMOTION: 'Khuyến mãi đang chạy', GREAT_REVIEW: 'Đánh giá tốt' };

export const dateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }) : 'Lần chạy kế tiếp';

const errorBody = (error: unknown) => (error as { response?: { data?: { code?: string; message?: string } } } | null)?.response?.data;

/**
 * Thiếu quyền MARKETING là mã `FORBIDDEN` (như isMissingMarketingPermission của web), không xét status 403: hết ngân
 * sách AI (`AI_BUDGET_EXCEEDED`) cũng trả 403.
 */
export const isForbidden = (error: unknown) => errorBody(error)?.code === 'FORBIDDEN';
export const NO_PERMISSION = 'Bạn chưa có quyền Marketing. Liên hệ chủ khách sạn để được cấp quyền.';

// Backend viết `message` bằng tiếng Anh; staff đọc câu tiếng Việt theo mã lỗi.
const messages: Record<string, string> = {
  FORBIDDEN: NO_PERMISSION,
  AI_UNAVAILABLE: 'Trình viết AI đang tạm nghỉ. Bạn vẫn có thể tự viết bài và tải ảnh lên.',
  AI_BUDGET_EXCEEDED: 'Khách sạn đã dùng hết ngân sách AI tháng này. Bạn vẫn có thể tự viết bài và tải ảnh lên.',
  AI_REFUSED: 'AI không viết nội dung này. Thử diễn đạt ý tưởng theo cách khác.',
  CONTENT_NOT_FOUND: 'Bài viết không còn tồn tại.',
  CONTENT_STATUS_CONFLICT: 'Trạng thái bài vừa thay đổi nên chưa làm được việc này. Kéo xuống để tải lại bài.',
  CONTENT_NOT_APPROVED: 'Chỉ đăng được bài chủ khách sạn đã duyệt.',
  SCHEDULE_NOT_FOUND: 'Lịch đăng không còn tồn tại.',
  SCHEDULE_STATUS_CONFLICT: 'Lịch đăng này không còn ở trạng thái cho phép (đã có lịch trên trang này, đã đăng, hoặc đã huỷ).',
  SOCIAL_ACCOUNT_NOT_FOUND: 'Trang này không còn được kết nối. Nhờ chủ khách sạn kiểm tra trên web.',
  SOCIAL_PLATFORM_UNSUPPORTED: 'Chưa đăng được lên nền tảng này.',
  VALIDATION_ERROR: 'Thông tin chưa hợp lệ. Vui lòng kiểm tra lại.',
};

/** Lỗi marketing bằng tiếng Việt; lỗi của Facebook (`SOCIAL_PUBLISH_FAILED`) giữ nguyên lời của nền tảng. */
export function marketingError(error: unknown, fallback: string) {
  const body = errorBody(error);
  if (body?.code === 'SOCIAL_PUBLISH_FAILED') return `Nền tảng từ chối: ${body.message ?? 'không rõ lý do'}`;
  return (body?.code && messages[body.code]) || fallback;
}

/** Ngân sách AI tháng này, đặt cạnh mọi nút gọi AI (như AiBudgetCard của web). */
export function AiBudgetCard({ hotelId }: { hotelId: string | undefined }) {
  const { data } = useQuery({ queryKey: ['staff', 'ai-budget', hotelId], queryFn: () => getAiBudget(hotelId!), enabled: !!hotelId });
  if (!data) return null;
  const used = data.limitUsd > 0 ? Math.min(1, data.spentUsd / data.limitUsd) : 1;
  return (
    <Card>
      <View className="flex-row items-center justify-between">
        <Text variant="small" weight="semibold">
          Ngân sách AI tháng này
        </Text>
        <Text variant="small" weight="bold" color={data.remainingUsd > 0 ? colors.primary : colors.error}>
          còn ${data.remainingUsd.toFixed(2)} / ${data.limitUsd.toFixed(2)}
        </Text>
      </View>
      <View className="h-2 overflow-hidden rounded-full bg-surface-container-high">
        <View className="h-2 rounded-full" style={{ width: `${used * 100}%`, backgroundColor: used >= 1 ? colors.error : colors.primary }} />
      </View>
    </Card>
  );
}
