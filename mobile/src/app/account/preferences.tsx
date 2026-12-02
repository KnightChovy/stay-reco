import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ScreenHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { Slider } from '@expo/ui/community/slider';
import { formatVnd } from '@/lib/stay';
import { AMENITIES, BUDGET_MAX, BUDGET_MIN, BUDGET_STEP, PREF_KEYS, STYLES, splitList, toggle } from '@/features/recommendations/preference-options';
import { apiErrorMessage } from '@/services/ApiService';
import { getMyPreferences, getOnboarding, updateMyPreferences, type PreferenceMap } from '@/services/recommendations.service';

type Form = { styles: string[]; amenities: string[]; cities: string[]; budget: string };

const MAX_CITIES = 5;

const toForm = (p: PreferenceMap): Form => {
  const cities = splitList(p[PREF_KEYS.cities]);
  return {
    styles: splitList(p[PREF_KEYS.styles]),
    amenities: splitList(p[PREF_KEYS.amenities]),
    cities: cities.length ? cities : p[PREF_KEYS.city] ? [p[PREF_KEYS.city]] : [],
    budget: p[PREF_KEYS.budget] ?? '',
  };
};

/**
 * Giá trị rỗng gửi `null` để xoá key thay vì lưu chuỗi rỗng. Recommender đọc `preferredCities` trước, nên chỉ sửa
 * `favouriteCity` sẽ bị bỏ qua sau onboarding: lưu cả danh sách, thành phố đầu cũng là `favouriteCity` (như web).
 */
const toPayload = (f: Form): Record<string, string | null> => ({
  [PREF_KEYS.styles]: f.styles.length ? f.styles.join(',') : null,
  [PREF_KEYS.amenities]: f.amenities.length ? f.amenities.join(',') : null,
  [PREF_KEYS.cities]: f.cities.length ? f.cities.join(',') : null,
  [PREF_KEYS.city]: f.cities[0] ?? null,
  [PREF_KEYS.budget]: f.budget || null,
});

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

function PreferencesForm({ initial }: { initial: Form }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(initial);
  const [cityInput, setCityInput] = useState('');
  const save = useMutation({
    mutationFn: () => updateMyPreferences(toPayload(form)),
    onSuccess: (prefs) => {
      queryClient.setQueryData(['preferences'], prefs);
      void queryClient.invalidateQueries({ queryKey: ['recommendations'] });
    },
  });
  const dirty =
    !sameList(form.styles, initial.styles) ||
    !sameList(form.amenities, initial.amenities) ||
    form.cities.join(',') !== initial.cities.join(',') ||
    form.budget !== initial.budget;
  const edit = (next: Form) => {
    save.reset();
    setForm(next);
  };
  const addCity = () => {
    // Dấu phẩy là ký tự ngăn cách trong chuỗi lưu nên bỏ đi.
    const city = cityInput.replace(/,/g, ' ').trim();
    setCityInput('');
    if (!city || form.cities.length >= MAX_CITIES || form.cities.some((c) => c.toLowerCase() === city.toLowerCase())) return;
    edit({ ...form, cities: [...form.cities, city] });
  };

  return (
    <>
      <View className="gap-3 rounded-lg bg-surface-container-lowest p-4 shadow-card">
        <Text variant="h3">Phong cách du lịch</Text>
        {STYLES.map((st) => {
          const on = form.styles.includes(st.id);
          return (
            <Pressable
              key={st.id}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              onPress={() => edit({ ...form, styles: toggle(form.styles, st.id) })}
              className={`flex-row items-center gap-3 rounded-md border p-3 ${on ? 'border-primary bg-primary-fixed' : 'border-outline-variant'}`}
            >
              <Icon name={st.icon} size={20} color={on ? colors.primary : colors.onSurfaceVariant} />
              <View className="flex-1">
                <Text variant="small" weight="semibold">
                  {st.title}
                </Text>
                <Text variant="caption" color={colors.onSurfaceVariant}>
                  {st.desc}
                </Text>
              </View>
              <Icon name={on ? 'check_circle' : 'radio_button_unchecked'} size={20} color={on ? colors.primary : colors.outline} />
            </Pressable>
          );
        })}
      </View>
      <View className="gap-3 rounded-lg bg-surface-container-lowest p-4 shadow-card">
        <Text variant="h3">Tiện nghi mong muốn</Text>
        <View className="flex-row flex-wrap gap-2">
          {AMENITIES.map((a) => (
            <Chip key={a.id} label={a.label} tone={form.amenities.includes(a.id) ? 'selected' : 'outline'} onPress={() => edit({ ...form, amenities: toggle(form.amenities, a.id) })} />
          ))}
        </View>
      </View>
      <View className="gap-3 rounded-lg bg-surface-container-lowest p-4 shadow-card">
        <Text variant="label" weight="semibold">
          Thành phố muốn đến (tối đa {MAX_CITIES})
        </Text>
        {form.cities.length > 0 && (
          <View className="flex-row flex-wrap gap-2">
            {form.cities.map((c) => (
              <Chip key={c} label={c} icon="close" tone="selected" accessibilityHint={`Bỏ ${c}`} onPress={() => edit({ ...form, cities: form.cities.filter((x) => x !== c) })} />
            ))}
          </View>
        )}
        {form.cities.length < MAX_CITIES && (
          <View className="flex-row items-end gap-2">
            <View className="flex-1">
              <Input value={cityInput} onChangeText={setCityInput} onSubmitEditing={addCity} returnKeyType="done" maxLength={100} placeholder="Ví dụ: Đà Nẵng" accessibilityLabel="Thêm thành phố" />
            </View>
            <Button label="Thêm" variant="secondary" style={{ minHeight: 52 }} disabled={!cityInput.trim()} onPress={addCity} />
          </View>
        )}
        <Text variant="label" weight="semibold">
          Ngân sách mỗi đêm
        </Text>
        <View className="flex-row items-center justify-between gap-2">
          <Text variant="label" weight="bold" color={colors.primary}>
            {form.budget ? `Dưới ${formatVnd(Number(form.budget))} / đêm` : 'Không giới hạn'}
          </Text>
          <Chip label="Không giới hạn" tone={form.budget ? 'outline' : 'selected'} onPress={() => edit({ ...form, budget: '' })} />
        </View>
        {/* Backend lưu một mức tối đa (budgetPerNight): kéo để chọn, bước 1 triệu. */}
        <Slider
          value={form.budget ? Math.min(Number(form.budget), BUDGET_MAX) : BUDGET_MAX}
          minimumValue={BUDGET_MIN}
          maximumValue={BUDGET_MAX}
          step={BUDGET_STEP}
          minimumTrackTintColor={colors.primary}
          onValueChange={(v) => edit({ ...form, budget: String(Math.round(v / BUDGET_STEP) * BUDGET_STEP) })}
        />
        <View className="flex-row justify-between">
          <Text variant="caption" color={colors.onSurfaceVariant}>
            {formatVnd(BUDGET_MIN)}
          </Text>
          <Text variant="caption" color={colors.onSurfaceVariant}>
            {formatVnd(BUDGET_MAX)}
          </Text>
        </View>
      </View>
      {save.isError && (
        <Text variant="small" color={colors.error}>
          {apiErrorMessage(save.error, 'Không lưu được sở thích. Vui lòng thử lại.')}
        </Text>
      )}
      {save.isSuccess && !dirty && (
        <View className="gap-2 rounded-lg bg-secondary-fixed p-3.5">
          <Text variant="small" weight="semibold" color={colors.secondary}>
            Đã lưu. Gợi ý cho bạn sẽ theo sở thích mới.
          </Text>
          <Button label="Xem gợi ý cho bạn" leadingIcon="auto_awesome" variant="secondary" size="sm" onPress={() => router.push('/recommendations')} />
        </View>
      )}
      <Button label={save.isPending ? 'Đang lưu…' : 'Lưu sở thích'} leadingIcon="save" size="lg" disabled={!dirty || save.isPending} onPress={() => save.mutate()} />
    </>
  );
}

