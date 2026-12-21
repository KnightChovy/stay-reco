import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { CompleteOnboardingInput, Onboarding, OnboardingHotelsQuery, TravelParty, Voucher } from '@stayreco/shared';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { BudgetRange, usePriceBounds } from '@/features/recommendations/BudgetRange';
import { DestinationPicker, MatchSummary, PartyPicker } from '@/features/recommendations/PreferenceParts';
import { AMENITIES, PREF_KEYS, toggle } from '@/features/recommendations/preference-options';
import { EMPTY_FORM, MAX_CITIES, partyStyles, useBudgetMatches, useCitiesWithoutStyle, useOnboardingHotels, type PreferenceForm } from '@/features/recommendations/preference-model';
import { ProfileStep } from '@/features/recommendations/ProfileStep';
import { destinationsQuery } from '@/features/stays/HomeSearch';
import { images } from '@/lib/mock-data';
import { formatVnd } from '@/lib/stay';
import { apiErrorMessage } from '@/services/ApiService';
import { completeOnboarding, getOnboarding, skipOnboarding, updateMyPreferences } from '@/services/recommendations.service';

type StepKey = 'profile' | 'destinations' | 'party' | 'budget' | 'extras' | 'hotels';
const STEPS: StepKey[] = ['profile', 'destinations', 'party', 'budget', 'extras', 'hotels'];
/** Ba câu bắt buộc khoá "Tiếp tục" tới khi trả lời; bước hồ sơ có trường bắt buộc riêng. */
const REQUIRED_STEPS: StepKey[] = ['destinations', 'party', 'budget'];

const TITLES: Record<StepKey, string> = {
  profile: 'Hoàn thiện hồ sơ',
  destinations: 'Bạn muốn đi đâu?',
  party: 'Bạn hay đi với ai?',
  budget: 'Khoảng giá mỗi đêm',
  extras: 'Tiện nghi và tầm nhìn',
  hotels: 'Khách sạn hợp gu của bạn',
};
const DESCRIPTIONS: Record<StepKey, string> = {
  profile: 'Khách sạn dùng số điện thoại để liên hệ khi bạn lưu trú. Bạn sửa lại được trong Hồ sơ cá nhân.',
  destinations: 'Chọn ít nhất 1 thành phố bạn muốn đến. Trả lời đủ để nhận voucher chào mừng.',
  party: 'Chọn 1. StayReco dùng để gợi ý phòng hợp số người, đi gia đình thì ưu tiên nơi có khu vui chơi trẻ em.',
  budget: 'Kéo hai đầu hoặc nhập số để chọn khoảng giá bạn muốn trả mỗi đêm.',
  extras: 'Tuỳ chọn: chọn thêm để gợi ý sát hơn, hoặc bấm Tiếp tục.',
  hotels: 'Tuỳ chọn: chọn những nơi bạn thấy thích, dựa trên các câu trả lời vừa rồi.',
};

/** Các câu trả lời dùng để chọn khách sạn cho bước cuối: mọi thứ trừ chính các khách sạn. */
function toHotelsQuery(p: PreferenceForm): OnboardingHotelsQuery {
  const list = (items: string[]) => (items.length ? items : undefined);
  return {
    cities: list(p.cities),
    travelParty: (p.party || undefined) as TravelParty | undefined,
    roomAmenities: list(p.amenities),
    viewIds: list(p.views),
    budgetPerNight: p.budgetMax ? Number(p.budgetMax) : undefined,
  };
}

/** Danh sách để trống thì bỏ đi, backend giữ nguyên sở thích đã lưu. `POST /me/onboarding` chỉ nhận đầu trên khoảng giá. */
function toInput(p: PreferenceForm): CompleteOnboardingInput {
  const list = (items: string[]) => (items.length ? items : undefined);
  return {
    cities: list(p.cities),
    hotelIds: list(p.hotels),
    viewIds: list(p.views),
    travelParty: (p.party || undefined) as TravelParty | undefined,
    roomAmenities: list(p.amenities),
    budgetPerNight: p.budgetMax ? Number(p.budgetMax) : undefined,
  };
}

