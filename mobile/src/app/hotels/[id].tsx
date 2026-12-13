import { useState } from 'react';
import { Linking, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { RoomTypeListing } from '@stayreco/shared';
import { HotelMap } from '@/components/common/HotelMap';
import { ScreenHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Icon, type IconName } from '@/components/ui/icon';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, radius } from '@/constants/theme';
import { HotelReviews } from '@/features/reviews/HotelReviews';
import { StayFields, useBookingLimits } from '@/features/stays/HomeSearch';
import { DiscountedPrice, HotelPromotions, HotelVouchers, PickedTotal, useHotelCampaigns } from '@/features/stays/HotelOffers';
import { autoDiscount, type AutoCampaign } from '@/lib/discount';
import { getRatingSummary } from '@/services/reviews.service';
import { images } from '@/lib/mock-data';
import { bookingItemsParam, formatVnd, nightsBetween, stayFromParams, type BookingItem } from '@/lib/stay';
import { hotelListingQuery } from '@/services/stays.service';
import { usePullRefresh } from '@/components/ui/pull-refresh';

function Meta({ icon, label }: { icon: IconName; label: string }) {
  return (
    <View className="flex-row items-center gap-1">
      <Icon name={icon} size={16} color={colors.onSurfaceVariant} />
      <Text variant="small" color={colors.onSurfaceVariant}>
        {label}
      </Text>
    </View>
  );
}

/** Giữ đúng bố cục trang (ảnh, tên, địa chỉ, ngày, tiện ích, hạng phòng, thanh đặt) trong lúc chờ API. */
function HotelDetailSkeleton({ bottomInset }: { bottomInset: number }) {
  return (
    <>
      <ScrollView contentContainerClassName="pb-8" scrollEnabled={false}>
        <Skeleton height={280} radius={0} />
        <View className="mx-4 mt-5 gap-2.5">
          <Skeleton width={130} height={28} radius={radius.full} />
          <Skeleton width="80%" height={30} />
          <Skeleton width="60%" />
          <Skeleton />
          <Skeleton width="90%" />
        </View>
        <View className="mx-4 mt-5 flex-row items-center gap-3 rounded-lg bg-surface-container-low p-4">
          <Skeleton width={22} height={22} />
          <View className="flex-1 gap-1.5">
            <Skeleton width="65%" height={16} />
            <Skeleton width="85%" height={12} />
          </View>
        </View>
        <View className="mx-4 mt-5 gap-2.5">
          <Skeleton width={90} height={20} />
          <View className="flex-row flex-wrap gap-2">
            {[96, 110, 84, 120, 100].map((w, i) => (
              <Skeleton key={i} width={w} height={30} radius={radius.full} />
            ))}
          </View>
        </View>
        <View className="mx-4 mt-5 gap-2.5">
          <Skeleton width={110} height={20} />
          <View className="overflow-hidden rounded-lg bg-surface-container-lowest shadow-card">
            <Skeleton height={180} radius={0} />
            <View className="gap-3 p-4">
              <Skeleton width="55%" height={20} />
              <Skeleton width="75%" />
              <Skeleton height={44} radius={radius.md} />
            </View>
          </View>
        </View>
      </ScrollView>
      <View className="flex-row items-center gap-3 border-t border-surface-container-high bg-surface-container-lowest px-4 pt-3 shadow-floating" style={{ paddingBottom: bottomInset + 12 }}>
        <View className="flex-1 gap-1.5">
          <Skeleton width="60%" height={20} />
          <Skeleton width="75%" height={12} />
        </View>
        <Skeleton width={130} height={48} radius={radius.md} />
      </View>
    </>
  );
}

const bookable = ({ offer }: RoomTypeListing) => !!offer && offer.available > 0 && offer.fitsGuests;

