import { useRef, useState } from 'react';
import { Alert, ScrollView, View, type ScrollViewInstance } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ScreenHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { BudgetRange, usePriceBounds } from '@/features/recommendations/BudgetRange';
import { DestinationPicker, LikedHotelsPicker, MatchSummary, PartyPicker, PreferenceSection } from '@/features/recommendations/PreferenceParts';
import { AMENITIES, PARTIES, toggle } from '@/features/recommendations/preference-options';
import {
  ANSWER_LABELS,
  MAX_CITIES,
  clearPayload,
  isEmptyForm,
  missingAnswers,
  partyStyles,
  sameForm,
  toForm,
  toPayload,
  useBudgetMatches,
  useCitiesWithoutStyle,
  useViewOptions,
  type PreferenceForm,
} from '@/features/recommendations/preference-model';
import { destinationsQuery } from '@/features/stays/HomeSearch';
import { usePullRefresh } from '@/components/ui/pull-refresh';
import { apiErrorMessage } from '@/services/ApiService';
import { getMyPreferences, getOnboarding, updateMyPreferences } from '@/services/recommendations.service';

const count = (n: number) => (n > 0 ? `Đã chọn ${n}` : null);
const missingText = (f: PreferenceForm) => missingAnswers(f).map((a) => ANSWER_LABELS[a]).join(', ');

function useSavePreferences() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateMyPreferences,
    onSuccess: (prefs) => {
      queryClient.setQueryData(['preferences'], prefs);
      void queryClient.invalidateQueries({ queryKey: ['recommendations'] });
    },
  });
}

