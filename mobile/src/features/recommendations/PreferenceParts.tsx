import type { ReactNode } from 'react';
import { ActivityIndicator, Image, Pressable, View } from 'react-native';
import { useQueries } from '@tanstack/react-query';
import { Chip } from '@/components/ui/chip';
import { Icon, type IconName } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { formatVnd } from '@/lib/stay';
import type { Destination, TravelParty } from '@stayreco/shared';
import { getHotelListing } from '@/services/stays.service';
import { PARTIES, STYLES } from './preference-options';
import { useOnboardingHotels, type BudgetMatches, type PreferenceForm } from './preference-model';

/** Các phần của Sở thích du lịch dùng chung cho /account/preferences và onboarding, như các picker của web. */

const styleNames = (ids: string[]) => ids.map((id) => STYLES.find((s) => s.id === id)?.title ?? id).join(' hay ');

/** Một câu hỏi: số thứ tự (câu bắt buộc), icon, tiêu đề, gợi ý; bên phải là "Chưa chọn" hoặc điều đã chọn. */
export function PreferenceSection({
  step,
  icon,
  title,
  hint,
  required,
  status,
  children,
}: {
  step?: number;
  icon: IconName;
  title: string;
  hint: string;
  required?: boolean;
  status: string | null;
  children: ReactNode;
}) {
  const answered = status !== null;
  return (
    <View className="gap-3 rounded-lg bg-surface-container-lowest p-4 shadow-card">
      <View className="flex-row gap-3">
        <View className={`h-10 w-10 items-center justify-center rounded-md ${required && answered ? 'bg-primary' : 'bg-primary-fixed'}`}>
          <Icon name={required && answered ? 'check' : icon} size={20} color={required && answered ? colors.white : colors.primary} />
          {step && (
            <View className="absolute -left-1.5 -top-1.5 h-5 w-5 items-center justify-center rounded-full border-2 border-surface-container-lowest bg-on-surface">
              <Text variant="caption" weight="bold" color={colors.white} style={{ fontSize: 10, lineHeight: 12 }}>
                {step}
              </Text>
            </View>
          )}
        </View>
        <View className="flex-1 gap-1">
          <View className="flex-row flex-wrap items-center gap-x-2 gap-y-1">
            <Text variant="label" weight="bold">
              {title}
            </Text>
            {required ? (
              <View className={`rounded-full px-2 py-0.5 ${answered ? 'bg-primary-fixed' : 'bg-secondary-fixed'}`}>
                <Text variant="caption" weight="semibold" color={answered ? colors.primary : colors.secondary}>
                  {answered ? status : 'Chưa chọn'}
                </Text>
              </View>
            ) : (
              <Text variant="caption" color={colors.onSurfaceVariant}>
                {status ?? 'Tuỳ chọn'}
              </Text>
            )}
          </View>
          <Text variant="caption" color={colors.onSurfaceVariant}>
            {hint}
          </Text>
        </View>
      </View>
      {children}
    </View>
  );
}