/**
 * Các phòng đã chọn cho một đơn (nhiều hạng, docs/design/booking-items.md) và lý do chưa đặt được: backend cần ít nhất
 * 1 khách mỗi phòng và không quá sức chứa các phòng. Nút + đã giữ trong giới hạn số phòng / số hạng đang áp dụng và số phòng còn trống.
 */
function summarizePicks(picks: Record<string, number>, roomTypes: RoomTypeListing[], guests: number) {
  const lines = roomTypes.filter((r) => r.offer && (picks[r.roomType.id] ?? 0) > 0).map((r) => ({ room: r, rooms: picks[r.roomType.id] }));
  const rooms = lines.reduce((n, l) => n + l.rooms, 0);
  const total = lines.reduce((n, l) => n + l.room.offer!.perRoomTotal * l.rooms, 0);
  const capacity = lines.reduce((n, l) => n + l.room.roomType.maxOccupancy * l.rooms, 0);
  const short = lines.find((l) => l.rooms > l.room.offer!.available);
  const problem = short
    ? `${short.room.roomType.name} chỉ còn ${short.room.offer!.available} phòng cho ngày này.`
    : rooms > 0 && guests < rooms
      ? `Mỗi phòng cần ít nhất 1 khách: ${rooms} phòng cho ${guests} khách. Tăng số khách hoặc bớt phòng.`
      : rooms > 0 && guests > capacity
        ? `${rooms} phòng chỉ đủ cho ${capacity} khách, bạn có ${guests} khách.`
        : null;
  return { lines, rooms, total, problem, items: lines.map((l) => ({ roomTypeId: l.room.roomType.id, rooms: l.rooms })) };
}

function Stepper({ name, value, canAdd, onChange }: { name: string; value: number; canAdd: boolean; onChange: (v: number) => void }) {
  const btn = (icon: IconName, label: string, disabled: boolean, next: number) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => onChange(next)}
      className={`h-11 w-11 items-center justify-center rounded-md border border-primary ${disabled ? 'opacity-40' : ''}`}
    >
      <Icon name={icon} size={20} color={colors.primary} />
    </Pressable>
  );
  return (
    <View className="flex-row items-center gap-3">
      {btn('remove', `Bớt một phòng ${name}`, value === 0, value - 1)}
      <Text variant="h3" weight="bold" style={{ minWidth: 24, textAlign: 'center' }} accessibilityLiveRegion="polite">
        {value}
      </Text>
      {btn('add', `Thêm một phòng ${name}`, !canAdd, value + 1)}
    </View>
  );
}

