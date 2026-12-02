import { useState } from 'react';
import { ActivityIndicator, TextInput, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AlertSeverity, AlertType, HotelAlert } from '@stayreco/shared';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import type { Tone } from '@/features/staff/data';
import { Card, FilterChips, StaffScreen, useStaffHotel } from '@/features/staff/ui';
import { formatVnd } from '@/lib/stay';
import { apiErrorMessage } from '@/services/ApiService';
import { getAlertSettings, getAlerts, resolveAlert, takeAlert } from '@/services/staff.service';

const typeLabel: Record<AlertType, string> = {
  BOOKING_BURST: 'Đặt phòng dồn dập',
  PAYMENT_FAILURES: 'Nhiều lần không thanh toán',
  LOW_RATING: 'Đánh giá thấp',
  NEGATIVE_BALANCE: 'Số dư âm',
};
const severity: Record<AlertSeverity, { label: string; tone: Tone }> = {
  HIGH: { label: 'Cao', tone: 'danger' },
  MEDIUM: { label: 'Trung bình', tone: 'warning' },
  LOW: { label: 'Thấp', tone: 'neutral' },
};
type Tab = 'ACTIVE' | 'RESOLVED';
const tabs: { key: Tab; label: string }[] = [
  { key: 'ACTIVE', label: 'Cần xử lý' },
  { key: 'RESOLVED', label: 'Đã đóng' },
];
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '');

/** Bằng chứng của cảnh báo bằng lời, theo loại (như Evidence của web). */
function evidenceText(alert: HotelAlert) {
  const e = alert.evidence as Record<string, unknown>;
  const codes = Array.isArray(e.bookingCodes) ? (e.bookingCodes as string[]).join(', ') : '';
  switch (alert.type) {
    case 'BOOKING_BURST':
    case 'PAYMENT_FAILURES':
      return `Khách ${String(e.customerName)}: ${Number(e.count)} đơn trong ${String(e.windowHours)} giờ${
        alert.type === 'PAYMENT_FAILURES' && typeof e.heldAmount === 'number' ? `, giữ ${formatVnd(e.heldAmount)} rồi bỏ` : ''
      }. Mã đơn: ${codes}`;
    case 'LOW_RATING':
      return `${String(e.customerName)} chấm ${String(e.rating)}★ (ngưỡng ${String(e.threshold)}★)${e.bookingCode ? `, đơn ${String(e.bookingCode)}` : ''}.${
        typeof e.comment === 'string' ? `\n“${e.comment}”` : ''
      }`;
    case 'NEGATIVE_BALANCE':
      return `Số dư có thể rút: ${formatVnd(Number(e.availableBalance))}. Thường do StayReco hoàn tiền khiếu nại sau khi tiền đã quyết toán; kiểm tra với chủ khách sạn.`;
  }
}

/**
 * Cảnh báo bất thường (như /staff/alerts của web, SRS 3.8.4): hệ thống tự phát hiện; nhân viên nhận xử lý rồi đóng kèm
 * ghi chú. Chủ khách sạn hoặc nhân viên có quyền BOOKING / CUSTOMER_CARE mới xem được.
 */
export default function StaffAlertsScreen() {
  const { hotelId } = useStaffHotel();
  const [tab, setTab] = useState<Tab>('ACTIVE');
  const alerts = useQuery({
    queryKey: ['staff', 'alerts', hotelId, tab],
    queryFn: () => getAlerts(hotelId!, { status: tab, pageSize: 50 }),
    enabled: !!hotelId,
    refetchInterval: 60_000,
  });
  const settings = useQuery({ queryKey: ['staff', 'alert-settings', hotelId], queryFn: () => getAlertSettings(hotelId!), enabled: !!hotelId });
  const forbidden = (alerts.error as { response?: { status?: number } } | null)?.response?.status === 403;

  return (
    <StaffScreen title="Cảnh báo bất thường">
      <Text variant="small" color={colors.onSurfaceVariant}>
        Hệ thống tự kiểm tra sau mỗi đơn đặt, mỗi lần giữ phòng hết hạn, mỗi đánh giá và mỗi lần hoàn tiền khiếu nại: một khách đặt từ 3 đơn trong 1 giờ, để
        3 đơn hết hạn không thanh toán trong 24 giờ, đánh giá dưới {settings.data?.ratingThreshold ?? 3}★, hoặc số dư ví âm.
      </Text>
      <FilterChips items={tabs} value={tab} onChange={setTab} />
      {alerts.isPending && !!hotelId ? (
        <ActivityIndicator color={colors.primary} />
      ) : alerts.isError ? (
        <Card>
          <Text variant="small" color={colors.error}>
            {forbidden ? 'Bạn chưa có quyền xem cảnh báo (cần quyền Đặt phòng hoặc Chăm sóc khách hàng).' : apiErrorMessage(alerts.error, 'Không tải được cảnh báo.')}
          </Text>
          {!forbidden && <Button label="Thử lại" leadingIcon="refresh" variant="secondary" onPress={() => void alerts.refetch()} />}
        </Card>
      ) : !alerts.data?.items.length ? (
        <Card>
          <Text variant="label" weight="bold" center>
            {tab === 'ACTIVE' ? 'Không có cảnh báo cần xử lý' : 'Chưa đóng cảnh báo nào'}
          </Text>
          <Text variant="small" color={colors.onSurfaceVariant} center>
            Cảnh báo mới cũng được gửi vào Thông báo.
          </Text>
        </Card>
      ) : (
        alerts.data.items.map((a) => <AlertCard key={a.id} alert={a} />)
      )}
    </StaffScreen>
  );
}

