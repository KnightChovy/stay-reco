import { useRef, useState } from 'react';
import { Pressable, View, type GestureResponderEvent } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { formatVnd } from '@/lib/stay';
import { getPriceBounds, type PriceBounds } from '@/services/stays.service';

/**
 * Khoảng giá mỗi đêm, giống frontend/src/features/account/preferences/BudgetRange.tsx: thanh kéo 2 đầu, 2 ô nhập số
 * tiền và 3 mốc nhanh. Hai đầu thanh là giá rẻ nhất và đắt nhất đang bán (đầu trên ít nhất 10 triệu), thang bậc hai để
 * đoạn giá rẻ, nơi có nhiều khách sạn, chiếm phần lớn thanh. Chưa chọn cho tới khi khách kéo, nhập hoặc chọn mốc.
 * Trả về số đồng dạng chuỗi; đầu dưới là '' khi nằm ở giá rẻ nhất.
 */

const POSITIONS = 1000;
const ROUND = 10_000;
const THUMB = 24;
const FALLBACK_BOUNDS: PriceBounds = { min: 100_000, max: 10_000_000 };
const MIN_TOP = 10_000_000;

const toValue = (position: number, b: PriceBounds) =>
  Math.round((b.min + (b.max - b.min) * (position / POSITIONS) ** 2) / ROUND) * ROUND;

const toPosition = (value: number, b: PriceBounds) => {
  const share = (Math.min(Math.max(value, b.min), b.max) - b.min) / (b.max - b.min || 1);
  return Math.round(Math.sqrt(share) * POSITIONS);
};

const groupDigits = (value: number) => value.toLocaleString('vi-VN');
const parseDigits = (text: string) => Number(text.replace(/\D/g, '')) || 0;

const PRESETS = [
  { label: 'Bình dân', from: 0, to: 500_000 },
  { label: 'Tầm trung', from: 500_000, to: 1_500_000 },
  { label: 'Cao cấp', from: 1_500_000, to: Infinity },
];

export function usePriceBounds(): PriceBounds {
  const q = useQuery({ queryKey: ['stays', 'price-bounds'], queryFn: getPriceBounds, staleTime: 60 * 60_000, retry: false });
  const b = q.data && q.data.max > q.data.min ? q.data : FALLBACK_BOUNDS;
  return { min: Math.max(0, Math.floor(b.min / 50_000) * 50_000), max: Math.max(MIN_TOP, Math.ceil(b.max / 100_000) * 100_000) };
}

