import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { DestinationCard } from '@/components/common/card/DestinationCard';
import { HotelCard } from '@/components/common/card/HotelCard';
import { AppHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Icon, type IconName } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { images } from '@/lib/mock-data';
import { dateInput, defaultStay, type Stay } from '@/lib/stay';
import { HomeSearch, destinationsQuery } from '@/features/stays/HomeSearch';
import { RecommendedHotelCard } from '@/features/recommendations/RecommendedHotelCard';
import { recommendationsQuery } from '@/services/recommendations.service';
import { searchHotels } from '@/services/stays.service';
import { useAuthStore } from '@/stores/auth.store';
import { usePullRefresh } from '@/components/ui/pull-refresh';

const quickFilters: { label: string; icon: IconName }[] = [
  { label: 'Gần biển', icon: 'waves' },
  { label: 'Có hồ bơi', icon: 'pool' },
  { label: 'Yên tĩnh', icon: 'nature_people' },
  { label: 'Bữa sáng miễn phí', icon: 'bakery_dining' },
  { label: 'View đồi núi', icon: 'landscape' },
];

const commitments: { title: string; desc: string; icon: IconName }[] = [
  { title: '100% Khảo sát thực địa', desc: 'Đội ngũ chuyên môn trải nghiệm và đánh giá từng phòng', icon: 'verified_user' },
  { title: 'Minh bạch giá trọn gói', desc: 'Giá hiển thị đã gồm thuế & phí, tuyệt đối không phụ thu ẩn', icon: 'receipt_long' },
  { title: 'Hỗ trợ 24/7 đồng hành', desc: 'Người bản địa hỗ trợ check-in và giải quyết thắc mắc tức thì', icon: 'support_agent' },
];

function SectionTitle({ title, subtitle, action }: { title: string; subtitle: string; action?: string }) {
  return (
    <View className="mb-3.5 flex-row items-end gap-2">
      <View className="flex-1">
        <Text variant="h2">{title}</Text>
        <Text variant="small" color={colors.onSurfaceVariant}>
          {subtitle}
        </Text>
      </View>
      {action && (
        <Pressable onPress={() => router.push({ pathname: '/search', params: featuredStay })} className="flex-row items-center gap-2">
          <Text variant="label" weight="semibold" color={colors.primaryContainer}>
            {action}
          </Text>
          <Icon name="chevron_right" size={18} color={colors.primaryContainer} />
        </Pressable>
      )}
    </View>
  );
}

// Khách sạn nổi bật: tìm theo điểm đến mặc định cho 2 đêm từ ngày mai.
const featuredStay: Stay = { ...defaultStay(), checkIn: dateInput(1), checkOut: dateInput(3) };