/** Sở thích du lịch (`GET`/`PUT /me/preferences`), recommender phase 5 đọc các key này. */
export default function PreferencesScreen() {
  const prefs = useQuery({ queryKey: ['preferences'], queryFn: getMyPreferences });
  const onboarding = useQuery({ queryKey: ['onboarding'], queryFn: getOnboarding });

  return (
    <View className="flex-1 bg-surface">
      <ScreenHeader title="Sở thích du lịch" />
      <ScrollView contentContainerClassName="gap-4 p-4 pb-10" showsVerticalScrollIndicator={false} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled">
        {onboarding.data && onboarding.data.status !== 'COMPLETED' && (
          <View className="gap-2 rounded-lg border border-primary-fixed bg-surface-container-low p-4">
            <View className="flex-row items-center gap-2">
              <Icon name="featured_seasonal_and_gifts" size={22} color={colors.primary} />
              <Text variant="label" weight="bold">
                Nhận voucher chào mừng
              </Text>
            </View>
            <Text variant="small" color={colors.onSurfaceVariant}>
              Trả lời vài câu về chuyến đi bạn thích (khoảng 1 phút) để nhận mã giảm giá cho lần đặt phòng tới.
            </Text>
            <Button label="Bắt đầu" size="sm" className="self-start" onPress={() => router.push('/onboarding')} />
          </View>
        )}
        {prefs.isError ? (
          <View className="items-center gap-3 py-6">
            <Text variant="small" color={colors.onSurfaceVariant} center>
              Không tải được sở thích. Vui lòng kiểm tra kết nối.
            </Text>
            <Button label="Thử lại" leadingIcon="refresh" variant="secondary" size="sm" onPress={() => void prefs.refetch()} />
          </View>
        ) : !prefs.data ? (
          <Text variant="small" color={colors.onSurfaceVariant} center>
            Đang tải...
          </Text>
        ) : (
          // Không đặt key theo dữ liệu: lưu xong form remount thì mất thông báo "Đã lưu".
          <PreferencesForm initial={toForm(prefs.data)} />
        )}
      </ScrollView>
    </View>
  );
}