export function BudgetRange({ min, max, onChange }: { min: string; max: string; onChange: (min: string, max: string) => void }) {
  const bounds = usePriceBounds();
  const answered = max !== '';
  // Số nhập cao hơn đầu thanh thì nới thanh tới đó; chỉ tăng, để thang không trượt dưới tay khi kéo lùi.
  const [extendedTop, setExtendedTop] = useState(() => Number(max) || 0);
  const scale: PriceBounds = { min: bounds.min, max: Math.max(bounds.max, extendedTop, answered ? Number(max) : 0) };
  const low = answered ? Math.max(Number(min) || bounds.min, bounds.min) : bounds.min;
  const high = answered ? Number(max) : scale.max;

  const emit = (from: number, to: number) => {
    const bottom = Math.max(bounds.min, Math.min(from, to));
    const top = Math.max(bottom, to);
    if (top > scale.max) setExtendedTop(top);
    onChange(bottom <= bounds.min ? '' : String(bottom), String(top));
  };

  const [width, setWidth] = useState(0);
  const span = Math.max(width - THUMB, 1);
  const lowPos = toPosition(low, scale);
  const highPos = toPosition(high, scale);

  // Đầu đang kéo, chọn lúc chạm. Hai đầu nằm dưới (pointerEvents none) nên locationX luôn tính theo thanh.
  const grabbed = useRef<0 | 1>(1);
  const slide = (x: number) => {
    const p = Math.round(Math.min(Math.max(((x - THUMB / 2) / span) * POSITIONS, 0), POSITIONS));
    // Đầu trên kéo hết cỡ là đúng đầu thang (số đã nhập không bị làm tròn mất).
    const value = grabbed.current === 1 && p >= POSITIONS ? scale.max : toValue(p, scale);
    if (grabbed.current === 0) emit(Math.min(value, high), high);
    else emit(low, Math.max(value, low));
  };
  const responder = {
    onStartShouldSetResponder: () => true,
    onMoveShouldSetResponder: () => true,
    onResponderTerminationRequest: () => false,
    onResponderGrant: (e: GestureResponderEvent) => {
      const at = ((e.nativeEvent.locationX - THUMB / 2) / span) * POSITIONS;
      // Đầu gần chỗ chạm nhất; hai đầu trùng nhau thì chạm bên trái lấy đầu dưới.
      grabbed.current = Math.abs(at - lowPos) < Math.abs(at - highPos) || (lowPos === highPos && at < lowPos) ? 0 : 1;
      slide(e.nativeEvent.locationX);
    },
    onResponderMove: (e: GestureResponderEvent) => slide(e.nativeEvent.locationX),
  };

  const presets = PRESETS.map((p) => ({ ...p, from: Math.max(p.from, bounds.min), to: Math.min(p.to, bounds.max) })).filter((p) => p.to > p.from);
  const trackColor = answered ? colors.primary : colors.primaryFixed;

  return (
    <View className="gap-3">
      {answered ? (
        <Text variant="h3" color={colors.primary}>
          {formatVnd(low)} – {formatVnd(high)}{' '}
          <Text variant="small" color={colors.onSurfaceVariant}>
            / đêm
          </Text>
        </Text>
      ) : (
        <Text variant="small" weight="semibold" color={colors.onSurfaceVariant}>
          Chưa chọn khoảng giá. Kéo hai đầu, nhập số hoặc chọn một mốc nhanh.
        </Text>
      )}

      <View
        className="h-10 justify-center"
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        accessibilityRole="adjustable"
        accessibilityLabel="Khoảng giá mỗi đêm"
        accessibilityValue={{ text: answered ? `${formatVnd(low)} đến ${formatVnd(high)}` : 'Chưa chọn' }}
        {...responder}
      >
        <View pointerEvents="none" className="h-2 rounded-full bg-surface-container-high" style={{ marginHorizontal: THUMB / 2 }}>
          <View
            className="absolute h-2 rounded-full"
            style={{ left: (lowPos / POSITIONS) * span, width: ((highPos - lowPos) / POSITIONS) * span, backgroundColor: trackColor }}
          />
        </View>
        {[lowPos, highPos].map((pos, i) => (
          <View
            key={i}
            pointerEvents="none"
            className="absolute rounded-full border-2 bg-surface-container-lowest shadow-card"
            style={{ width: THUMB, height: THUMB, left: (pos / POSITIONS) * span, borderColor: answered ? colors.primary : colors.outline }}
          />
        ))}
      </View>

      <View className="-mt-2 flex-row justify-between">
        <Text variant="caption" color={colors.onSurfaceVariant}>
          {formatVnd(scale.min)}
        </Text>
        <Text variant="caption" color={colors.onSurfaceVariant}>
          {formatVnd(scale.max)}
        </Text>
      </View>

      <View className="flex-row gap-3">
        <View className="flex-1">
          <AmountField label="Từ" placeholder="Thấp nhất" value={answered ? low : null} onCommit={(v) => emit(v, answered ? high : Math.max(v, scale.max))} />
        </View>
        <View className="flex-1">
          <AmountField label="Đến" placeholder="Cao nhất" value={answered ? high : null} onCommit={(v) => emit(answered ? low : bounds.min, v)} />
        </View>
      </View>

      {presets.length > 0 && (
        <View className="flex-row flex-wrap items-center gap-2">
          <Text variant="caption" color={colors.onSurfaceVariant}>
            Mốc nhanh:
          </Text>
          {presets.map((p) => {
            const active = answered && low === p.from && high === p.to;
            return (
              <Pressable
                key={p.label}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => emit(p.from, p.to)}
                className={`min-h-[36px] justify-center rounded-full border px-3.5 ${active ? 'border-primary bg-primary' : 'border-outline-variant'}`}
              >
                <Text variant="caption" weight="semibold" color={active ? colors.white : colors.onSurface}>
                  {p.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

/** Số tiền nhập có nhóm chữ số ("1.500.000"), áp dụng khi rời ô hoặc bấm Xong. */
function AmountField({ label, placeholder, value, onCommit }: { label: string; placeholder: string; value: number | null; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const parsed = parseDigits(draft);
    setDraft(null);
    if (parsed > 0) onCommit(parsed);
  };
  return (
    <Input
      label={label}
      placeholder={placeholder}
      keyboardType="number-pad"
      returnKeyType="done"
      value={draft ?? (value === null ? '' : groupDigits(value))}
      onChangeText={(t) => {
        const digits = parseDigits(t);
        setDraft(digits ? groupDigits(digits) : '');
      }}
      onBlur={commit}
      onSubmitEditing={commit}
      right={<Text color={colors.onSurfaceVariant}>₫</Text>}
    />
  );
}