function PickCard({ title, subtitle, image, selected, onPress }: { title: string; subtitle: string; image: string | null; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={title}
      onPress={onPress}
      className={`w-[48%] overflow-hidden rounded-lg bg-surface-container-lowest shadow-card ${selected ? 'border-2 border-primary' : 'border-2 border-transparent'}`}
    >
      <Image source={image ?? images.anNhien} className="h-24 w-full" contentFit="cover" />
      {selected && (
        <View className="absolute right-2 top-2 h-6 w-6 items-center justify-center rounded-full bg-primary">
          <Icon name="check" size={16} color={colors.white} />
        </View>
      )}
      <View className="gap-0.5 p-2.5">
        <Text variant="small" weight="semibold" numberOfLines={2}>
          {title}
        </Text>
        <Text variant="caption" color={colors.onSurfaceVariant} numberOfLines={4}>
          {subtitle}
        </Text>
      </View>
    </Pressable>
  );
}

function WelcomeDone({ voucher }: { voucher: Voucher | null }) {
  return (
    <View className="flex-1 items-center justify-center gap-4 p-6">
      <View className="h-16 w-16 items-center justify-center rounded-full bg-secondary-fixed">
        <Icon name="featured_seasonal_and_gifts" size={32} color={colors.secondary} />
      </View>
      <Text variant="h2" center>
        Cảm ơn bạn!
      </Text>
      <Text variant="small" color={colors.onSurfaceVariant} center>
        StayReco đã lưu sở thích của bạn. Gợi ý khách sạn sẽ hợp gu hơn từ lần sau.
      </Text>
      {voucher ? (
        <View className="w-full items-center gap-1.5 rounded-lg border border-dashed border-primary bg-surface-container-lowest p-4">
          <Text variant="caption" color={colors.onSurfaceVariant}>
            Voucher chào mừng của bạn
          </Text>
          <Text variant="h2" color={colors.primary} selectable>
            {voucher.code}
          </Text>
          <Text variant="caption" color={colors.onSurfaceVariant} center>
            {voucher.discountType === 'PERCENTAGE'
              ? `Giảm ${voucher.discountValue}%${voucher.maxDiscount ? `, tối đa ${formatVnd(voucher.maxDiscount)}` : ''}`
              : `Giảm ${formatVnd(voucher.discountValue)}`}
            {voucher.minBookingAmount ? ` · Đơn từ ${formatVnd(voucher.minBookingAmount)}` : ''}
            {voucher.expiresAt ? ` · Hết hạn ${new Date(voucher.expiresAt).toLocaleDateString('vi-VN')}` : ''}
          </Text>
        </View>
      ) : (
        <Text variant="small" color={colors.onSurfaceVariant} center>
          Voucher chào mừng hiện chưa phát được. Bạn xem lại trong mục Voucher sau nhé.
        </Text>
      )}
      <View className="w-full gap-2">
        <Button label="Xem gợi ý cho bạn" leadingIcon="auto_awesome" onPress={() => router.replace('/recommendations')} />
        <Button label="Về trang chủ" variant="secondary" onPress={() => router.replace('/')} />
      </View>
    </View>
  );
}

/**
 * Hồ sơ và sở thích lần đầu đăng nhập, cùng câu hỏi với /account/preferences như OnboardingDialog của web: hồ sơ
 * (`ProfileStep`, lưu ngay bằng `PATCH /me/profile`), rồi mỗi câu bắt buộc một bước, khoá "Tiếp tục" tới khi trả lời:
 * điểm đến, đi với ai, khoảng giá (kèm số khách sạn phù hợp). Sau đó tiện nghi và tầm nhìn, cuối cùng là khách sạn hợp
 * với các câu trả lời (`GET /me/onboarding/hotels`), cả hai tuỳ chọn. Đổi câu trả lời trước thì bỏ các khách sạn đã chọn.
 * Hoàn tất nhận voucher chào mừng. Khách mới (`NEW`) có "Bỏ qua" (`POST /me/onboarding/skip`); mở lại từ trang Sở thích
 * thì "Để sau" chỉ đóng lại.
 */