/** Bạn hay đi với ai, chọn một (như PartyPicker của web). */
export function PartyPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  return (
    <View className="gap-2" accessibilityRole="radiogroup">
      {PARTIES.map((pt) => {
        const on = value === pt.id;
        return (
          <Pressable
            key={pt.id}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => onChange(pt.id)}
            className={`flex-row items-center gap-3 rounded-md border p-3 ${on ? 'border-primary bg-primary-fixed' : 'border-outline-variant'}`}
          >
            <Icon name={pt.icon} size={20} color={on ? colors.primary : colors.onSurfaceVariant} />
            <View className="flex-1">
              <Text variant="small" weight="semibold">
                {pt.title}
              </Text>
              <Text variant="caption" color={colors.onSurfaceVariant}>
                {pt.desc}
              </Text>
            </View>
            <Icon name={on ? 'radio_button_checked' : 'radio_button_unchecked'} size={20} color={on ? colors.primary : colors.outline} />
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * Điểm đến: chỉ các thành phố đang có khách sạn (`GET /destinations`). Thành phố đầu được ưu tiên (gắn sao, "Đặt làm
 * ưu tiên" đổi thứ tự). Thành phố không có khách sạn đúng phong cách đã chọn được ghi rõ bằng chữ.
 */
export function DestinationPicker({
  value,
  onChange,
  places,
  max,
  missingStyle = [],
  styles = [],
}: {
  value: string[];
  onChange: (cities: string[]) => void;
  places: Destination[];
  max: number;
  missingStyle?: string[];
  styles?: string[];
}) {
  return (
    <View className="gap-3">
      {value.length > 0 && (
        <View className="gap-2">
          {value.map((c, i) => (
            <View key={c} className="flex-row items-center gap-2 rounded-md border border-primary bg-primary-fixed px-3 py-2">
              <Icon name={i === 0 ? 'star' : 'location_on'} size={18} color={colors.primary} />
              <View className="flex-1">
                <Text variant="small" weight="semibold">
                  {c}
                  {i === 0 ? ' · Ưu tiên' : ''}
                </Text>
                {missingStyle.includes(c) && (
                  <Text variant="caption" color={colors.secondary}>
                    Chưa có khách sạn {styleNames(styles)} ở {c}
                  </Text>
                )}
              </View>
              {i > 0 && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => onChange([c, ...value.filter((x) => x !== c)])}
                  className="min-h-10 justify-center px-1"
                >
                  <Text variant="caption" weight="semibold" color={colors.primary}>
                    Đặt làm ưu tiên
                  </Text>
                </Pressable>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Bỏ ${c}`}
                onPress={() => onChange(value.filter((x) => x !== c))}
                className="h-10 w-10 items-center justify-center"
              >
                <Icon name="close" size={18} color={colors.onSurfaceVariant} />
              </Pressable>
            </View>
          ))}
        </View>
      )}
      {value.length < max ? (
        <View className="flex-row flex-wrap gap-2">
          {places
            .filter((d) => !value.includes(d.city))
            .map((d) => (
              <Chip key={d.city} label={`${d.city} · ${d.hotelCount}`} icon="add" tone="outline" onPress={() => onChange([...value, d.city])} />
            ))}
        </View>
      ) : (
        <Text variant="caption" color={colors.onSurfaceVariant}>
          Đã chọn đủ {max} điểm đến. Bỏ một nơi để chọn nơi khác.
        </Text>
      )}
    </View>
  );
}

function Box({ tone, icon, children }: { tone: 'info' | 'ok' | 'warn'; icon: IconName; children: ReactNode }) {
  const bg = tone === 'ok' ? 'bg-tertiary-fixed' : tone === 'warn' ? 'bg-secondary-fixed' : 'bg-surface-container-low';
  const fg = tone === 'ok' ? colors.tertiary : tone === 'warn' ? colors.secondary : colors.onSurfaceVariant;
  return (
    <View className={`gap-2 rounded-md p-3 ${bg}`} accessibilityLiveRegion="polite">
      <View className="flex-row items-start gap-2">
        <Icon name={icon} size={18} color={fg} />
        <View className="flex-1 gap-2">{children}</View>
      </View>
    </View>
  );
}

function WarnAction({ label, onPress, strong }: { label: string; onPress: () => void; strong?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className={`min-h-10 justify-center rounded-md px-3 ${strong ? 'bg-secondary' : 'border border-secondary bg-surface-container-lowest'}`}
    >
      <Text variant="caption" weight="semibold" color={strong ? colors.white : colors.secondary}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * Có bao nhiêu khách sạn hợp cả ba câu trả lời. Không có: cảnh báo kèm "Nới khoảng giá tới X" và "Đổi phong cách";
 * vẫn lưu được. Thành phố không có phong cách đã chọn có dòng riêng với "Bỏ <thành phố>".
 */
export function MatchSummary({
  matches,
  onWidenMax,
  onWidenMin,
  onChangeStyle,
  missingStyle = [],
  styles = [],
  onRemoveCity,
}: {
  matches: BudgetMatches;
  onWidenMax: (value: number) => void;
  onWidenMin: (value: number) => void;
  onChangeStyle: () => void;
  missingStyle?: string[];
  styles?: string[];
  onRemoveCity?: (city: string) => void;
}) {
  const fg = colors.secondary;
  let summary: ReactNode;
  if (matches.state === 'incomplete')
    summary = (
      <Box tone="info" icon="info">
        <Text variant="small" color={colors.onSurfaceVariant}>
          Chọn điểm đến, bạn hay đi với ai và khoảng giá để xem có bao nhiêu khách sạn phù hợp.
        </Text>
      </Box>
    );
  else if (matches.state === 'loading')
    summary = (
      <Box tone="info" icon="hourglass_top">
        <Text variant="small" color={colors.onSurfaceVariant}>
          Đang đếm khách sạn phù hợp…
        </Text>
      </Box>
    );
  else if (matches.state === 'error')
    summary = (
      <Box tone="info" icon="info">
        <Text variant="small" color={colors.onSurfaceVariant}>
          Chưa đếm được số khách sạn phù hợp. Bạn vẫn lưu được.
        </Text>
      </Box>
    );
  else if (matches.count > 0)
    summary = (
      <Box tone="ok" icon="check_circle">
        <Text variant="small" color={colors.tertiary}>
          {matches.capped ? `Có từ ${matches.count} khách sạn trở lên` : `Có ${matches.count} khách sạn`} đúng tiện ích, điểm đến và khoảng giá bạn
          chọn.
        </Text>
      </Box>
    );
  else
    summary = (
      <Box tone="warn" icon="warning">
        <Text variant="small" color={fg}>
          {matches.noStyleHere
            ? 'Chưa có khách sạn nào có tiện ích này ở điểm đến bạn chọn.'
            : 'Không có khách sạn nào đúng tiện ích và điểm đến trong khoảng giá này.'}
        </Text>
        <View className="flex-row flex-wrap gap-2">
          {matches.widenMaxTo !== null && <WarnAction strong label={`Nới khoảng giá tới ${formatVnd(matches.widenMaxTo)}`} onPress={() => onWidenMax(matches.widenMaxTo!)} />}
          {matches.widenMinTo !== null && (
            <WarnAction strong label={`Hạ mức thấp nhất xuống ${formatVnd(matches.widenMinTo)}`} onPress={() => onWidenMin(matches.widenMinTo!)} />
          )}
          <WarnAction label="Đổi tiện ích" onPress={onChangeStyle} />
        </View>
        <Text variant="caption" color={fg}>
          Bạn vẫn lưu được: danh sách sẽ ưu tiên khách sạn đúng gu, nơi gần khoảng giá nhất lên trước.
        </Text>
      </Box>
    );

  // Mọi thành phố đều thiếu thì đã là `noStyleHere`: một cảnh báo, không hai.
  if (!missingStyle.length || (matches.state === 'ready' && matches.noStyleHere)) return summary;
  return (
    <View className="gap-2">
      {summary}
      {missingStyle.map((city) => (
        <Box key={city} tone="warn" icon="warning">
          <Text variant="small" color={fg}>
            {city} chưa có khách sạn {styleNames(styles)}, nên sẽ không có trong gợi ý.
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {onRemoveCity && <WarnAction strong label={`Bỏ ${city}`} onPress={() => onRemoveCity(city)} />}
            <WarnAction label="Đổi phong cách" onPress={onChangeStyle} />
          </View>
        </Box>
      ))}
    </View>
  );
}

const SUGGESTIONS_SHOWN = 6;

function HotelThumb({ uri, loading }: { uri?: string; loading?: boolean }) {
  return uri ? (
    <Image source={{ uri }} className="h-12 w-12 rounded-md" accessibilityIgnoresInvertColors />
  ) : (
    <View className="h-12 w-12 items-center justify-center rounded-md bg-surface-container-high">
      {loading ? <ActivityIndicator size="small" color={colors.outline} /> : <Icon name="apartment" size={20} color={colors.outline} />}
    </View>
  );
}

/**
 * Khách sạn yêu thích (`likedHotels`, tuỳ chọn): những nơi đã chọn (tên, ảnh lấy từ trang khách sạn) và gợi ý thêm từ
 * các khách sạn hợp với câu trả lời khác (`GET /me/onboarding/hotels`).
 */
export function LikedHotelsPicker({ value, onChange, answers }: { value: string[]; onChange: (ids: string[]) => void; answers: PreferenceForm }) {
  const saved = useQueries({
    queries: value.map((id) => ({
      queryKey: ['stays', 'hotel-card', id],
      queryFn: () => getHotelListing(id, { guests: 2, rooms: 1 }),
      staleTime: 10 * 60_000,
      retry: false,
    })),
  });
  const hasAnswers = answers.cities.length > 0 || answers.party !== '';
  const suggestions = useOnboardingHotels(
    {
      cities: answers.cities.length ? answers.cities : undefined,
      travelParty: (answers.party || undefined) as TravelParty | undefined,
      roomAmenities: answers.amenities.length ? answers.amenities : undefined,
      viewIds: answers.views.length ? answers.views : undefined,
      budgetPerNight: Number(answers.budgetMax) || undefined,
    },
    hasAnswers,
  );
  const offered = (suggestions.data ?? []).filter((h) => !value.includes(h.id)).slice(0, SUGGESTIONS_SHOWN);

  return (
    <View className="gap-4">
      {value.length > 0 ? (
        <View className="gap-2">
          {value.map((id, i) => {
            const q = saved[i];
            const hotel = q?.data?.hotel;
            const cover = hotel?.images.find((img) => img.isCover) ?? hotel?.images[0];
            return (
              <View key={id} className="flex-row items-center gap-3 rounded-md border border-primary bg-primary-fixed p-2.5">
                <HotelThumb uri={cover?.url} loading={q?.isPending} />
                <View className="flex-1">
                  <Text variant="small" weight="semibold" numberOfLines={1}>
                    {hotel?.name ?? (q?.isError ? 'Khách sạn không còn hiển thị' : 'Đang tải…')}
                  </Text>
                  {hotel && (
                    <Text variant="caption" color={colors.onSurfaceVariant}>
                      {hotel.city}
                    </Text>
                  )}
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Bỏ ${hotel?.name ?? 'khách sạn'}`}
                  onPress={() => onChange(value.filter((x) => x !== id))}
                  className="h-10 w-10 items-center justify-center"
                >
                  <Icon name="close" size={18} color={colors.onSurfaceVariant} />
                </Pressable>
              </View>
            );
          })}
        </View>
      ) : (
        <Text variant="small" color={colors.onSurfaceVariant}>
          Bạn chưa chọn khách sạn nào.
        </Text>
      )}

      <View className="gap-2">
        <Text variant="caption" weight="semibold" color={colors.onSurfaceVariant}>
          HỢP VỚI LỰA CHỌN CỦA BẠN
        </Text>
        {!hasAnswers ? (
          <Text variant="small" color={colors.onSurfaceVariant}>
            Chọn điểm đến hoặc bạn hay đi với ai để xem khách sạn hợp gu.
          </Text>
        ) : suggestions.isPending ? (
          <Text variant="small" color={colors.onSurfaceVariant}>
            Đang tìm khách sạn hợp gu…
          </Text>
        ) : suggestions.isError ? (
          <Text variant="small" color={colors.onSurfaceVariant}>
            Chưa tải được gợi ý khách sạn.
          </Text>
        ) : offered.length === 0 ? (
          <Text variant="small" color={colors.onSurfaceVariant}>
            Không còn khách sạn nào khác hợp với lựa chọn hiện tại.
          </Text>
        ) : (
          offered.map((h) => (
            <Pressable
              key={h.id}
              accessibilityRole="button"
              accessibilityHint="Thêm vào yêu thích"
              onPress={() => onChange([...value, h.id])}
              className="flex-row items-center gap-3 rounded-md border border-outline-variant p-2.5"
            >
              <HotelThumb uri={h.imageUrl ?? undefined} />
              <View className="flex-1">
                <Text variant="small" weight="semibold" numberOfLines={1}>
                  {h.name}
                </Text>
                <Text variant="caption" color={colors.onSurfaceVariant} numberOfLines={1}>
                  {h.city}
                  {h.pricePerNightFrom !== null ? ` · từ ${formatVnd(h.pricePerNightFrom)} / đêm` : ''}
                </Text>
              </View>
              <View className="h-8 w-8 items-center justify-center rounded-full border border-dashed border-primary">
                <Icon name="add" size={16} color={colors.primary} />
              </View>
            </Pressable>
          ))
        )}
      </View>
    </View>
  );
}