function PreferencesForm({ initial, justSaved, onSaved }: { initial: PreferenceForm; justSaved: boolean; onSaved: (v: boolean) => void }) {
  const [form, setForm] = useState(initial);
  const save = useSavePreferences();
  const places = useQuery(destinationsQuery).data ?? [];
  const bounds = usePriceBounds();
  const views = useViewOptions();
  const matches = useBudgetMatches(form);
  const missingStyle = useCitiesWithoutStyle(form);
  const scroll = useRef<ScrollViewInstance>(null);
  const stylesY = useRef(0);
  const refresh = usePullRefresh();

  const dirty = !sameForm(form, initial);
  const missing = missingAnswers(form);
  const empty = isEmptyForm(form);
  // Đủ ba câu bắt buộc, hoặc không có gì (giống "Xoá hết sở thích").
  const canSave = missing.length === 0 || empty;
  const edit = (next: (prev: PreferenceForm) => PreferenceForm) => {
    save.reset();
    onSaved(false);
    setForm(next);
  };
  const toStyles = () => scroll.current?.scrollTo({ y: stylesY.current, animated: true });

  return (
    <>
      <ScrollView
        ref={scroll}
        refreshControl={refresh}
        contentContainerClassName="gap-4 p-4 pb-10"
        showsVerticalScrollIndicator={false}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <StoredNotices initial={initial} />
        {justSaved && !dirty && (
          <View className="gap-2 rounded-lg bg-tertiary-fixed p-3.5">
            <Text variant="small" weight="semibold" color={colors.tertiary}>
              Đã lưu. Gợi ý cho bạn đã được cập nhật theo sở thích mới.
            </Text>
            <Button label="Xem gợi ý cho bạn" leadingIcon="auto_awesome" variant="secondary" size="sm" onPress={() => router.push('/recommendations')} />
          </View>
        )}

        <PreferenceSection
          step={1}
          icon="location_on"
          title="Điểm đến hay đi"
          hint={`Chọn thành phố có khách sạn trên StayReco, tối đa ${MAX_CITIES} nơi. Nơi gắn sao được ưu tiên nhất.`}
          required
          status={form.cities.length ? `${form.cities.length}/${MAX_CITIES} nơi` : null}
        >
          <DestinationPicker
            value={form.cities}
            onChange={(cities) => edit((p) => ({ ...p, cities }))}
            places={places}
            max={Math.max(MAX_CITIES, initial.cities.length)}
            missingStyle={missingStyle}
            styles={partyStyles(form.party)}
          />
        </PreferenceSection>

        <View onLayout={(e) => (stylesY.current = e.nativeEvent.layout.y)}>
          <PreferenceSection
            step={2}
            icon="group"
            title="Bạn hay đi với ai?"
            hint="Chọn kiểu đi bạn hay có nhất. Mục đích từng chuyến bạn chọn lúc tìm kiếm."
            required
            status={PARTIES.find((pt) => pt.id === form.party)?.title ?? null}
          >
            <PartyPicker value={form.party} onChange={(party) => edit((p) => ({ ...p, party }))} />
          </PreferenceSection>
        </View>

        <PreferenceSection
          step={3}
          icon="payments"
          title="Ngân sách mỗi đêm"
          hint="Kéo hai đầu hoặc nhập số. Khách sạn lệch khoảng giá một chút vẫn được gợi ý nhưng xếp sau."
          required
          status={form.budgetMax ? 'Đã chọn' : null}
        >
          <BudgetRange min={form.budgetMin} max={form.budgetMax} onChange={(budgetMin, budgetMax) => edit((p) => ({ ...p, budgetMin, budgetMax }))} />
          <MatchSummary
            matches={matches}
            onWidenMax={(v) => edit((p) => ({ ...p, budgetMax: String(Math.ceil(v / 10_000) * 10_000) }))}
            onWidenMin={(v) => {
              const bottom = Math.floor(v / 10_000) * 10_000;
              edit((p) => ({ ...p, budgetMin: bottom <= bounds.min ? '' : String(bottom) }));
            }}
            onChangeStyle={toStyles}
            missingStyle={missingStyle}
            styles={partyStyles(form.party)}
            onRemoveCity={(city) => edit((p) => ({ ...p, cities: p.cities.filter((c) => c !== city) }))}
          />
        </PreferenceSection>

        <View className="gap-1 pt-2">
          <Text variant="h3">Để gợi ý sát hơn</Text>
          <Text variant="small" color={colors.onSurfaceVariant}>
            Không bắt buộc. Chọn thêm nếu bạn có yêu cầu riêng.
          </Text>
        </View>

        <PreferenceSection icon="auto_awesome" title="Tiện nghi ưu tiên" hint="Khách sạn có những tiện nghi này được xếp lên trước." status={count(form.amenities.length)}>
          <View className="flex-row flex-wrap gap-2">
            {AMENITIES.map((a) => (
              <Chip
                key={a.id}
                label={a.label}
                tone={form.amenities.includes(a.id) ? 'selected' : 'outline'}
                onPress={() => edit((p) => ({ ...p, amenities: toggle(p.amenities, a.id) }))}
              />
            ))}
          </View>
        </PreferenceSection>

        <PreferenceSection icon="visibility" title="Tầm nhìn yêu thích" hint="Phòng có tầm nhìn bạn thích được xếp lên trước." status={count(form.views.length)}>
          {views.isLoading ? (
            <Text variant="small" color={colors.onSurfaceVariant}>
              Đang tải tầm nhìn…
            </Text>
          ) : views.items.length ? (
            <View className="flex-row flex-wrap gap-2">
              {views.items.map((v) => (
                <Chip
                  key={v.id}
                  label={v.label}
                  tone={form.views.includes(v.id) ? 'selected' : 'outline'}
                  onPress={() => edit((p) => ({ ...p, views: toggle(p.views, v.id) }))}
                />
              ))}
            </View>
          ) : (
            <Text variant="small" color={colors.onSurfaceVariant}>
              Chưa có tầm nhìn nào để chọn.
            </Text>
          )}
        </PreferenceSection>

        <PreferenceSection
          icon="apartment"
          title="Khách sạn yêu thích"
          hint="Những nơi bạn thấy thích. Gợi ý sẽ tìm các khách sạn giống vậy."
          status={count(form.hotels.length)}
        >
          <LikedHotelsPicker value={form.hotels} onChange={(hotels) => edit((p) => ({ ...p, hotels }))} answers={form} />
        </PreferenceSection>

        {save.isError && (
          <Text variant="small" color={colors.error}>
            {apiErrorMessage(save.error, 'Không lưu được sở thích. Vui lòng thử lại.')}
          </Text>
        )}
        {!isEmptyForm(initial) && <ClearAllButton />}
      </ScrollView>

      {/* Thanh lưu đi theo màn hình khi có thay đổi, như web dưới màn hình hẹp. */}
      {dirty && (
        <View className="gap-2 border-t border-surface-container-high bg-surface-container-lowest px-4 pb-6 pt-3">
          <Text variant="caption" weight={canSave ? 'regular' : 'semibold'} color={canSave ? colors.onSurfaceVariant : colors.secondary}>
            {canSave ? (empty ? 'Bạn đã bỏ hết lựa chọn. Lưu sẽ xoá toàn bộ sở thích.' : 'Bạn có thay đổi chưa lưu.') : `Còn thiếu: ${missingText(form)}. Chọn đủ 3 mục bắt buộc để lưu.`}
          </Text>
          <View className="flex-row gap-2">
            <Button label="Huỷ thay đổi" variant="ghost" disabled={save.isPending} onPress={() => setForm(initial)} />
            <Button
              label={save.isPending ? 'Đang lưu…' : canSave ? 'Lưu sở thích' : `Còn thiếu ${missing.length} mục`}
              leadingIcon="save"
              className="flex-1"
              disabled={!canSave || save.isPending}
              onPress={() => save.mutate(toPayload(form), { onSuccess: () => onSaved(true) })}
            />
          </View>
        </View>
      )}
    </>
  );
}

