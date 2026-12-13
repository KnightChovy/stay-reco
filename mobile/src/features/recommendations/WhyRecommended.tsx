import { useState } from 'react';
import { Modal, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { RecommendationProfile, RecommendedHotel } from '@stayreco/shared';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { formatVnd } from '@/lib/stay';
import { PARTIES, STYLES } from './preference-options';

type Reason = { icon: IconName; text: string };

/** Lý do bằng lời của khách, dựng từ `explanation` (như reasonsFor của web), không có con số hay thuật ngữ mô hình. */
function reasonsFor(hotel: RecommendedHotel, slightlyOverBudget = false): Reason[] {
  const e = hotel.explanation;
  if (!e) return [];
  const r: Reason[] = [];
  if (e.own !== null) r.push({ icon: 'star', text: `Bạn đã ở đây và chấm ${e.own.toFixed(1)}★.` });
  if (e.similar) r.push({ icon: 'favorite', text: `Giống ${e.similar.name ?? 'một nơi'}, nơi bạn đã ở và rất thích.` });
  if (e.picked)
    r.push({
      icon: 'favorite',
      text: e.picked.hotelId === hotel.id ? 'Bạn đã chọn khách sạn này khi đăng ký.' : `Giống ${e.picked.name ?? 'một nơi'} mà bạn đã chọn khi đăng ký.`,
    });
  if (e.own === null && e.weights.history >= 0.5) r.push({ icon: 'group', text: 'Những khách có cùng sở thích với bạn rất thích nơi này.' });
  if (e.weights.group >= 0.5) r.push({ icon: 'group', text: 'Được những khách giống bạn đánh giá cao.' });
  if (e.styles.length) r.push({ icon: 'check_circle', text: `Đúng phong cách ${e.styles.map((s) => s.toLowerCase()).join(', ')} bạn thích.` });
  if (e.inCity) r.push({ icon: 'location_on', text: `Ở ${hotel.city}, nơi bạn muốn đến.` });
  if (e.hotelRatings === 0) r.push({ icon: 'auto_awesome', text: 'Khách sạn mới trên StayReco, chưa có đánh giá.' });
  if (e.inCity === false && e.own === null)
    r.push({
      icon: 'location_on',
      text: `Ở ${hotel.city}, ngoài những nơi bạn chọn${e.stays > 0 ? '; gợi ý từ những chuyến bạn đã đi' : ''}.`,
    });
  if (e.overBudget) r.push({ icon: 'account_balance_wallet', text: 'Giá cao hơn ngân sách bạn đặt.' });
  else if (slightlyOverBudget) r.push({ icon: 'account_balance_wallet', text: 'Giá cao hơn ngân sách bạn đặt một chút.' });
  return r;
}

/** Nút "Lý do gợi ý" mở bảng các lý do; ẩn khi không có lý do nào. */
export function WhyRecommendedButton({ hotel, slightlyOverBudget = false }: { hotel: RecommendedHotel; slightlyOverBudget?: boolean }) {
  const [open, setOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const reasons = reasonsFor(hotel, slightlyOverBudget);
  if (!reasons.length) return null;
  return (
    <>
      <Pressable accessibilityRole="button" hitSlop={6} onPress={() => setOpen(true)} className="flex-row items-center gap-1 self-start">
        <Icon name="lightbulb" size={14} color={colors.primary} />
        <Text variant="caption" weight="semibold" color={colors.primary}>
          Lý do gợi ý
        </Text>
      </Pressable>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable className="flex-1 bg-scrim" accessibilityLabel="Đóng" onPress={() => setOpen(false)} />
        <View className="gap-3 rounded-t-xl bg-surface p-5" style={{ paddingBottom: insets.bottom + 16 }}>
          <Text variant="h2">Vì sao {hotel.name} hợp với bạn?</Text>
          <Text variant="small" color={colors.onSurfaceVariant}>
            Những lý do chúng tôi gợi ý nơi này cho riêng bạn.
          </Text>
          {reasons.map((r) => (
            <View key={r.text} className="flex-row gap-2.5">
              <Icon name={r.icon} size={18} color={colors.primary} />
              <Text variant="small" className="flex-1">
                {r.text}
              </Text>
            </View>
          ))}
          <Button label="Đóng" variant="secondary" onPress={() => setOpen(false)} />
        </View>
      </Modal>
    </>
  );
}

/** "Vì sao bạn thấy những gợi ý này" (như RecommendationProfileCard của web), bằng lời thường, không có tỉ trọng. */
export function RecommendationProfileCard({ profile, source }: { profile: RecommendationProfile; source: 'MODEL' | 'PREFERENCES' | 'POPULAR' }) {
  const p = profile.preferences;
  const styles = p.travelStyles.map((id) => STYLES.find((s) => s.id === id)?.title ?? id);
  const conflict = profile.budgetConflict;
  return (
    <View className="gap-2 rounded-lg bg-surface-container-low p-3.5">
      <Text variant="label" weight="bold">
        Vì sao bạn thấy những gợi ý này
      </Text>
      <Text variant="small" color={colors.onSurfaceVariant}>
        {profile.stays > 0
          ? `Dựa nhiều vào ${profile.stays} khách sạn bạn đã ở và chấm điểm, cùng sở thích bạn đã chọn.`
          : 'Bạn chưa có chuyến đi nào được đánh giá, nên gợi ý dựa vào sở thích bạn đã chọn.'}
        {source === 'PREFERENCES' ? ' Danh sách vừa được xếp lại theo sở thích mới của bạn.' : ''}
      </Text>
      {p.cities.length > 0 && <Line label="Nơi muốn đến" value={p.cities.join(', ')} />}
      {p.travelParty && <Line label="Đi với ai" value={PARTIES.find((pt) => pt.id === p.travelParty)?.title ?? p.travelParty} />}
      {styles.length > 0 && <Line label="Phong cách" value={styles.join(', ')} />}
      {p.budgetPerNight != null && <Line label="Ngân sách" value={`Dưới ${formatVnd(p.budgetPerNight)} / đêm`} />}
      {conflict && (
        <View className="gap-2 rounded-md bg-[#fff0d9] p-3">
          <Text variant="small" color="#7a4600">
            Chưa có khách sạn nào đúng phong cách bạn chọn mà nằm trong ngân sách {formatVnd(conflict.budgetPerNight)}/đêm
            {conflict.cheapest != null ? ` (rẻ nhất từ ${formatVnd(conflict.cheapest)})` : ''}.
          </Text>
          <Button label="Sửa ngân sách" variant="secondary" size="sm" className="self-start" onPress={() => router.push('/account/preferences')} />
        </View>
      )}
    </View>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <Text variant="small" color={colors.onSurfaceVariant}>
      <Text variant="small" weight="semibold">
        {label}:{' '}
      </Text>
      {value}
    </Text>
  );
}