function AlertCard({ alert: a }: { alert: HotelAlert }) {
  const queryClient = useQueryClient();
  const [closing, setClosing] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const action = useMutation({
    mutationFn: (kind: 'take' | 'resolve') => (kind === 'take' ? takeAlert(a.id) : resolveAlert(a.id, note.trim())),
    onSuccess: () => {
      setClosing(false);
      void queryClient.invalidateQueries({ queryKey: ['staff'] });
    },
    onError: (e) => setError(apiErrorMessage(e, 'Không thực hiện được. Vui lòng thử lại.')),
  });
  const run = (kind: 'take' | 'resolve') => {
    setError(null);
    action.mutate(kind);
  };

  return (
    <Card>
      <View className="flex-row flex-wrap items-center gap-2">
        <Chip label={severity[a.severity].label} tone={severity[a.severity].tone} />
        <Text variant="caption" weight="semibold" color={colors.onSurfaceVariant} className="flex-1">
          {typeLabel[a.type]}
        </Text>
        <Text variant="caption" color={colors.outline}>
          {when(a.createdAt)}
        </Text>
      </View>
      <Text variant="label" weight="bold">
        {a.title}
      </Text>
      <Text variant="small" color={colors.onSurfaceVariant}>
        {evidenceText(a)}
      </Text>
      {a.status === 'IN_PROGRESS' && a.takenBy && (
        <Text variant="caption" color={colors.primary}>
          {a.takenBy.name} đang xử lý từ {when(a.takenAt)}
        </Text>
      )}
      {a.status === 'RESOLVED' ? (
        <View className="rounded-md bg-surface-container-low p-3">
          <Text variant="small">
            <Text variant="small" weight="bold">
              {a.resolvedBy?.name}
            </Text>{' '}
            đóng lúc {when(a.resolvedAt)}: {a.resolutionNote}
          </Text>
        </View>
      ) : closing ? (
        <View className="gap-2">
          <TextInput
            multiline
            maxLength={1000}
            value={note}
            onChangeText={setNote}
            placeholder="Đã kiểm tra gì, xử lý thế nào (bắt buộc)"
            placeholderTextColor={colors.outline}
            accessibilityLabel="Ghi chú xử lý"
            className="min-h-20 rounded-md bg-surface-container-low p-3 font-be-regular text-sm text-on-surface"
            style={{ textAlignVertical: 'top' }}
          />
          <View className="flex-row gap-2">
            <Button label="Huỷ" variant="ghost" size="sm" onPress={() => setClosing(false)} />
            <Button label="Đóng cảnh báo" size="sm" className="flex-1" disabled={!note.trim() || action.isPending} onPress={() => run('resolve')} />
          </View>
        </View>
      ) : (
        <View className="flex-row gap-2">
          {a.status === 'OPEN' && <Button label="Nhận xử lý" variant="secondary" size="sm" className="flex-1" disabled={action.isPending} onPress={() => run('take')} />}
          <Button label="Đóng với ghi chú" size="sm" className="flex-1" onPress={() => setClosing(true)} />
        </View>
      )}
      {!!error && (
        <Text variant="caption" color={colors.error}>
          {error}
        </Text>
      )}
    </Card>
  );
}