/** Lời mời onboarding (chưa hoàn tất) và lời nhắc cho tài khoản lưu trước khi có 3 câu bắt buộc. */
function StoredNotices({ initial }: { initial: PreferenceForm }) {
  const onboarding = useQuery({ queryKey: ['onboarding'], queryFn: getOnboarding });
  const storedMissing = missingAnswers(initial);
  return (
    <>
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
      {!isEmptyForm(initial) && storedMissing.length > 0 && (
        <View className="flex-row gap-2 rounded-lg bg-secondary-fixed p-3.5">
          <Icon name="warning" size={18} color={colors.secondary} />
          <Text variant="small" color={colors.secondary} className="flex-1">
            <Text variant="small" weight="semibold" color={colors.secondary}>
              Hoàn thiện sở thích để gợi ý chính xác hơn.
            </Text>{' '}
            Còn thiếu: {missingText(initial)}. Gợi ý hiện tại vẫn dùng những gì bạn đã chọn.
          </Text>
        </View>
      )}
    </>
  );
}

/** "Xoá hết sở thích" (có xác nhận): xoá mọi key của màn này, như khi bỏ qua. */
function ClearAllButton() {
  const save = useSavePreferences();
  const confirm = () =>
    Alert.alert(
      'Xoá toàn bộ sở thích du lịch?',
      'Điểm đến, người đi cùng, khoảng giá, tiện nghi, tầm nhìn và khách sạn yêu thích sẽ bị xoá. Gợi ý sẽ dựa trên những khách giống bạn, như khi bỏ qua.',
      [
        { text: 'Giữ lại', style: 'cancel' },
        {
          text: 'Xoá hết',
          style: 'destructive',
          onPress: () => save.mutate(clearPayload(), { onError: (e) => Alert.alert('Không xoá được', apiErrorMessage(e, 'Vui lòng thử lại.')) }),
        },
      ],
    );
  return <Button label={save.isPending ? 'Đang xoá…' : 'Xoá hết sở thích'} leadingIcon="delete" variant="ghost" disabled={save.isPending} onPress={confirm} />;
}

/** Sở thích du lịch (`GET`/`PUT /me/preferences`), giống /account/preferences của web. */
export default function PreferencesScreen() {
  const prefs = useQuery({ queryKey: ['preferences'], queryFn: getMyPreferences });
  // Giữ ở đây: lưu xong dữ liệu đổi nên form dựng lại, thông báo "Đã lưu" vẫn còn.
  const [justSaved, setJustSaved] = useState(false);

  return (
    <View className="flex-1 bg-surface">
      <ScreenHeader title="Sở thích du lịch" />
      {prefs.isError ? (
        <View className="items-center gap-3 p-4 py-10">
          <Text variant="small" color={colors.onSurfaceVariant} center>
            Không tải được sở thích. Vui lòng kiểm tra kết nối.
          </Text>
          <Button label="Thử lại" leadingIcon="refresh" variant="secondary" size="sm" onPress={() => void prefs.refetch()} />
        </View>
      ) : !prefs.data ? (
        <Text variant="small" color={colors.onSurfaceVariant} center className="p-4">
          Đang tải...
        </Text>
      ) : (
        // Dựng lại theo dữ liệu đã lưu: hoàn tất onboarding hay xoá hết thì form bắt đầu lại từ giá trị mới.
        <PreferencesForm key={JSON.stringify(prefs.data)} initial={toForm(prefs.data)} justSaved={justSaved} onSaved={setJustSaved} />
      )}
    </View>
  );
}