function RoomCard({
  room,
  nights,
  picked,
  canAdd,
  onPick,
  onDetail,
  campaigns,
}: {
  room: RoomTypeListing;
  campaigns?: readonly AutoCampaign[];
  nights: number;
  picked: number;
  canAdd: boolean;
  onPick: (rooms: number) => void;
  onDetail: () => void;
}) {
  const { roomType, offer } = room;
  // Khuyến mãi tự áp dụng tính trên tiền phòng cả kỳ ở, như web; giá mỗi đêm chia đều.
  const off = offer ? autoDiscount(offer.perRoomTotal, campaigns) : 0;
  const beds = roomType.beds.map((b) => `${b.quantity} ${b.name}`).join(', ');
  return (
    <View className="overflow-hidden rounded-lg bg-surface-container-lowest shadow-card">
      <Image source={roomType.images[0]?.url ?? images.roomDeluxe} className="h-[180px] w-full" contentFit="cover" />
      {offer && offer.available > 0 && offer.available <= 3 && (
        <View className="absolute left-3 top-3 rounded-sm bg-primary-container px-2.5 py-1">
          <Text variant="caption" weight="semibold" color={colors.white}>
            Chỉ còn {offer.available} phòng
          </Text>
        </View>
      )}
      <View className="gap-3 p-4">
        <Text variant="h3">{roomType.name}</Text>
        <View className="flex-row flex-wrap gap-x-4 gap-y-1.5">
          <Meta icon="square_foot" label={`${roomType.areaSqm} m²`} />
          {!!beds && <Meta icon="king_bed" label={beds} />}
          <Meta icon="group" label={`Tối đa ${roomType.maxOccupancy} khách`} />
        </View>
        {!!roomType.description && (
          <Text variant="caption" color={colors.onSurfaceVariant} numberOfLines={2}>
            {roomType.description}
          </Text>
        )}
        <Button label="Xem chi tiết phòng" variant="ghost" size="sm" onPress={onDetail} />
        {offer && (
          <View className={`gap-2.5 rounded-md bg-surface-container-low p-3 ${picked > 0 ? 'border border-primary' : ''}`}>
            <View className="flex-row items-center justify-between gap-2">
              <View className="flex-1">
                <Text variant="caption" color={colors.onSurfaceVariant}>
                  {offer.freeCancellationUntil
                    ? `Miễn phí hủy trước ${new Date(offer.freeCancellationUntil).toLocaleDateString('vi-VN')}`
                    : `Phí hủy ${offer.cancellationFeePercent}%`}
                </Text>
                <Text variant="caption" color={colors.onSurfaceVariant}>
                  {nights} đêm, 1 phòng: {formatVnd(offer.perRoomTotal - off)}
                </Text>
              </View>
              <View className="items-end">
                <DiscountedPrice before={offer.perRoomTotal / nights} discount={off / nights} />
                <Text variant="caption" color={colors.onSurfaceVariant}>
                  / đêm
                </Text>
              </View>
            </View>
            {/* Ghép được nhiều hạng nên chỉ hết phòng mới chặn; số khách so với tổng các phòng đã chọn (summarizePicks). */}
            {offer.available > 0 ? (
              <View className="flex-row items-center justify-between gap-2">
                <View>
                  <Text variant="small" weight="semibold">
                    Số phòng
                  </Text>
                  <Text variant="caption" color={offer.available <= 3 ? colors.error : colors.onSurfaceVariant}>
                    Còn {offer.available} phòng trống
                  </Text>
                </View>
                <Stepper name={roomType.name} value={picked} canAdd={picked < offer.available && canAdd} onChange={onPick} />
              </View>
            ) : (
              <Button label="Hết phòng" variant="muted" disabled />
            )}
          </View>
        )}
      </View>
    </View>
  );
}

