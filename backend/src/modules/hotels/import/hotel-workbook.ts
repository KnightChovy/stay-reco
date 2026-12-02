import type { CellValue } from 'exceljs';

/**
 * The onboarding workbook (decisions I1–I6): one layout shared by the template and the reader, so they never drift.
 * Labels are Vietnamese, for the partner. Single-record sheets have one field per row: column A holds the field key
 * (hidden), B the label, C the value, D an example. Table sheets have one item per row from row 2, columns in order.
 */
export const SHEET = {
  guide: 'Hướng dẫn',
  hotel: 'Khách sạn',
  roomTypes: 'Loại phòng',
  rooms: 'Phòng',
  verification: 'Xác minh',
  catalog: 'Danh mục',
  bedTypes: 'Danh mục giường',
} as const;

/** How a cell is read: free text, a whole number, a decimal, an amount in dong, or a time "HH:mm". */
export type FieldKind = 'text' | 'int' | 'decimal' | 'money' | 'time';

export interface Field {
  key: string;
  label: string;
  kind?: FieldKind;
  required?: boolean;
  hint?: string;
  example?: string | number;
}

export const HOTEL_FIELDS: Field[] = [
  {
    key: 'name',
    label: 'Tên khách sạn',
    required: true,
    example: 'StayReco Demo Riverside',
  },
  {
    key: 'description',
    label: 'Mô tả',
    example: 'Khách sạn 3 sao bên bờ sông Hàn, cách cầu Rồng 5 phút đi bộ.',
  },
  {
    key: 'address',
    label: 'Địa chỉ',
    required: true,
    example: '12 Bạch Đằng, Hải Châu',
  },
  { key: 'city', label: 'Thành phố', required: true, example: 'Đà Nẵng' },
  {
    key: 'country',
    label: 'Quốc gia',
    hint: 'Để trống: Vietnam',
    example: 'Vietnam',
  },
  {
    key: 'latitude',
    label: 'Vĩ độ',
    kind: 'decimal',
    hint: 'Nhập cùng kinh độ',
    example: 16.0678,
  },
  { key: 'longitude', label: 'Kinh độ', kind: 'decimal', example: 108.2245 },
  { key: 'starRating', label: 'Hạng sao (1–5)', kind: 'int', example: 3 },
  { key: 'phone', label: 'Điện thoại khách sạn', example: '0236 3888 999' },
  {
    key: 'email',
    label: 'Email khách sạn',
    required: true,
    example: 'lienhe@demo-riverside.vn',
  },
  {
    key: 'website',
    label: 'Website',
    hint: 'Bắt đầu bằng http:// hoặc https://',
    example: 'https://demo-riverside.vn',
  },
  {
    key: 'checkInTime',
    label: 'Giờ nhận phòng (HH:mm)',
    kind: 'time',
    example: '14:00',
  },
  {
    key: 'checkOutTime',
    label: 'Giờ trả phòng (HH:mm)',
    kind: 'time',
    example: '12:00',
  },
  {
    key: 'totalRooms',
    label: 'Tổng số phòng',
    kind: 'int',
    required: true,
    example: 20,
  },
  {
    key: 'basePrice',
    label: 'Giá gốc mỗi đêm (VND)',
    kind: 'money',
    required: true,
    example: 800000,
  },
  {
    key: 'freeCancellationDays',
    label: 'Huỷ miễn phí trước nhận phòng (ngày)',
    kind: 'int',
    hint: '0–30; để trống cả hai ô huỷ: dùng chính sách mặc định',
    example: 1,
  },
  {
    key: 'cancellationFeePercent',
    label: 'Phí huỷ sau hạn (%)',
    kind: 'decimal',
    example: 100,
  },
  {
    key: 'lateGraceMinutes',
    label: 'Trả phòng muộn: miễn phí (phút)',
    kind: 'int',
    hint: 'Bốn ô trả phòng muộn: nhập đủ hoặc để trống cả bốn',
    example: 30,
  },
  {
    key: 'lateCutoffTime',
    label: 'Trả phòng muộn: mốc giờ (HH:mm)',
    kind: 'time',
    example: '18:00',
  },
  {
    key: 'lateBeforeCutoffPercent',
    label: 'Trả phòng muộn: phí trước mốc (% giá đêm)',
    kind: 'int',
    example: 50,
  },
  {
    key: 'lateAfterCutoffPercent',
    label: 'Trả phòng muộn: phí sau mốc (% giá đêm)',
    kind: 'int',
    example: 100,
  },
  {
    key: 'policy.children',
    label: 'Chính sách trẻ em',
    example: 'Trẻ dưới 6 tuổi ở miễn phí khi dùng giường có sẵn.',
  },
  {
    key: 'policy.pets',
    label: 'Chính sách thú cưng',
    example: 'Không nhận thú cưng.',
  },
  {
    key: 'policy.smoking',
    label: 'Chính sách hút thuốc',
    example: 'Không hút thuốc trong phòng.',
  },
  {
    key: 'policy.other',
    label: 'Chính sách khác',
    example: 'Xuất trình CCCD khi nhận phòng.',
  },
];

