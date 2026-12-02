import { useState } from 'react';
import { Linking, PanResponder, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { Icon, type IconName } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';

const TILE = 256;
const HEIGHT = 240;
const START_ZOOM = 15;
const MIN_ZOOM = 3;
const MAX_ZOOM = 18; // VietMap không có tile sâu hơn (giống maxzoom của web)

// Giống web (frontend HotelMap): VietMap khi có EXPO_PUBLIC_MAP_TILE_URL, không thì OpenStreetMap để bản đồ vẫn hiện.
const tileUrl = process.env.EXPO_PUBLIC_MAP_TILE_URL;
const tiles = tileUrl || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const attribution = tileUrl ? (process.env.EXPO_PUBLIC_MAP_ATTRIBUTION ?? '© VietMap') : '© OpenStreetMap contributors';

// Màu ghim của Google Maps.
const PIN_RED = '#EA4335';
const PIN_DARK = '#B31412';

const clamp =(v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Toạ độ Web Mercator chuẩn hoá về [0, 1]. */
function project(lat: number, lng: number) {
  const sin = Math.sin((lat * Math.PI) / 180);
  return { x: (lng + 180) / 360, y: 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI) };
}

type MapView = { x: number; y: number; zoom: number };

function MapButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      className="h-11 w-11 items-center justify-center rounded-md bg-white/95 shadow-card"
    >
      <Icon name={icon} size={20} color={colors.onSurface} />
    </Pressable>
  );
}

/**
 * Bản đồ tile raster tự ghép: kéo để di chuyển, chụm hai ngón hoặc nút +/− để zoom, ghim ở khách sạn.
 * Không dùng thư viện bản đồ nên chạy cả native lẫn web, không cần key Google.
 * shortcut: zoom quanh tâm khung chứ không quanh điểm chụm ngón, cần thì tính theo trọng tâm hai ngón.
 */
export function HotelMap({ lat, lng, label }: { lat: number; lng: number; label: string }) {
  const home = project(lat, lng);
  const [width, setWidth] = useState(0);
  const [view, setView] = useState<MapView>({ ...home, zoom: START_ZOOM });

  const zoomBy = (delta: number) => setView((v) => ({ ...v, zoom: clamp(v.zoom + delta, MIN_ZOOM, MAX_ZOOM) }));

  // Tạo một lần; chỉ đọc/ghi `last` và setView dạng hàm nên không phụ thuộc state của lần render.
  const [responder] = useState(() => {
    const last = { dx: 0, dy: 0, dist: 0 };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      // Giữ cử chỉ, không nhường cho ScrollView của trang khi đang kéo bản đồ.
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => Object.assign(last, { dx: 0, dy: 0, dist: 0 }),
      onPanResponderMove: (e, g) => {
        const touches = e.nativeEvent.touches;
        let zoomDelta = 0;
        if (touches.length >= 2) {
          const dist = Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY);
          if (last.dist > 0) zoomDelta = Math.log2(dist / last.dist);
          last.dist = dist;
        } else last.dist = 0;
        const ddx = g.dx - last.dx;
        const ddy = g.dy - last.dy;
        last.dx = g.dx;
        last.dy = g.dy;
        setView((v) => {
          const world = TILE * 2 ** v.zoom;
          return { x: v.x - ddx / world, y: clamp(v.y - ddy / world, 0, 1), zoom: clamp(v.zoom + zoomDelta, MIN_ZOOM, MAX_ZOOM) };
        });
      },
    });
  });

  // Tile ở mức zoom nguyên gần nhất, phóng theo phần lẻ để zoom mượt.
  const world = TILE * 2 ** view.zoom;
  const level = Math.round(view.zoom);
  const count = 2 ** level;
  const size = world / count;
  const x0 = view.x * world - width / 2;
  const y0 = view.y * world - HEIGHT / 2;

  const cells: { x: number; y: number }[] = [];
  if (width > 0) {
    for (let x = Math.floor(x0 / size); x <= Math.floor((x0 + width) / size); x++)
      for (let y = Math.max(0, Math.floor(y0 / size)); y <= Math.min(count - 1, Math.floor((y0 + HEIGHT) / size)); y++)
        cells.push({ x, y });
  }

  return (
    <View
      accessibilityLabel={`Bản đồ vị trí ${label}`}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      className="overflow-hidden rounded-lg bg-surface-container-low"
      style={{ height: HEIGHT }}
    >
      <View {...responder.panHandlers} style={{ position: 'absolute', inset: 0 }}>
        {cells.map(({ x, y }) => (
          <Image
            key={`${level}:${x}:${y}`}
            source={tiles
              .replace('{z}', String(level))
              .replace('{x}', String(((x % count) + count) % count))
              .replace('{y}', String(y))}
            style={{ position: 'absolute', left: x * size - x0, top: y * size - y0, width: size, height: size }}
          />
        ))}
        {/* Ghim đỏ kiểu Google Maps: hình vuông bo 3 góc xoay 45°, góc nhọn (đáy) chạm đúng toạ độ khách sạn. */}
        <View pointerEvents="none" style={{ position: 'absolute', left: home.x * world - x0 - 20, top: home.y * world - y0 - 38, width: 40, height: 40 }}>
          <View
            style={{
              position: 'absolute',
              left: 6,
              top: 4,
              width: 28,
              height: 28,
              borderRadius: 14,
              borderBottomRightRadius: 0,
              transform: [{ rotate: '45deg' }],
              backgroundColor: PIN_RED,
              borderWidth: 1.5,
              borderColor: PIN_DARK,
              alignItems: 'center',
              justifyContent: 'center',
              shadowColor: '#000',
              shadowOpacity: 0.3,
              shadowRadius: 2,
              shadowOffset: { width: 0, height: 1 },
              elevation: 3,
            }}
          >
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: PIN_DARK }} />
          </View>
        </View>
      </View>

      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`Mở ${label} trên Google Maps`}
        // Link chung của Google Maps: có app thì mở app, không thì mở trình duyệt.
        onPress={() => void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`)}
        className="absolute left-2 top-2 min-h-11 flex-row items-center gap-1 rounded-full bg-white/95 px-3 shadow-card"
      >
        <Icon name="open_in_new" size={14} color={colors.primary} />
        <Text variant="caption" weight="semibold" color={colors.primary}>
          Google Maps
        </Text>
      </Pressable>
      <View className="absolute right-2 top-2 gap-1.5">
        <MapButton icon="add" label="Phóng to" onPress={() => zoomBy(1)} />
        <MapButton icon="remove" label="Thu nhỏ" onPress={() => zoomBy(-1)} />
        <MapButton icon="near_me" label="Về vị trí khách sạn" onPress={() => setView({ ...home, zoom: START_ZOOM })} />
      </View>
      <View pointerEvents="none" className="absolute bottom-0 right-0 bg-white/80 px-1.5 py-0.5">
        <Text variant="caption" color={colors.onSurfaceVariant}>
          {attribution}
        </Text>
      </View>
    </View>
  );
}