export default function HotelDetailScreen() {
  const refresh = usePullRefresh();
  const params = useLocalSearchParams<{ id: string }>();
  const stay = stayFromParams(params);
  const nights = nightsBetween(stay.checkIn, stay.checkOut);
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Cùng key với HotelReviews nên chỉ gọi một lần.
  const rating = useQuery({ queryKey: ['reviews', params.id, 'summary'], queryFn: () => getRatingSummary(params.id), enabled: !!params.id });
  const [page, setPage] = useState(0);
  // Đổi ngày/khách thì giữ trang đang xem (cuộn, ảnh, phòng đã chọn) trong lúc tải giá mới, không về màn tải.
  const { data, isPending, isError, refetch, isPlaceholderData } = useQuery({
    ...hotelListingQuery(params.id, stay),
    placeholderData: (previous, prevQuery) => (prevQuery?.queryKey[2] === params.id ? previous : undefined),
  });
  const [picks, setPicks] = useState<Record<string, number>>({});
  const campaigns = useHotelCampaigns(params.id).data;
  const limits = useBookingLimits();

  // Một hạng (nút "Đặt ngay") hoặc mọi hạng đã chọn: cùng một đơn, thanh toán một lần.
  // Giá đang hiện là của kỳ ở cũ khi đang tải lại: chờ giá mới rồi mới cho đặt.
  const book = (items: BookingItem[]) =>
    !isPlaceholderData &&
    router.push({
      pathname: '/booking',
      params: { ...stay, rooms: items.reduce((n, i) => n + i.rooms, 0), hotelId: params.id, items: bookingItemsParam(items) },
    });

  if (!data) {
    return (
      <View className="flex-1 bg-surface">
        <ScreenHeader title="Chi Tiết Nơi Lưu Trú" />
        {isPending ? (
          <HotelDetailSkeleton bottomInset={insets.bottom} />
        ) : (
          <View className="flex-1 items-center justify-center gap-2.5 p-6">
            {isError && (
              <>
                <Text variant="small" color={colors.onSurfaceVariant} center>
                  Không tải được khách sạn này. Có thể khách sạn đã ngừng nhận khách.
                </Text>
                <Button label="Thử lại" leadingIcon="refresh" variant="secondary" size="sm" onPress={() => refetch()} />
              </>
            )}
          </View>
        )}
      </View>
    );
  }

  const { hotel, roomTypes } = data;
  const gallery = hotel.images.length ? hotel.images.map((i) => i.url) : [images.detail1];
  const cheapest = roomTypes.filter(bookable).sort((a, b) => a.offer!.total - b.offer!.total)[0];
  const picked = summarizePicks(picks, roomTypes, stay.guests);
  const canAddType = (id: string) =>
    picked.rooms < limits.maxRooms && ((picks[id] ?? 0) > 0 || picked.lines.length < limits.maxItems);

  return (
    <View className="flex-1 bg-surface">
      <ScreenHeader title="Chi Tiết Nơi Lưu Trú" />
      <ScrollView refreshControl={refresh} contentContainerClassName="pb-8" showsVerticalScrollIndicator={false} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled">
        <View>
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
          >
            {gallery.map((uri) => (
              <Image key={uri} source={uri} style={{ width, height: 280 }} contentFit="cover" />
            ))}
          </ScrollView>
          <View className="absolute bottom-3.5 left-4 flex-row gap-1.5">
            {gallery.map((uri, i) => (
              <View key={uri} className={`rounded-full ${i === page ? '-mt-px h-2 w-2 bg-white' : 'h-1.5 w-1.5 bg-white/60'}`} />
            ))}
          </View>
          <View className="absolute bottom-3 right-4 flex-row items-center gap-1 rounded-full bg-black/[0.55] px-2.5 py-1">
            <Icon name="photo_library" size={14} color={colors.white} />
            <Text variant="caption" weight="medium" color={colors.white}>
              {page + 1}/{gallery.length} ảnh
            </Text>
          </View>
        </View>

        <View className="mx-4 mt-5 gap-2.5">
          {hotel.starRating != null && (
            <Chip label={`Khách sạn ${hotel.starRating} sao`} icon="hotel_class" tone="secondary" className="self-start" />
          )}
          <Text variant="h1">{hotel.name}</Text>
          {!!rating.data?.count && (
            <View className="flex-row items-center gap-1.5">
              <Icon name="star" size={16} color={colors.secondary} />
              <Text variant="small" weight="semibold">
                {rating.data.average.toFixed(1)}
              </Text>
              <Text variant="small" color={colors.onSurfaceVariant}>
                · {rating.data.count} đánh giá
              </Text>
            </View>
          )}
          <View className="flex-row flex-wrap items-center gap-1.5">
            <Icon name="location_on" size={16} color={colors.secondary} />
            <Text variant="small" color={colors.onSurfaceVariant} className="flex-1">
              {hotel.address}, {hotel.city}
            </Text>
          </View>
          {!!hotel.description && (
            <Text variant="small" color={colors.onSurfaceVariant}>
              {hotel.description}
            </Text>
          )}
        </View>

        {hotel.latitude != null && hotel.longitude != null && (
          <View className="mx-4 mt-5">
            <HotelMap lat={hotel.latitude} lng={hotel.longitude} label={hotel.name} />
          </View>
        )}

        <View className="mx-4 mt-5 gap-2 rounded-lg bg-surface-container-lowest p-3 shadow-card">
          <Text variant="label" weight="bold">
            Kỳ nghỉ của bạn
          </Text>
          {/* Đổi ngày/khách ngay trên trang: ghi vào route params nên giá và phòng trống tải lại theo kỳ ở mới. */}
          <StayFields
            stay={stay}
            withRooms={false}
            onChange={(next) => router.setParams({ checkIn: next.checkIn, checkOut: next.checkOut, guests: String(next.guests) })}
          />
          {isPlaceholderData && (
            <Text variant="caption" color={colors.onSurfaceVariant}>
              Đang cập nhật giá và phòng trống…
            </Text>
          )}
        </View>

        {hotel.amenities.length > 0 && (
          <View className="mx-4 mt-5 gap-2.5">
            <Text variant="h3">Tiện ích</Text>
            <View className="flex-row flex-wrap gap-2">
              {hotel.amenities.map((a) => (
                <Chip key={a.id} label={a.name} icon="check_circle" tone="neutral" />
              ))}
            </View>
          </View>
        )}

        <HotelPromotions hotelId={hotel.id} />
        <HotelVouchers hotelId={hotel.id} />

        <View className="mx-4 mt-5 gap-2.5">
          <View className="flex-row items-center justify-between gap-2">
            <Text variant="h3">Hạng phòng</Text>
            <Text variant="small" color={colors.onSurfaceVariant}>
              {roomTypes.length} lựa chọn
            </Text>
          </View>
          {roomTypes.map((room) => (
            <RoomCard
              key={room.roomType.id}
              room={room}
              campaigns={campaigns}
              nights={nights}
              picked={picks[room.roomType.id] ?? 0}
              canAdd={canAddType(room.roomType.id)}
              onPick={(rooms) => setPicks((current) => ({ ...current, [room.roomType.id]: rooms }))}
              onDetail={() => router.push({ pathname: '/hotels/room', params: { ...stay, hotelId: params.id, roomTypeId: room.roomType.id } })}
            />
          ))}
        </View>

        <HotelReviews hotelId={hotel.id} />

        {hotel.addOns.length > 0 && (
          <View className="mx-4 mt-5 gap-2.5 rounded-lg bg-surface-container-lowest p-4 shadow-card">
            <Text variant="h3">Dịch vụ thêm</Text>
            <Text variant="caption" color={colors.onSurfaceVariant}>
              Đặt trước khi đặt phòng (trả cùng tiền phòng, hoàn đủ nếu huỷ), hoặc gọi tại khách sạn và trả khi trả phòng.
            </Text>
            {hotel.addOns.map((a) => (
              <View key={a.id} className="flex-row items-start justify-between gap-3">
                <View className="flex-1">
                  <Text variant="small" weight="semibold">
                    {a.name}
                  </Text>
                  {!!a.description && (
                    <Text variant="caption" color={colors.onSurfaceVariant}>
                      {a.description}
                    </Text>
                  )}
                  <Text variant="caption" color={a.prebookable ? colors.tertiary : colors.onSurfaceVariant}>
                    {a.prebookable ? 'Chọn khi đặt phòng' : 'Gọi tại khách sạn, trả khi trả phòng'}
                  </Text>
                </View>
                <Text variant="small" weight="semibold">
                  {formatVnd(a.price)}
                </Text>
              </View>
            ))}
          </View>
        )}

        <View className="mx-4 mt-5 gap-2.5 rounded-lg bg-surface-container-low p-4">
          <Text variant="h3">Chính sách lưu trú</Text>
          {!!hotel.checkInTime && <PolicyLine label="Nhận phòng" text={`Từ ${hotel.checkInTime}`} />}
          {!!hotel.checkOutTime && <PolicyLine label="Trả phòng" text={`Trước ${hotel.checkOutTime}`} />}
          <PolicyLine
            label="Huỷ phòng"
            text={
              hotel.cancellationPolicy.freeCancellationDays != null
                ? `Miễn phí huỷ đến ${hotel.cancellationPolicy.freeCancellationDays} ngày trước ngày nhận phòng; sau đó phí huỷ ${hotel.cancellationPolicy.feePercent}% tiền phòng.`
                : `Không huỷ miễn phí. Phí huỷ ${hotel.cancellationPolicy.feePercent}% tiền phòng.`
            }
          />
          {hotel.lateCheckoutPolicy && (
            <PolicyLine
              label="Trả phòng muộn"
              text={`Miễn phí ${hotel.lateCheckoutPolicy.graceMinutes} phút sau giờ trả phòng. Sau đó đến ${hotel.lateCheckoutPolicy.cutoffTime} tính ${hotel.lateCheckoutPolicy.beforeCutoffPercent}% giá đêm cuối, từ ${hotel.lateCheckoutPolicy.cutoffTime} tính ${hotel.lateCheckoutPolicy.afterCutoffPercent}%. Trả tại khách sạn.`}
            />
          )}
          {Object.values(hotel.policies).map((text) => (
            <Text key={text} variant="small" color={colors.onSurfaceVariant}>
              • {text}
            </Text>
          ))}
          {!!hotel.website && (
            <Button label="Website khách sạn" leadingIcon="open_in_new" variant="ghost" size="sm" onPress={() => void Linking.openURL(hotel.website!)} />
          )}
        </View>
      </ScrollView>

      {picked.rooms > 0 ? (
        <View className="gap-2 border-t border-surface-container-high bg-surface-container-lowest px-4 pt-3 shadow-floating" style={{ paddingBottom: insets.bottom + 12 }}>
          {picked.lines.map((l) => (
            <View key={l.room.roomType.id} className="flex-row justify-between gap-2">
              <Text variant="small" numberOfLines={1} className="flex-1">
                {l.rooms} × {l.room.roomType.name}
              </Text>
              <Text variant="small" weight="semibold">
                {formatVnd(l.room.offer!.perRoomTotal * l.rooms)}
              </Text>
            </View>
          ))}
          {!!picked.problem && (
            <Text variant="caption" color={colors.error}>
              {picked.problem}
            </Text>
          )}
          <View className="flex-row items-center gap-3">
            <PickedTotal
              hotelId={hotel.id}
              items={picked.items}
              checkIn={stay.checkIn}
              checkOut={stay.checkOut}
              total={picked.total}
              campaigns={campaigns}
              caption={`${picked.rooms} phòng · ${picked.lines.length} hạng · ${nights} đêm · đã gồm thuế & phí`}
            />
            <Button
              label={`Đặt ${picked.rooms} phòng`}
              icon="arrow_forward"
              size="sm"
              style={{ minHeight: 48 }}
              disabled={!!picked.problem}
              onPress={() => book(picked.items)}
            />
          </View>
        </View>
      ) : cheapest && (
        <View className="flex-row items-center gap-3 border-t border-surface-container-high bg-surface-container-lowest px-4 pt-3 shadow-floating" style={{ paddingBottom: insets.bottom + 12 }}>
          <View className="flex-1">
            <View className="flex-row items-center gap-1.5 self-start">
              <Text variant="h3" weight="bold" color={colors.primary}>
                Từ
              </Text>
              <DiscountedPrice before={cheapest.offer!.total} discount={autoDiscount(cheapest.offer!.total, campaigns)} size="h3" />
            </View>
            <Text variant="caption" color={colors.onSurfaceVariant} numberOfLines={1}>
              Tổng {nights} đêm · đã gồm thuế & phí
            </Text>
          </View>
          <Button label="Đặt ngay" icon="arrow_forward" size="sm" style={{ minHeight: 48 }} onPress={() => book([{ roomTypeId: cheapest.roomType.id, rooms: stay.rooms }])} />
        </View>
      )}
    </View>
  );
}

function PolicyLine({ label, text }: { label: string; text: string }) {
  return (
    <Text variant="small" color={colors.onSurfaceVariant}>
      <Text variant="small" weight="semibold">
        {label}:{' '}
      </Text>
      {text}
    </Text>
  );
}