export default function HomeScreen() {
  const refresh = usePullRefresh();
  const accountId = useAuthStore((state) => state.account?.id);
  const hydrating = useAuthStore((state) => state.hydrating);
  // Ô điểm đến để trống; bấm vào thì hiện điểm đến phổ biến.
  const [stay, setStay] = useState<Stay>(() => ({ ...defaultStay(), destination: '' }));
  const personal = useAuthStore((st) => st.account?.role === 'CUSTOMER');
  // Ẩn hẳn khi chưa có gợi ý (recommender chưa chạy).
  const places = useQuery(destinationsQuery).data ?? [];
  const recommended = useQuery(recommendationsQuery({ limit: 4 }, personal)).data?.items ?? [];
  const featured = useQuery({
    enabled: !hydrating,
    queryKey: ['stays', 'search', accountId, 'featured', featuredStay],
    queryFn: () => searchHotels({ ...featuredStay, sort: 'recommended', page: 1, pageSize: 3 }),
  });

  const search = () => router.push({ pathname: '/search', params: stay });

  return (
    <View className="flex-1 bg-surface">
      <AppHeader />
      <ScrollView refreshControl={refresh} contentContainerClassName="pb-[120px]" showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View className="h-[300px] justify-end">
          <Image source={images.homeHero} className="absolute inset-0" contentFit="cover" />
          <View className="absolute inset-0 bg-[rgba(1,30,50,0.45)]" />
          <Animated.View entering={FadeInUp.duration(600).springify()} className="gap-2 p-4 pb-14">
            <View className="flex-row items-center self-start gap-1.5 rounded-full bg-white/20 px-2.5 py-1">
              <Icon name="spa" size={14} color={colors.onPrimary} />
              <Text variant="caption" weight="semibold" color={colors.onPrimary}>
                Boutique & Heritage Stays
              </Text>
            </View>
            <Text variant="hero" color={colors.white}>
              Tìm chốn nghỉ hợp gu,{'\n'}cho chuyến đi của bạn
            </Text>
            <Text variant="small" color={colors.white}>
              Trải nghiệm không gian nghỉ dưỡng tuyển chọn, đậm dấu ấn bản địa
            </Text>
          </Animated.View>
        </View>

        {/* No entering animation: iOS measured the card mid-spring, leaving the date row empty and the button outside the card. */}
        <View className="mx-4 -mt-10 gap-2 rounded-lg bg-surface-container-lowest p-3 shadow-floating">
          <HomeSearch stay={stay} onChange={setStay} onSearch={search} />
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 px-4 pt-5">
          {quickFilters.map((f, i) => (
            <Chip key={f.label} label={f.label} icon={f.icon} tone={i === 0 ? 'selected' : 'outline'} onPress={search} />
          ))}
        </ScrollView>

        <View className="mx-4 mt-7 gap-2.5 rounded-lg bg-primary-container p-[18px]">
          <View className="flex-row items-center self-start gap-1 rounded-full bg-primary-fixed px-2.5 py-1">
            <Icon name="auto_awesome" size={14} color={colors.primary} />
            <Text variant="caption" weight="bold" color={colors.primary}>
              ĐẶC QUYỀN AI
            </Text>
          </View>
          <Text variant="h3" color={colors.white}>
            Chưa biết chọn chỗ nghỉ nào?
          </Text>
          <Text variant="small" color={colors.primaryFixed}>
            Nhờ Trợ lý AI StayReco gợi ý theo sở thích, gu cá nhân & lịch trình riêng của bạn.
          </Text>
          <Button
            label="Trò chuyện ngay"
            icon="arrow_forward"
            variant="secondary"
            size="sm"
            className="self-start"
            onPress={() => router.push('/assistant')}
          />
        </View>

        {recommended.length > 0 && (
          <View className="mx-4 mt-7">
            <View className="mb-3.5 flex-row items-end gap-2">
              <View className="flex-1">
                <Text variant="h2">Gợi ý cho bạn</Text>
                <Text variant="small" color={colors.onSurfaceVariant}>
                  Chọn theo sở thích và đánh giá của khách giống bạn
                </Text>
              </View>
              <Pressable accessibilityRole="link" onPress={() => router.push('/recommendations')} className="flex-row items-center gap-2">
                <Text variant="label" weight="semibold" color={colors.primaryContainer}>
                  Tất cả
                </Text>
                <Icon name="chevron_right" size={18} color={colors.primaryContainer} />
              </Pressable>
            </View>
            <View className="gap-4">
              {recommended.map((h) => (
                <RecommendedHotelCard key={h.id} hotel={h} />
              ))}
            </View>
          </View>
        )}

        {/* Thành phố thật đang có khách sạn mở bán, nhiều nhất trước (như trang chủ web), để bấm vào luôn có kết quả. */}
        {places.length > 0 && (
          <View className="mx-4 mt-7">
            <SectionTitle title="Điểm đến yêu thích" subtitle="Những nơi đang có nhiều chỗ nghỉ nhất trên StayReco" action="Tất cả" />
            <View className="flex-row flex-wrap justify-between gap-y-3">
              {places.slice(0, 4).map((d) => (
                <View key={d.city} style={{ width: '48.5%' }}>
                  <DestinationCard name={d.city} count={d.hotelCount} image={d.coverImageUrl ?? images.daNang} />
                </View>
              ))}
            </View>
          </View>
        )}

        <View className="mx-4 mt-7">
          <SectionTitle title="Khám phá cho chuyến đi của bạn" subtitle="Bộ sưu tập nơi lưu trú có thẩm mỹ & dịch vụ tận tâm" />
          <View className="gap-5">
            {featured.isPending && <Text variant="small" color={colors.onSurfaceVariant}>Đang tải chỗ nghỉ...</Text>}
            {featured.isError && <Text variant="small" color={colors.onSurfaceVariant}>Không tải được chỗ nghỉ. Kéo lại sau nhé.</Text>}
            {featured.data?.hotels.map((h, i) => (
              <HotelCard key={h.id} hotel={h} stay={featuredStay} index={i} />
            ))}
          </View>
        </View>

        <View className="mx-4 mt-7 gap-3 rounded-lg bg-surface-container-low p-4">
          <View className="flex-row items-center gap-2">
            <Icon name="shield" size={20} color={colors.primaryContainer} />
            <Text variant="h3">Cam kết chất lượng StayReco</Text>
          </View>
          {commitments.map((c) => (
            <View key={c.title} className="flex-row gap-3 rounded-md bg-surface-container-lowest p-3">
              <View className="h-10 w-10 items-center justify-center rounded-full bg-primary-fixed">
                <Icon name={c.icon} size={20} color={colors.primaryContainer} />
              </View>
              <View className="flex-1">
                <Text variant="label" weight="semibold">
                  {c.title}
                </Text>
                <Text variant="caption" color={colors.onSurfaceVariant}>
                  {c.desc}
                </Text>
              </View>
            </View>
          ))}
        </View>

        <Text variant="caption" color={colors.onSurfaceVariant} center className="mx-4 mt-7">
          StayReco tuyển chọn các cơ sở lưu trú bản địa bền vững khắp Việt Nam.{'\n'}Chăm chút từng khoảnh khắc bình yên cho bạn.
        </Text>
      </ScrollView>
    </View>
  );
}
