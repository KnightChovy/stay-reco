import type { BookingStatus } from '@stayreco/shared';

/** Điểm đến, ngày và số khách đi kèm qua các màn tìm kiếm → khách sạn → đặt phòng (route params). */
export type Stay = { destination: string; checkIn: string; checkOut: string; guests: number; rooms: number };

export const DEFAULT_DESTINATION = 'Đà Nẵng';

/** Một thời điểm ISO (UTC) thành `HH:mm dd/MM/yyyy` giờ Việt Nam (UTC+7, không đổi giờ mùa hè); undefined nếu không đọc được. */
export function formatRetryAt(iso: string | undefined): string | undefined {
  const time = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(time)) return undefined;
  const vn = new Date(time + 7 * 60 * 60 * 1000);
  const two = (value: number) => String(value).padStart(2, '0');
  return `${two(vn.getUTCHours())}:${two(vn.getUTCMinutes())} ${two(vn.getUTCDate())}/${two(vn.getUTCMonth() + 1)}/${vn.getUTCFullYear()}`;
}

/** Câu báo khi bị chặn đặt phòng vì để quá nhiều đơn giữ phòng hết hạn (409 TOO_MANY_EXPIRED_HOLDS, `retryAt` trong `details`). */
export function tooManyExpiredHoldsMessage(retryAtIso: string | undefined) {
  const retryAt = formatRetryAt(retryAtIso);
  return retryAt
    ? `Bạn đã để nhiều đơn hết hạn không thanh toán. Bạn có thể đặt phòng lại sau ${retryAt}.`
    : 'Bạn đã để nhiều đơn hết hạn không thanh toán nên tạm thời chưa đặt phòng được. Vui lòng thử lại sau.';
}

export const formatVnd = (value: number) => `${Math.round(value).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} ₫`;

/** `YYYY-MM-DD` theo giờ máy (không dùng toISOString vì có thể lệch ngày). */
export function dateInput(daysFromToday = 0) {
  return addDays(toDate(new Date()), daysFromToday);
}

export function toDate(date: Date) {
  return `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(2, '0')}-${`${date.getDate()}`.padStart(2, '0')}`;
}

export function addDays(date: string, days: number) {
  const next = new Date(`${date}T00:00:00`);
  next.setDate(next.getDate() + days);
  return toDate(next);
}

export function nightsBetween(checkIn: string, checkOut: string) {
  return Math.round((new Date(`${checkOut}T00:00:00`).getTime() - new Date(`${checkIn}T00:00:00`).getTime()) / 86_400_000);
}

/** `YYYY-MM-DD` → "dd/MM/yyyy". */
export function formatDate(date: string) {
  const [year, month, day] = date.split('-');
  return `${day}/${month}/${year}`;
}

/** Khung giờ đến một tiếng từ giờ nhận phòng tới 23:00, như arrivalWindows của web; giá trị là giờ bắt đầu "HH:mm". */
export function arrivalWindows(checkInTime: string | null | undefined) {
  const start = Number((checkInTime ?? '14:00').slice(0, 2)) || 14;
  return Array.from({ length: Math.max(1, 24 - start) }, (_, i) => {
    const hour = String(start + i).padStart(2, '0');
    return { value: `${hour}:00`, label: `${hour}:00 – ${String((start + i + 1) % 24).padStart(2, '0')}:00` };
  });
}

/** "dd/MM/yyyy" → "YYYY-MM-DD"; chuỗi rỗng → null (xóa); sai định dạng → undefined. */
export function parseDate(input: string): string | null | undefined {
  if (!input.trim()) return null;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(input.trim());
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : undefined;
}

/** Lưu trú khi khách chưa chọn: nhận hôm nay, trả ngày mai (như Traveloka); điểm đến mặc định cho màn cần một điểm đến. */
export function defaultStay(): Stay {
  return { destination: DEFAULT_DESTINATION, checkIn: dateInput(0), checkOut: dateInput(1), guests: 2, rooms: 1 };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Route params là chuỗi; giá trị thiếu hoặc sai thì lấy theo lưu trú mặc định. */
export function stayFromParams(params: Record<string, string | string[] | undefined>): Stay {
  const one = (key: string) => (Array.isArray(params[key]) ? params[key][0] : params[key]) as string | undefined;
  const fallback = defaultStay();
  const checkIn = one('checkIn');
  const checkOut = one('checkOut');
  const validDates = !!checkIn && !!checkOut && DATE.test(checkIn) && DATE.test(checkOut) && nightsBetween(checkIn, checkOut) > 0;
  const count = (key: string, def: number) => {
    const n = Number(one(key));
    return Number.isInteger(n) && n >= 1 ? n : def;
  };
  return {
    destination: one('destination')?.trim() || fallback.destination,
    checkIn: validDates ? checkIn : fallback.checkIn,
    checkOut: validDates ? checkOut : fallback.checkOut,
    guests: count('guests', fallback.guests),
    rooms: count('rooms', fallback.rooms),
  };
}

export const bookingStatusLabel: Record<BookingStatus, string> = {
  PENDING: 'Chờ thanh toán',
  CONFIRMED: 'Đã xác nhận',
  CHECKED_IN: 'Đang lưu trú',
  COMPLETED: 'Đã hoàn tất',
  CANCELLED: 'Đã hủy',
  NO_SHOW: 'Không đến',
  EXPIRED: 'Hết hạn giữ chỗ',
};

export type BookingItem = { roomTypeId: string; rooms: number };

/** `items=<roomTypeId>:<rooms>,…`: several room types of one hotel in one booking, like `?items=` on the web. */
export function bookingItemsParam(items: BookingItem[]) {
  return items.map((item) => `${item.roomTypeId}:${item.rooms}`).join(',');
}

/** The booking screen's room types: `items`, or the older `roomTypeId` with the stay's `rooms` read as one item. */
export function bookingItemsFromParams(params: Record<string, string | string[] | undefined>): BookingItem[] {
  const one = (key: string) => (Array.isArray(params[key]) ? params[key][0] : params[key]) as string | undefined;
  const raw = one('items');
  if (!raw) {
    const roomTypeId = one('roomTypeId');
    return roomTypeId ? [{ roomTypeId, rooms: Math.max(1, Number(one('rooms')) || 1) }] : [];
  }
  return raw
    .split(',')
    .map((part) => {
      const [roomTypeId, rooms] = part.split(':');
      return { roomTypeId: roomTypeId?.trim() ?? '', rooms: Math.floor(Number(rooms)) };
    })
    .filter((item) => item.roomTypeId && item.rooms > 0);
}

/** "2 × Deluxe, 1 × Suite" for a booking of one or several room types. */
export const itemsLabel = (items: { rooms: number; roomType: { name: string } }[]) =>
  items.map((item) => `${item.rooms} × ${item.roomType.name}`).join(', ');
