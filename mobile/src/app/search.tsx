import { useState } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HOTEL_SORTS, type FilterSuggestion, type HotelSearchQuery, type TravelStyle } from '@stayreco/shared';
import { HotelCard, HotelCardSkeleton } from '@/components/common/card/HotelCard';
import { usePagedList } from '@/lib/paged';
import { ScreenHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { alert } from '@/lib/alert';
import { formatDate, formatVnd, nightsBetween, stayFromParams, type Stay } from '@/lib/stay';
import { HomeSearch } from '@/features/stays/HomeSearch';
import { STYLES } from '@/features/recommendations/preference-options';
import { getAmenities, getFilterSuggestions, searchHotels } from '@/services/stays.service';
import { useAuthStore } from '@/stores/auth.store';
import { usePullRefresh } from '@/components/ui/pull-refresh';

type Sort = (typeof HOTEL_SORTS)[number];

const sortLabels: Record<Sort, string> = {
  recommended: 'Phù hợp',
  'price-asc': 'Giá thấp đến cao',
  'price-desc': 'Giá cao đến thấp',
  'star-desc': 'Hạng sao cao nhất',
};

const STARS = [5, 4, 3];

export default function SearchScreen() {
  const refresh = usePullRefresh();
  const accountId = useAuthStore((state) => state.account?.id);
  const isCustomer = useAuthStore((state) => state.account?.role === 'CUSTOMER');
  const hydrating = useAuthStore((state) => state.hydrating);
  const insets = useSafeAreaInsets();
  const stay = stayFromParams(useLocalSearchParams());
  const nights = nightsBetween(stay.checkIn, stay.checkOut);
  const [filterOpen, setFilterOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  // Bản nháp kỳ ở khi đang sửa; mở lại khung thì lấy lại từ kết quả đang hiện.
  const [draft, setDraft] = useState<Stay | null>(null);
  const toggleEdit = (open: boolean) => {
    setDraft(open ? stay : null);
    setEditing(open);
  };
  const [sort, setSort] = useState<Sort>('recommended');
  const [freeCancellation, setFreeCancellation] = useState(false);
  const [starRating, setStarRating] = useState<number[]>([]);
  const [amenityIds, setAmenityIds] = useState<string[]>([]);
  const [style, setStyle] = useState<TravelStyle | undefined>(undefined);
  // Giá gõ trong ô chỉ áp dụng khi rời ô hoặc bấm Done, để không gọi API sau mỗi phím.
  const [priceMinInput, setPriceMinInput] = useState('');
  const [priceMaxInput, setPriceMaxInput] = useState('');
  const [priceMin, setPriceMin] = useState('');
  const [priceMax, setPriceMax] = useState('');
  // Danh mục tiện nghi ít đổi: chỉ tải khi mở bộ lọc.
  const amenities = useQuery({ queryKey: ['stays', 'amenities'], queryFn: getAmenities, staleTime: 60 * 60_000, enabled: filterOpen || amenityIds.length > 0 });
  // Ô giá là giá mỗi đêm, còn `GET /hotels` lọc theo tổng tiền cả kỳ ở (`fromTotal`), nên nhân với số đêm.
  const toInt = (v: string) => (/^\d+$/.test(v) ? Number(v) * (nights || 1) : undefined);
  const closeFilter = () => {
    setPriceMin(priceMinInput);
    setPriceMax(priceMaxInput);
    setFilterOpen(false);
  };

  const base = {
    ...stay,
    ...(toInt(priceMin) !== undefined ? { priceMin: toInt(priceMin) } : {}),
    ...(toInt(priceMax) !== undefined ? { priceMax: toInt(priceMax) } : {}),
  };
  const query: HotelSearchQuery = {
    ...base,
    sort,
    page: 1,
    pageSize: 20,
    ...(style ? { style } : {}),
    ...(freeCancellation ? { freeCancellation: true } : {}),
    ...(starRating.length ? { starRating } : {}),
    ...(amenityIds.length ? { amenityIds } : {}),
  };
  // Hỏi gợi ý không kèm các bộ lọc mà gợi ý tự bật/tắt, để chip giữ nguyên chỗ khi khách bấm (như web).
  const suggestQuery: HotelSearchQuery = { ...base, sort: 'recommended', page: 1, pageSize: 10 };
  const suggestions = useQuery({
    enabled: !hydrating && isCustomer,
    queryKey: ['stays', 'filter-suggestions', accountId, suggestQuery],
    queryFn: () => getFilterSuggestions(suggestQuery),
    staleTime: 60_000,
    // Đổi kỳ ở hoặc giá: chip cũ đứng yên tới khi có gợi ý mới, không biến mất rồi hiện lại.
    placeholderData: keepPreviousData,
  });
  // Tải tiếp từng trang 20 kết quả khi khách bấm "Xem thêm", như phân trang của web.
  const list = usePagedList(
    ['stays', 'search', accountId, query],
    (page) => searchHotels({ ...query, page }).then((r) => ({ items: r.hotels, meta: r.meta })),
    !hydrating,
  );
  // Như trước: giữ số kết quả cũ ở tiêu đề, danh sách hiện khung chờ tới khi có kết quả của bộ lọc mới.
  const loading = (!list.items && !list.isError) || list.isPlaceholderData;
  const total = list.total;

  const toggleStar = (star: number) =>
    setStarRating((s) => (s.includes(star) ? s.filter((x) => x !== star) : [...s, star]));
  const nextSort = () => setSort((s) => HOTEL_SORTS[(HOTEL_SORTS.indexOf(s) + 1) % HOTEL_SORTS.length]);
  const toggleAmenity = (id: string) => setAmenityIds((a) => (a.includes(id) ? a.filter((x) => x !== id) : [...a, id]));
  const filterCount = (style ? 1 : 0) + starRating.length + amenityIds.length + (freeCancellation ? 1 : 0) + (priceMin || priceMax ? 1 : 0);

  const isApplied = (s: FilterSuggestion) =>
    s.kind === 'style'
      ? style === s.value
      : s.kind === 'amenity'
        ? amenityIds.includes(s.value)
        : s.kind === 'star'
          ? starRating.includes(Number(s.value))
          : freeCancellation;
  // Chỉ gợi ý, không tự áp dụng: bấm chip thì bật/tắt đúng bộ lọc đó.
  const toggleSuggestion = (s: FilterSuggestion) => {
    if (s.kind === 'style') setStyle(isApplied(s) ? undefined : (s.value as TravelStyle));
    else if (s.kind === 'amenity') toggleAmenity(s.value);
    else if (s.kind === 'star') toggleStar(Number(s.value));
    else setFreeCancellation((v) => !v);
  };
  const suggestionKey = (s: FilterSuggestion) => (s.kind === 'style' ? 'style' : s.kind === 'freeCancellation' ? 'free' : `${s.kind}-${s.value}`);

  const clearFilters = () => {
    setStyle(undefined);
    setStarRating([]);
    setAmenityIds([]);
    setPriceMin('');
    setPriceMax('');
    setPriceMinInput('');
    setPriceMaxInput('');
    setFreeCancellation(false);
  };
  // Mỗi bộ lọc đang bật kèm cách bỏ riêng nó (huỷ miễn phí đã có chip bật/tắt ở hàng trên).
  const activeFilters: { key: string; label: string; remove: () => void }[] = [
    ...(style ? [{ key: 'style', label: STYLES.find((st) => st.id === style)?.title ?? style, remove: () => setStyle(undefined) }] : []),
    ...starRating.map((star) => ({ key: `star-${star}`, label: `${star} sao`, remove: () => toggleStar(star) })),
    ...amenityIds.map((id) => ({
      key: `amenity-${id}`,
      label: amenities.data?.find((a) => a.id === id)?.name ?? 'Tiện nghi',
      remove: () => toggleAmenity(id),
    })),
    ...(priceMin
      ? [{ key: 'priceMin', label: `Từ ${formatVnd(Number(priceMin))}/đêm`, remove: () => (setPriceMin(''), setPriceMinInput('')) }]
      : []),
    ...(priceMax
      ? [{ key: 'priceMax', label: `Đến ${formatVnd(Number(priceMax))}/đêm`, remove: () => (setPriceMax(''), setPriceMaxInput('')) }]
      : []),
  ];
  const suggested = suggestions.data ?? [];
  // Bộ lọc đang bật mà đã có chip gợi ý thì chỉ hiện một lần, trên chip gợi ý.
  const shownOnChips = new Set(suggested.filter(isApplied).map(suggestionKey));
  const otherFilters = activeFilters.filter((f) => !shownOnChips.has(f.key));
  const showReason = (s: FilterSuggestion) => alert(s.label, `${s.reason}\n\n${s.count} chỗ nghỉ phù hợp khi bật bộ lọc này.`);

  return (
    <View className="flex-1 bg-surface">
      <ScreenHeader title="Tìm chỗ nghỉ" />
      <View className="mx-4 flex-row items-center gap-2.5 rounded-lg bg-surface-container-lowest p-3 shadow-card">
        <View className="h-10 w-10 items-center justify-center rounded-full bg-primary-fixed">
          <Icon name="location_on" size={20} color={colors.primaryContainer} />
        </View>
        <View className="flex-1">
          <Text variant="label" weight="bold">
            {stay.destination} · {formatDate(stay.checkIn).slice(0, 5)} - {formatDate(stay.checkOut).slice(0, 5)}
          </Text>
          <Text variant="caption" color={colors.onSurfaceVariant}>
            {nights} đêm · {stay.guests} khách · {stay.rooms} phòng
          </Text>
        </View>
        <Button label={editing ? 'Đóng' : 'Sửa'} leadingIcon={editing ? 'close' : 'tune'} variant="secondary" size="sm" onPress={() => toggleEdit(!editing)} />
      </View>
      {/* Sửa điểm đến, ngày, khách ngay tại đây (không quay về trang chủ); ghi vào route params nên kết quả tải lại. */}
      {editing && draft && (
        <View className="mx-4 mt-2 rounded-lg bg-surface-container-lowest p-3 shadow-card">
          <HomeSearch
            stay={draft}
            onChange={setDraft}
            submitLabel="Cập nhật kết quả"
            onSearch={() => {
              router.setParams({ ...draft, guests: String(draft.guests), rooms: String(draft.rooms) });
              toggleEdit(false);
            }}
          />
        </View>
      )}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="items-center gap-2 px-4 py-3.5" className="shrink-0 grow-0">
        <Pressable onPress={() => setFilterOpen(true)} className="flex-row items-center gap-1.5 rounded-full bg-primary-container px-3.5 py-2">
          <Icon name="filter_list" size={18} color={colors.onPrimary} />
          <Text variant="label" weight="semibold" color={colors.onPrimary}>
            Bộ lọc
          </Text>
          {filterCount > 0 && (
            <View className="h-5 min-w-5 items-center justify-center rounded-full bg-secondary">
              <Text variant="caption" weight="bold" color={colors.white}>
                {filterCount}
              </Text>
            </View>
          )}
        </Pressable>
        <Chip label={`Sắp xếp: ${sortLabels[sort]}`} icon="sort" tone="outline" onPress={nextSort} />
        <Chip
          label="Hủy miễn phí"
          icon="event_available"
          tone={freeCancellation ? 'secondary' : 'outline'}
          onPress={() => setFreeCancellation((v) => !v)}
        />
      </ScrollView>

      {(suggested.length > 0 || otherFilters.length > 0) && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="items-center gap-2 px-4 pb-3.5" className="shrink-0 grow-0">
          {suggested.length > 0 && (
            <Text variant="caption" color={colors.onSurfaceVariant}>
              Gợi ý cho bạn (số chỗ nghỉ):
            </Text>
          )}
          {suggested.map((s) => {
            const on = isApplied(s);
            return (
              <Chip
                key={`${s.kind}-${s.value}`}
                label={`${s.label} · ${s.count}`}
                icon={on ? 'check' : 'add'}
                tone={on ? 'selected' : 'outline'}
                accessibilityHint={`${s.reason} · ${s.count} chỗ nghỉ`}
                onPress={() => toggleSuggestion(s)}
                onLongPress={() => showReason(s)}
              />
            );
          })}
          {otherFilters.map((f) => (
            <Chip key={f.key} label={f.label} icon="close" tone="selected" accessibilityHint={`Bỏ bộ lọc ${f.label}`} onPress={f.remove} />
          ))}
          {activeFilters.length > 1 && <Chip label="Xoá tất cả" tone="neutral" onPress={clearFilters} />}
        </ScrollView>
      )}

      <ScrollView refreshControl={refresh} contentContainerClassName="gap-5 px-4" contentContainerStyle={{ paddingBottom: insets.bottom + 24 }} showsVerticalScrollIndicator={false}>
        <View className="flex-row items-center justify-between">
          <Text variant="label" weight="bold">
            {total !== undefined ? `${total} chỗ nghỉ phù hợp · ` : ''}
            <Text variant="label" color={colors.onSurfaceVariant}>
              {stay.destination}
            </Text>
          </Text>
        </View>
        {loading && [0, 1, 2].map((i) => <HotelCardSkeleton key={i} />)}
        {list.isError && (
          <View className="items-center gap-2.5">
            <Text variant="small" color={colors.onSurfaceVariant} center>
              Không tải được kết quả. Vui lòng kiểm tra kết nối.
            </Text>
            <Button label="Thử lại" leadingIcon="refresh" variant="secondary" size="sm" onPress={list.refetch} />
          </View>
        )}
        {!loading && list.items?.length === 0 && (
          <Text variant="small" color={colors.onSurfaceVariant} center>
            Chưa có chỗ nghỉ còn phòng cho lựa chọn này. Thử đổi ngày hoặc bỏ bớt bộ lọc.
          </Text>
        )}
        {!loading &&
          list.items?.map((h, i) => (
            <HotelCard key={h.id} hotel={h} stay={stay} index={i} />
          ))}
        {list.hasMore && (
          <Button
            label={list.loadingMore ? 'Đang tải…' : 'Xem thêm chỗ nghỉ'}
            leadingIcon="expand_more"
            variant="secondary"
            disabled={list.loadingMore}
            onPress={list.loadMore}
          />
        )}
      </ScrollView>

      <Modal visible={filterOpen} transparent animationType="slide" onRequestClose={closeFilter}>
        <Pressable className="flex-1 bg-scrim" onPress={closeFilter} />
        <View className="max-h-[85%] rounded-t-xl bg-surface" style={{ paddingBottom: insets.bottom + 16 }}>
          <View className="flex-row items-start gap-3 p-5 pb-2">
            <View className="flex-1">
              <Text variant="h2">Bộ lọc tìm kiếm</Text>
              <Text variant="small" color={colors.onSurfaceVariant}>
                Tùy chỉnh theo phong cách nghỉ dưỡng của bạn
              </Text>
            </View>
            <Pressable accessibilityLabel="Đóng" onPress={closeFilter} className="h-10 w-10 items-center justify-center">
              <Icon name="close" color={colors.onSurface} />
            </Pressable>
          </View>
          <ScrollView contentContainerClassName="gap-6 p-5" automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled">
            <View className="gap-2.5">
              <Text variant="label" weight="bold">
                Phong cách
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {STYLES.map((st) => (
                  <Chip
                    key={st.id}
                    label={st.title}
                    icon={st.icon}
                    tone={style === st.id ? 'selected' : 'outline'}
                    onPress={() => setStyle(style === st.id ? undefined : (st.id as TravelStyle))}
                  />
                ))}
              </View>
            </View>
            <View className="gap-2.5">
              <Text variant="label" weight="bold">
                Hạng sao
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {STARS.map((star) => (
                  <Chip
                    key={star}
                    label={`${star} sao`}
                    tone={starRating.includes(star) ? 'selected' : 'outline'}
                    onPress={() => toggleStar(star)}
                  />
                ))}
              </View>
            </View>
            <View className="gap-2.5">
              <Text variant="label" weight="bold">
                Giá mỗi đêm (₫)
              </Text>
              <View className="flex-row gap-2">
                <View className="flex-1">
                  <Input placeholder="Từ" keyboardType="number-pad" value={priceMinInput} onChangeText={(v) => setPriceMinInput(v.replace(/\D/g, ''))} onBlur={() => setPriceMin(priceMinInput)} onSubmitEditing={() => setPriceMin(priceMinInput)} returnKeyType="done" accessibilityLabel="Giá thấp nhất" />
                </View>
                <View className="flex-1">
                  <Input placeholder="Đến" keyboardType="number-pad" value={priceMaxInput} onChangeText={(v) => setPriceMaxInput(v.replace(/\D/g, ''))} onBlur={() => setPriceMax(priceMaxInput)} onSubmitEditing={() => setPriceMax(priceMaxInput)} returnKeyType="done" accessibilityLabel="Giá cao nhất" />
                </View>
              </View>
            </View>
            <View className="gap-2.5">
              <Text variant="label" weight="bold">
                Tiện nghi
              </Text>
              {amenities.isPending ? (
                <Text variant="caption" color={colors.onSurfaceVariant}>
                  Đang tải tiện nghi…
                </Text>
              ) : amenities.isError ? (
                <Button label="Tải lại tiện nghi" leadingIcon="refresh" variant="secondary" size="sm" onPress={() => void amenities.refetch()} />
              ) : (
                <View className="flex-row flex-wrap gap-2">
                  {amenities.data.map((a) => (
                    <Chip key={a.id} label={a.name} tone={amenityIds.includes(a.id) ? 'selected' : 'outline'} onPress={() => toggleAmenity(a.id)} />
                  ))}
                </View>
              )}
            </View>
            <View className="gap-2.5">
              <Text variant="label" weight="bold">
                Chính sách hủy
              </Text>
              <View className="flex-row flex-wrap gap-2">
                <Chip
                  label="Miễn phí hủy phòng"
                  icon="event_available"
                  tone={freeCancellation ? 'selected' : 'outline'}
                  onPress={() => setFreeCancellation((v) => !v)}
                />
              </View>
            </View>
            <View className="gap-2.5">
              <Text variant="label" weight="bold">
                Sắp xếp
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {HOTEL_SORTS.map((s) => (
                  <Chip key={s} label={sortLabels[s]} tone={s === sort ? 'selected' : 'outline'} onPress={() => setSort(s)} />
                ))}
              </View>
            </View>
          </ScrollView>
          <View className="flex-row gap-3 px-5 pt-3">
            <Button
              label="Thiết lập lại"
              variant="secondary"
              className="flex-1"
              onPress={() => {
                clearFilters();
                setSort('recommended');
              }}
            />
            <Button
              label={total !== undefined ? `Xem ${total} chỗ nghỉ` : 'Áp dụng'}
              className="flex-[2]"
              onPress={closeFilter}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
}