export default function OnboardingScreen() {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['onboarding'], queryFn: getOnboarding });
  const places = useQuery(destinationsQuery).data ?? [];
  const bounds = usePriceBounds();
  const [stepIndex, setStepIndex] = useState(0);
  const [picks, setPicks] = useState<PreferenceForm>(EMPTY_FORM);
  const [voucher, setVoucher] = useState<Voucher | null | undefined>(undefined);
  const step = STEPS[Math.min(stepIndex, STEPS.length - 1)];
  const isLast = stepIndex >= STEPS.length - 1;
  const matches = useBudgetMatches(picks, step === 'budget');
  const missingStyle = useCitiesWithoutStyle(picks);
  const suggestions = useOnboardingHotels(toHotelsQuery(picks), step === 'hotels');

  const refresh = (onboarding: Onboarding) => {
    queryClient.setQueryData(['onboarding'], onboarding);
    void queryClient.invalidateQueries({ queryKey: ['recommendations'] });
    void queryClient.invalidateQueries({ queryKey: ['preferences'] });
    void queryClient.invalidateQueries({ queryKey: ['vouchers'] });
  };
  const complete = useMutation({ mutationFn: () => completeOnboarding(toInput(picks)) });
  // Đầu dưới khoảng giá: key tự do mà endpoint onboarding không nhận, lưu ngay sau. Lỗi không làm hỏng onboarding.
  const saveMin = useMutation({ mutationFn: (min: string) => updateMyPreferences({ [PREF_KEYS.budgetMin]: min }) });
  const skip = useMutation({
    mutationFn: skipOnboarding,
    onSuccess: (result) => {
      queryClient.setQueryData(['onboarding'], result);
      router.replace('/');
    },
  });
  const busy = complete.isPending || saveMin.isPending || skip.isPending;
  const finish = () =>
    complete.mutate(undefined, {
      onSuccess: (result) => {
        const show = () => {
          refresh(result);
          setVoucher(result.voucher);
        };
        if (!picks.budgetMin) return show();
        saveMin.mutate(picks.budgetMin, { onSettled: show });
      },
    });

  const onboarding = query.data;
  if (voucher !== undefined) return <WelcomeDone voucher={voucher} />;
  if (query.isError) {
    return (
      <View className="flex-1 items-center justify-center gap-3 p-6" style={{ paddingTop: insets.top }}>
        <Text variant="small" color={colors.onSurfaceVariant} center>
          Không tải được câu hỏi. Vui lòng kiểm tra kết nối.
        </Text>
        <Button label="Thử lại" variant="secondary" size="sm" onPress={() => void query.refetch()} />
      </View>
    );
  }
  if (!onboarding) {
    return (
      <View className="flex-1 items-center justify-center">
        <Text variant="small" color={colors.onSurfaceVariant}>
          Đang tải…
        </Text>
      </View>
    );
  }
  if (onboarding.status === 'COMPLETED') return <WelcomeDone voucher={onboarding.voucher} />;

  const views = onboarding.options?.views ?? [];
  const required = onboarding.status === 'NEW';
  const stepRequired = step === 'profile' || REQUIRED_STEPS.includes(step);
  const blocker =
    step === 'destinations' && !picks.cities.length
      ? 'Chọn ít nhất 1 điểm đến để tiếp tục'
      : step === 'party' && !picks.party
        ? 'Chọn bạn hay đi với ai để tiếp tục'
        : step === 'budget' && !picks.budgetMax
          ? 'Chọn khoảng giá để tiếp tục'
          : null;
  const edit = (next: (prev: PreferenceForm) => PreferenceForm) => {
    complete.reset();
    setPicks(next);
  };
  /** Đổi câu trả lời ở bước trước: các khách sạn đã chọn được gợi ý cho câu trả lời cũ, nên bỏ đi. */
  const answer = (next: (prev: PreferenceForm) => PreferenceForm) => edit((p) => ({ ...next(p), hotels: [] }));
  const leave = () => {
    if (busy) return;
    if (required) skip.mutate();
    else router.back();
  };
  const error = complete.error ?? skip.error;

  return (
    <View className="flex-1 bg-surface" style={{ paddingTop: insets.top }}>
      <View className="gap-1 border-b border-surface-container-high px-4 pb-3 pt-3">
        <View className="mb-2 flex-row gap-1">
          {STEPS.map((key, i) => (
            <View key={key} className={`h-1.5 flex-1 rounded-full ${i <= stepIndex ? 'bg-primary' : 'bg-surface-container-high'}`} />
          ))}
        </View>
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center gap-2">
            <Text variant="caption" weight="semibold" color={colors.primary}>
              Bước {stepIndex + 1}/{STEPS.length}
            </Text>
            {/* Chỉ đánh dấu bước tuỳ chọn; bước còn lại không cần nhãn. */}
            {!stepRequired && (
              <View className="rounded-full bg-surface-container-high px-2 py-0.5">
                <Text variant="caption" weight="semibold" color={colors.onSurfaceVariant}>
                  Tuỳ chọn
                </Text>
              </View>
            )}
          </View>
          <Pressable accessibilityRole="button" onPress={leave} disabled={busy} hitSlop={8}>
            <Text variant="small" weight="semibold" color={colors.onSurfaceVariant}>
              {required ? 'Bỏ qua' : 'Để sau'}
            </Text>
          </Pressable>
        </View>
        <Text variant="h2">{TITLES[step]}</Text>
        <Text variant="small" color={colors.onSurfaceVariant}>
          {DESCRIPTIONS[step]}
        </Text>
      </View>

      {step === 'profile' ? (
        <ProfileStep bottomInset={insets.bottom} onDone={() => setStepIndex(1)} />
      ) : (
        <>
          <ScrollView contentContainerClassName="gap-4 p-4 pb-8" showsVerticalScrollIndicator={false} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
            {step === 'destinations' && (
              <DestinationPicker
                value={picks.cities}
                onChange={(cities) => answer((p) => ({ ...p, cities }))}
                places={places}
                max={MAX_CITIES}
                missingStyle={missingStyle}
                styles={partyStyles(picks.party)}
              />
            )}
            {step === 'party' && <PartyPicker value={picks.party} onChange={(party) => answer((p) => ({ ...p, party }))} />}
            {step === 'budget' && (
              <>
                <BudgetRange min={picks.budgetMin} max={picks.budgetMax} onChange={(budgetMin, budgetMax) => answer((p) => ({ ...p, budgetMin, budgetMax }))} />
                <MatchSummary
                  matches={matches}
                  onWidenMax={(v) => answer((p) => ({ ...p, budgetMax: String(Math.ceil(v / 10_000) * 10_000) }))}
                  onWidenMin={(v) => {
                    const bottom = Math.floor(v / 10_000) * 10_000;
                    answer((p) => ({ ...p, budgetMin: bottom <= bounds.min ? '' : String(bottom) }));
                  }}
                  onChangeStyle={() => setStepIndex(STEPS.indexOf('party'))}
                  missingStyle={missingStyle}
                  styles={partyStyles(picks.party)}
                  onRemoveCity={(city) => answer((p) => ({ ...p, cities: p.cities.filter((c) => c !== city) }))}
                />
              </>
            )}
            {step === 'extras' && (
              <>
                <Text variant="label" weight="semibold">
                  Tiện nghi ưu tiên
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {AMENITIES.map((a) => (
                    <Chip
                      key={a.id}
                      label={a.label}
                      tone={picks.amenities.includes(a.id) ? 'selected' : 'outline'}
                      onPress={() => answer((p) => ({ ...p, amenities: toggle(p.amenities, a.id) }))}
                    />
                  ))}
                </View>
                {views.length > 0 && (
                  <>
                    <Text variant="label" weight="semibold">
                      Tầm nhìn yêu thích
                    </Text>
                    <View className="flex-row flex-wrap gap-2">
                      {views.map((v) => (
                        <Chip
                          key={v.id}
                          label={v.name}
                          tone={picks.views.includes(v.id) ? 'selected' : 'outline'}
                          onPress={() => answer((p) => ({ ...p, views: toggle(p.views, v.id) }))}
                        />
                      ))}
                    </View>
                  </>
                )}
              </>
            )}
            {step === 'hotels' &&
              (suggestions.isPending ? (
                <Text variant="small" color={colors.onSurfaceVariant} center>
                  Đang tìm khách sạn hợp gu…
                </Text>
              ) : suggestions.isError ? (
                <View className="items-center gap-2">
                  <Text variant="small" color={colors.onSurfaceVariant} center>
                    {apiErrorMessage(suggestions.error, 'Không tải được khách sạn. Vui lòng thử lại.')}
                  </Text>
                  <Button label="Thử lại" variant="secondary" size="sm" onPress={() => void suggestions.refetch()} />
                </View>
              ) : !suggestions.data.length ? (
                <Text variant="small" color={colors.onSurfaceVariant} center>
                  Chưa có khách sạn nào ở điểm đến bạn chọn hợp với gu này. Bạn có thể hoàn tất luôn, hoặc quay lại đổi điểm đến hay tiện ích.
                </Text>
              ) : (
                <View className="flex-row flex-wrap justify-between gap-y-3">
                  {suggestions.data.map((h) => (
                    <PickCard
                      key={h.id}
                      title={h.name}
                      subtitle={[
                        `${h.city}${h.rating != null ? ` · ★ ${h.rating.toFixed(1)}` : ''}`,
                        h.pricePerNightFrom != null ? `Từ ${formatVnd(h.pricePerNightFrom)}/đêm${h.overBudget ? ' · trên ngân sách' : ''}` : null,
                        h.matches.length ? `Hợp: ${h.matches.join(' · ')}` : null,
                      ]
                        .filter(Boolean)
                        .join('\n')}
                      image={h.imageUrl}
                      selected={picks.hotels.includes(h.id)}
                      onPress={() => edit((p) => ({ ...p, hotels: toggle(p.hotels, h.id) }))}
                    />
                  ))}
                </View>
              ))}
          </ScrollView>

          <View className="gap-2 border-t border-surface-container-high bg-surface-container-lowest p-4" style={{ paddingBottom: Math.max(insets.bottom, 12) + 4 }}>
            {error && (
              <Text variant="small" color={colors.error}>
                {apiErrorMessage(error, 'Không lưu được lựa chọn. Vui lòng thử lại.')}
              </Text>
            )}
            {(blocker || !stepRequired) && (
              <Text variant="caption" color={colors.onSurfaceVariant} center>
                {blocker ?? 'Tuỳ chọn'}
              </Text>
            )}
            <View className="flex-row gap-2">
              <Button label="Quay lại" variant="secondary" className="flex-1" disabled={busy} onPress={() => setStepIndex(stepIndex - 1)} />
              {isLast ? (
                <Button label={busy ? 'Đang lưu…' : 'Hoàn tất & nhận voucher'} leadingIcon="featured_seasonal_and_gifts" className="flex-1" disabled={busy} onPress={finish} />
              ) : (
                <Button label="Tiếp tục" icon="arrow_forward" className="flex-1" disabled={busy || blocker !== null} onPress={() => setStepIndex(stepIndex + 1)} />
              )}
            </View>
          </View>
        </>
      )}
    </View>
  );
}
