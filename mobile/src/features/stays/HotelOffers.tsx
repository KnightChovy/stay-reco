import { useMemo } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useQueries, useQuery } from '@tanstack/react-query';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { autoDiscount, discountLabel, voucherValue, type AutoCampaign } from '@/lib/discount';
import { formatVnd } from '@/lib/stay';
import { getDiscountQuote, getMyVouchers, getPublicPromotions } from '@/services/rewards.service';
import { useAuthStore } from '@/stores/auth.store';

/** Khuyến mãi tự áp dụng của khách sạn và của StayReco, dùng chung cho khung Ưu đãi và giá đã giảm trên trang. */
export const useHotelCampaigns = (hotelId: string) =>
  useQuery({ queryKey: ['promotions', 'public', hotelId], queryFn: () => getPublicPromotions({ hotelId, pageSize: 6 }), staleTime: 5 * 60_000 });

const RED = colors.error;
const fmtDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('vi-VN');

/** Giá kèm giảm giá tự áp dụng như thẻ khách sạn của web: giá cũ gạch ngang, "-10%" đỏ, giá mới đậm đỏ. */
export function DiscountedPrice({ before, discount, size = 'label', suffix }: { before: number; discount: number; size?: 'label' | 'h3'; suffix?: string }) {
  if (discount <= 0) {
    return (
      <Text variant={size} weight="bold" color={colors.primary}>
        {formatVnd(before)}
        {suffix}
      </Text>
    );
  }
  return (
    <View className="items-end">
      <View className="flex-row items-center gap-1.5">
        <Text variant="caption" color={colors.outline} style={{ textDecorationLine: 'line-through' }}>
          {formatVnd(before)}
        </Text>
        <Text variant="caption" weight="semibold" color={RED}>
          {discountLabel(discount, before)}
        </Text>
      </View>
      <Text variant={size} weight="bold" color={RED}>
        {formatVnd(before - discount)}
        {suffix}
      </Text>
    </View>
  );
}

/** Khuyến mãi một đơn ở đây tự được hưởng (`GET /promotions?hotelId=`); ẩn khi không có. */
export function HotelPromotions({ hotelId }: { hotelId: string }) {
  const promotions = useHotelCampaigns(hotelId).data ?? [];
  if (promotions.length === 0) return null;
  return (
    <View className="mx-4 mt-5 gap-2.5 rounded-lg border border-error-container bg-surface-container-lowest p-4">
      <View className="flex-row items-center gap-2">
        <Icon name="sell" size={18} color={RED} />
        <Text variant="label" weight="bold" color={RED}>
          Ưu đãi đang áp dụng
        </Text>
      </View>
      {promotions.map((p) => {
        const pct = p.maxDiscountPercent != null ? Math.min(p.discountValue, p.maxDiscountPercent) : p.discountValue;
        const value =
          p.discountType === 'FIXED_AMOUNT' ? `Giảm ${formatVnd(p.discountValue)}` : p.maxDiscountPercent != null ? `Giảm đến ${pct}%` : `Giảm ${pct}%`;
        return (
          <View key={p.id} className="gap-0.5 rounded-md bg-surface-container-low p-3">
            <Text variant="label" weight="bold" color={RED}>
              {value}
            </Text>
            <Text variant="small" weight="semibold">
              {p.name}
            </Text>
            <Text variant="caption" color={colors.onSurfaceVariant}>
              {p.minBookingAmount != null ? `Đơn từ ${formatVnd(p.minBookingAmount)} · ` : ''}
              {p.validTo ? `Đến hết ${fmtDate(p.validTo)}` : 'Không giới hạn thời gian'}
            </Text>
          </View>
        );
      })}
      <Text variant="caption" color={RED}>
        Tự động trừ vào giá khi đặt, không cần nhập mã.
      </Text>
    </View>
  );
}

/** Voucher của khách dùng được ở đây: của StayReco (`hotelId` null) và của khách sạn này. Luôn hiện; chưa đăng nhập thì mời đăng nhập. */
export function HotelVouchers({ hotelId }: { hotelId: string }) {
  const isCustomer = useAuthStore((s) => s.account?.role === 'CUSTOMER');
  const q = useQuery({ queryKey: ['vouchers', 'active', 'all'], queryFn: () => getMyVouchers({ active: true, page: 1, pageSize: 100 }), enabled: isCustomer });
  const vouchers = (isCustomer ? (q.data?.vouchers ?? []) : [])
    .filter((v) => v.usable && (v.hotelId === null || v.hotelId === hotelId))
    .sort((a, b) => (a.expiresAt ?? '9999').localeCompare(b.expiresAt ?? '9999'));

  return (
    <View className="mx-4 mt-3 gap-2.5 rounded-lg border border-primary-fixed bg-surface-container-lowest p-4">
      <View className="flex-row items-center gap-2">
        <Icon name="confirmation_number" size={18} color={colors.primary} />
        <Text variant="label" weight="bold" color={colors.primary}>
          Voucher của bạn
        </Text>
      </View>
      {!isCustomer ? (
        <Text variant="small" color={colors.onSurfaceVariant}>
          <Text variant="small" weight="semibold" color={colors.primary} onPress={() => router.push('/login')} accessibilityRole="link">
            Đăng nhập
          </Text>{' '}
          để xem voucher StayReco và voucher khách sạn của bạn.
        </Text>
      ) : q.isPending ? (
        <Text variant="small" color={colors.onSurfaceVariant}>
          Đang tải voucher…
        </Text>
      ) : vouchers.length === 0 ? (
        <Text variant="small" color={colors.onSurfaceVariant}>
          Hiện tại bạn không có voucher nào dùng được ở khách sạn này.
        </Text>
      ) : (
        <>
          {vouchers.map((v) => (
            <View key={v.id} className="gap-0.5 rounded-md bg-surface-container-low p-3">
              <View className="flex-row items-center justify-between gap-2">
                <Text variant="label" weight="bold" color={colors.primary} className="flex-1">
                  {voucherValue(v)}
                </Text>
                <View className="rounded-sm bg-primary-fixed px-1.5 py-0.5">
                  <Text variant="caption" weight="semibold" color={colors.primary}>
                    {v.hotelId === null ? 'Voucher StayReco' : 'Voucher khách sạn'}
                  </Text>
                </View>
              </View>
              <Text variant="small" weight="semibold">
                {v.promotionName}
              </Text>
              <Text variant="caption" color={colors.onSurfaceVariant} selectable>
                Mã {v.code}
                {v.minBookingAmount != null ? ` · Đơn từ ${formatVnd(v.minBookingAmount)}` : ''}
                {v.expiresAt ? ` · Đến hết ${new Date(v.expiresAt).toLocaleDateString('vi-VN')}` : ''}
              </Text>
            </View>
          ))}
          <Text variant="caption" color={colors.onSurfaceVariant}>
            Chọn voucher ở bước đặt phòng; voucher trừ thêm sau ưu đãi của khách sạn.
          </Text>
        </>
      )}
    </View>
  );
}