export const VERIFICATION_FIELDS: Field[] = [
  {
    key: 'legal.legalName',
    label: 'Tên pháp nhân',
    required: true,
    example: 'Công ty TNHH Du lịch Sông Hàn',
  },
  {
    key: 'legal.taxCode',
    label: 'Mã số thuế',
    required: true,
    hint: '10 hoặc 13 số (0123456789-001)',
    example: '0401234567',
  },
  {
    key: 'legal.businessType',
    label: 'Loại hình doanh nghiệp',
    required: true,
    example: 'Công ty TNHH',
  },
  {
    key: 'legal.representativeName',
    label: 'Người đại diện',
    required: true,
    example: 'Nguyễn Văn An',
  },
  {
    key: 'legal.representativeTitle',
    label: 'Chức vụ người đại diện',
    required: true,
    example: 'Giám đốc',
  },
  {
    key: 'legal.representativeIdNumber',
    label: 'Số CCCD/hộ chiếu người đại diện',
    required: true,
    example: '048090001234',
  },
  {
    key: 'legal.contactPhone',
    label: 'Điện thoại liên hệ',
    required: true,
    example: '0905123456',
  },
  {
    key: 'legal.notificationEmail',
    label: 'Email nhận thông báo',
    required: true,
    example: 'ketoan@demo-riverside.vn',
  },
  {
    key: 'beneficiary.bankName',
    label: 'Ngân hàng',
    required: true,
    example: 'Vietcombank',
  },
  {
    key: 'beneficiary.accountNumber',
    label: 'Số tài khoản',
    required: true,
    hint: '6–20 chữ số',
    example: '0041000123456',
  },
  {
    key: 'beneficiary.accountHolder',
    label: 'Chủ tài khoản',
    required: true,
    example: 'CONG TY TNHH DU LICH SONG HAN',
  },
  {
    key: 'property.tradeName',
    label: 'Tên thương mại cơ sở',
    required: true,
    example: 'StayReco Demo Riverside',
  },
  {
    key: 'property.propertyType',
    label: 'Loại hình lưu trú',
    required: true,
    example: 'Khách sạn',
  },
  {
    key: 'property.starRating',
    label: 'Hạng sao được công nhận (1–5)',
    kind: 'int',
    example: 3,
  },
  {
    key: 'property.physicalRooms',
    label: 'Số phòng thực tế',
    kind: 'int',
    required: true,
    example: 20,
  },
  {
    key: 'property.propertyManager',
    label: 'Người quản lý cơ sở',
    required: true,
    example: 'Trần Thị Bình',
  },
  {
    key: 'property.licensedAddress',
    label: 'Địa chỉ theo giấy phép',
    required: true,
    example: '12 Bạch Đằng, Hải Châu, Đà Nẵng',
  },
  {
    key: 'property.landmark',
    label: 'Mốc dễ nhận biết',
    example: 'Gần cầu Rồng',
  },
  {
    key: 'property.frontDeskHours',
    label: 'Giờ hoạt động lễ tân',
    example: '24/7',
  },
  { key: 'property.surveyNotes', label: 'Ghi chú khảo sát', example: '' },
];

export const ROOM_TYPE_COLUMNS: Field[] = [
  { key: 'name', label: 'Tên loại phòng', required: true },
  { key: 'description', label: 'Mô tả' },
  {
    key: 'maxOccupancy',
    label: 'Số khách tối đa',
    kind: 'int',
    required: true,
  },
  { key: 'areaSqm', label: 'Diện tích (m²)', kind: 'decimal', required: true },
  {
    key: 'basePrice',
    label: 'Giá gốc mỗi đêm (VND)',
    kind: 'money',
    required: true,
  },
  {
    key: 'beds',
    label: 'Giường',
    required: true,
    hint: 'Tên trong sheet "Danh mục giường" x số lượng, cách nhau dấu chấm phẩy',
  },
];

/**
 * Sheet "Danh mục": the amenities ticked rather than typed. One amenity per row (name, group), then a tick column for
 * the hotel and one per room type: the n-th room type column is the room type of row n + 1 of "Loại phòng", whose
 * header shows that name by formula.
 */
export const CATALOG = {
  nameColumn: 1,
  groupColumn: 2,
  hotelColumn: 3,
  firstRoomTypeColumn: 4,
  roomTypeColumns: 20,
  nameHeader: 'Tiện ích',
  groupHeader: 'Nhóm',
  hotelHeader: 'Khách sạn',
} as const;

export const TICK = '✓';
/** What reads as ticked: the ✓ of the drop-down, or what people type when they have no ✓ key. */
const TICKED = new Set(['✓', '✔', '☑', 'x', 'có', 'co', 'true', '1', 'yes']);
export const isTicked = (text: string) => TICKED.has(text.trim().toLowerCase());

export const ROOM_COLUMNS: Field[] = [
  {
    key: 'roomType',
    label: 'Loại phòng',
    required: true,
    hint: 'Tên đúng như sheet Loại phòng',
  },
  {
    key: 'rooms',
    label: 'Số phòng',
    required: true,
    hint: 'Ví dụ 101-110, 115',
  },
  { key: 'floor', label: 'Tầng', kind: 'int' },
  { key: 'notes', label: 'Ghi chú' },
];

/** The column letter of a 1-based column number (1 → A). Tables have few columns, so one letter is enough. */
export const columnLetter = (n: number) => String.fromCharCode(64 + n);

/**
 * The text of a cell as the partner sees it, whatever exceljs made of it: numbers, rich text, hyperlinks and formula
 * results become plain text; a time typed in a time-formatted cell (stored as a date on 30/12/1899) becomes "HH:mm".
 */
export function cellText(value: CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (value instanceof Date) {
    const hh = String(value.getUTCHours()).padStart(2, '0');
    const mm = String(value.getUTCMinutes()).padStart(2, '0');
    return value.getUTCFullYear() <= 1900
      ? `${hh}:${mm}`
      : value.toISOString().slice(0, 10);
  }
  if ('richText' in value)
    return value.richText
      .map((r) => r.text)
      .join('')
      .trim();
  if ('text' in value && typeof value.text === 'string')
    return value.text.trim();
  if ('result' in value) return cellText(value.result ?? null);
  return '';
}
