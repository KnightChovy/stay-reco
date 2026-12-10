import { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ScreenHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { CopyLine } from '@/features/booking/CopyLine';
import { PriceLine } from '@/features/booking/PriceLine';
import { formatVnd } from '@/lib/stay';
import { apiErrorMessage } from '@/services/ApiService';
import { createWalletTopUp, getMyWallet } from '@/services/rewards.service';

const MIN = 10_000;
const MAX = 50_000_000;
/** Không có nút "Tôi đã chuyển": hỏi lại số dư mỗi 4 giây cho tới khi tăng (dừng khi rời màn hình). */
const POLL_MS = 4000;

const NOTICE = 'Tiền nạp vào ví chỉ dùng để thanh toán đơn đặt phòng trên StayReco và không rút được về tài khoản ngân hàng.';

function validate(raw: string) {
  const digits = raw.replace(/[.,\s]/g, '');
  if (!digits) return 'Vui lòng nhập số tiền.';
  const value = Number(digits);
  if (!/^\d+$/.test(digits) || !Number.isInteger(value) || value < MIN || value > MAX) {
    return `Số tiền phải là số nguyên từ ${formatVnd(MIN)} đến ${formatVnd(MAX)}.`;
  }
  return '';
}

export default function WalletTopUpScreen() {
  const queryClient = useQueryClient();
  const [raw, setRaw] = useState('');
  const [error, setError] = useState('');
  const [received, setReceived] = useState<number | null>(null);
  const baseline = useRef<number | null>(null);
  const topUp = useMutation({ mutationFn: createWalletTopUp });
  const info = topUp.data;
  const waiting = !!info && received === null;
  const wallet = useQuery({ queryKey: ['wallet'], queryFn: getMyWallet, refetchInterval: waiting ? POLL_MS : false });
  const balance = wallet.data?.balanceAvailable;

  useEffect(() => {
    if (!waiting || balance === undefined) return;
    if (baseline.current === null) {
      baseline.current = balance;
    } else if (balance > baseline.current) {
      setReceived(balance - baseline.current);
      void queryClient.invalidateQueries({ queryKey: ['wallet'] });
    }
  }, [waiting, balance, queryClient]);

  const submit = () => {
    const message = validate(raw);
    setError(message);
    if (message) return;
    // Số dư trước khi chuyển: tăng lên so với mốc này nghĩa là tiền đã về.
    baseline.current = balance ?? null;
    topUp.mutate(Number(raw.replace(/[.,\s]/g, '')));
  };

  return (
    <View className="flex-1 bg-surface">
      <ScreenHeader title="Nạp tiền vào ví" />
      <ScrollView contentContainerClassName="gap-4 p-4 pb-8" keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {received !== null ? (
          <View className="items-center gap-3 rounded-lg bg-surface-container-lowest p-6 shadow-card">
            <Icon name="check_circle" size={48} color={colors.tertiary} />
            <Text variant="h3" center>
              Đã nạp {formatVnd(received)} vào ví
            </Text>
            <Text variant="small" color={colors.onSurfaceVariant} center>
              Số dư hiện tại: {formatVnd(balance ?? 0)}
            </Text>
            <Button label="Xong" onPress={() => router.back()} />
          </View>
        ) : (
          <>
            <View className="flex-row gap-2.5 rounded-md bg-[#fff0d9] p-3.5">
              <Icon name="warning" size={18} color="#7a4600" />
              <Text variant="caption" color="#7a4600" className="flex-1">
                {NOTICE}
              </Text>
            </View>

            {info ? (
              <View className="gap-3 rounded-lg bg-surface-container-lowest p-4 shadow-card">
                <Image source={info.qrImageUrl} className="h-60 w-60 self-center rounded-lg bg-surface-container-lowest p-3 shadow-card" contentFit="contain" accessibilityLabel="Mã VietQR nạp ví" />
                <PriceLine label="Ngân hàng" value={info.bankName} />
                <CopyLine label="Số tài khoản" value={info.accountNumber} />
                <PriceLine label="Chủ tài khoản" value={info.accountName} />
                <View className="rounded-md bg-surface-container-low p-3">
                  <CopyLine label="Nội dung (ghi chính xác)" value={info.transferContent} strong />
                </View>
                <Text variant="caption" weight="semibold" color="#7a4600">
                  Nhập đúng nội dung để tiền vào đúng ví.
                </Text>
                <Text variant="caption" color={colors.onSurfaceVariant}>
                  Đang chờ tiền về ví… Bạn không cần bấm gì thêm; màn hình tự cập nhật khi nhận được tiền.
                </Text>
              </View>
            ) : (
              <View className="gap-3 rounded-lg bg-surface-container-lowest p-4 shadow-card">
                <Input
                  label="Số tiền nạp (₫)"
                  value={raw}
                  onChangeText={(v) => {
                    setRaw(v.replace(/[^\d.,\s]/g, ''));
                    if (error) setError('');
                  }}
                  keyboardType="number-pad"
                  placeholder="500000"
                  returnKeyType="done"
                  onSubmitEditing={submit}
                />
                <Text variant="caption" color={error ? colors.error : colors.onSurfaceVariant}>
                  {error || `Số nguyên từ ${formatVnd(MIN)} đến ${formatVnd(MAX)}.`}
                </Text>
                {topUp.isError && (
                  <Text variant="small" color={colors.error}>
                    {apiErrorMessage(topUp.error, 'Không tạo được mã nạp tiền. Vui lòng thử lại.')}
                  </Text>
                )}
                <Button label={topUp.isPending ? 'Đang tạo mã...' : 'Tiếp tục'} disabled={topUp.isPending} onPress={submit} />
              </View>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}