const MAX_PRICED = 10;

/**
 * Tổng tiền các phòng đã chọn như màn đặt phòng sẽ tính (docs/api/promotions.md): khuyến mãi của khách sạn, rồi voucher
 * tốt nhất của khách trừ tiếp trên phần còn lại, mọi con số từ báo giá của backend. Người khác chỉ thấy khuyến mãi.
 */
export function PickedTotal({
  hotelId,
  items,
  checkIn,
  checkOut,
  total,
  campaigns,
  caption,
}: {
  hotelId: string;
  items: { roomTypeId: string; rooms: number }[];
  checkIn: string;
  checkOut: string;
  total: number;
  campaigns?: readonly AutoCampaign[];
  /** Dòng nhỏ dưới tổng: số phòng, số đêm. */
  caption: string;
}) {
  const isCustomer = useAuthStore((s) => s.account?.role === 'CUSTOMER');
  const itemsKey = JSON.stringify(items);
  const stay = useMemo(() => (isCustomer && itemsKey !== '[]' ? { items: JSON.parse(itemsKey) as typeof items, checkIn, checkOut } : null), [isCustomer, itemsKey, checkIn, checkOut]);
  const vouchers = useQuery({ queryKey: ['vouchers', 'active', 'all'], queryFn: () => getMyVouchers({ active: true, page: 1, pageSize: 100 }), enabled: !!stay });
  // Như màn đặt phòng: báo giá tối đa 10 mã sắp hết hạn trước, giữ 30 giây.
  const codes = (vouchers.data?.vouchers ?? [])
    .filter((v) => v.usable && (v.hotelId === null || v.hotelId === hotelId))
    .sort((a, b) => (a.expiresAt ?? '9999').localeCompare(b.expiresAt ?? '9999'))
    .slice(0, MAX_PRICED)
    .map((v) => v.code);
  const quotes = useQueries({
    queries: codes.map((code) => ({
      queryKey: ['discount-quote', itemsKey, checkIn, checkOut, code, 0, null],
      queryFn: () => getDiscountQuote({ items: stay!.items, checkIn, checkOut, code }),
      enabled: !!stay,
      retry: false,
      staleTime: 30_000,
    })),
  });
  // Mã không dùng được cho đơn này thì báo giá lỗi (VOUCHER_NOT_APPLICABLE): bỏ qua.
  const saving = (i: number) => (quotes[i]?.data?.voucher?.code?.toUpperCase() === codes[i].toUpperCase() ? quotes[i].data!.voucher!.amount : 0);
  const bestIndex = codes.reduce((best, _, i) => (saving(i) > (best < 0 ? 0 : saving(best)) ? i : best), -1);
  const quote = bestIndex >= 0 ? quotes[bestIndex].data : undefined;
  const promotion = quote?.voucher ? (quote.promotion?.amount ?? 0) : autoDiscount(total, campaigns);
  const subtotal = quote?.voucher ? quote.subtotal : total;
  const final = subtotal - promotion - (quote?.voucher?.amount ?? 0);
  return (
    <View className="flex-1 gap-0.5">
      {quote?.voucher && (
        <>
          {quote.promotion && (
            <Text variant="caption" color={colors.onSurfaceVariant} numberOfLines={1}>
              Khuyến mãi {quote.promotion.name}: <Text variant="caption" color={RED}>−{formatVnd(quote.promotion.amount)}</Text>
            </Text>
          )}
          <Text variant="caption" color={colors.onSurfaceVariant} numberOfLines={1}>
            Voucher {quote.voucher.code ?? quote.voucher.name}: <Text variant="caption" color={RED}>−{formatVnd(quote.voucher.amount)}</Text>
          </Text>
        </>
      )}
      <View className="self-start">
        <DiscountedPrice before={subtotal} discount={subtotal - final} size="h3" />
      </View>
      <Text variant="caption" color={colors.onSurfaceVariant} numberOfLines={1}>
        {caption}
      </Text>
    </View>
  );
}
