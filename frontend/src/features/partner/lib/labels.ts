import { format } from 'date-fns';
import { vi } from 'date-fns/locale';
import type {
  AccountStatus,
  BookingStatus,
  DayOfWeek,
  DocumentType,
  HotelStatus,
  HotelSummary,
  PaymentStatus,
  PayoutStatus,
  PriceAdjustmentType,
  RoomStatus,
  StaffPermission,
  VerificationRequestType,
  VerificationStatus,
  WalletTxnType,
} from '@stayreco/shared';

/** Badge classes built from the semantic status tokens in globals.css. */
export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'muted';

export const toneClasses: Record<StatusTone, string> = {
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  info: 'bg-info-soft text-info',
  muted: 'bg-muted text-muted-foreground',
};

type Labelled = { label: string; tone: StatusTone };

export const hotelStatusLabels: Record<HotelStatus, Labelled> = {
  DRAFT: { label: 'Bản nháp', tone: 'muted' },
  PENDING_VERIFICATION: { label: 'Chờ thẩm định', tone: 'warning' },
  ACTIVE: { label: 'Đang hoạt động', tone: 'success' },
  SUSPENDED: { label: 'Tạm ngưng', tone: 'danger' },
  INACTIVE: { label: 'Ngừng hoạt động', tone: 'muted' },
};

/** The badge of one hotel: an approved hotel the owner has not put on sale is not "Đang hoạt động" for customers yet. */
export function hotelBadge(
  hotel: Pick<HotelSummary, 'status' | 'isPublished' | 'publishAt'>,
): Labelled {
  if (hotel.status !== 'ACTIVE' || hotel.isPublished)
    return hotelStatusLabels[hotel.status];
  return hotel.publishAt
    ? { label: 'Đã lên lịch mở bán', tone: 'info' }
    : { label: 'Đã duyệt, chưa mở bán', tone: 'warning' };
}

export const roomStatusLabels: Record<RoomStatus, Labelled> = {
  AVAILABLE: { label: 'Sẵn sàng', tone: 'success' },
  OCCUPIED: { label: 'Có khách', tone: 'info' },
  CLEANING: { label: 'Đang dọn', tone: 'warning' },
  MAINTENANCE: { label: 'Đang khoá', tone: 'danger' },
};

export const staffStatusLabels: Partial<Record<AccountStatus, Labelled>> = {
  ACTIVE: { label: 'Đang hoạt động', tone: 'success' },
  INVITED: { label: 'Chờ nhận lời mời', tone: 'warning' },
  DEACTIVATED: { label: 'Đã vô hiệu hoá', tone: 'muted' },
  SUSPENDED: { label: 'Bị quản trị tạm ngưng', tone: 'danger' },
};

export const staffPermissionLabels: Record<
  StaffPermission,
  { label: string; description: string }
> = {
  BOOKING: {
    label: 'Đặt phòng',
    description: 'Xem, xác nhận và cập nhật booking',
  },
  FRONT_DESK: {
    label: 'Lễ tân',
    description: 'Check-in, check-out, gán phòng',
  },
  CUSTOMER_CARE: {
    label: 'Chăm sóc khách hàng',
    description: 'Trả lời tin nhắn và yêu cầu của khách',
  },
  REFUND: { label: 'Hoàn tiền', description: 'Xử lý yêu cầu huỷ và hoàn tiền' },
  MARKETING: {
    label: 'Marketing',
    description: 'Nội dung, lịch đăng và chiến dịch',
  },
};

export const verificationStatusLabels: Record<VerificationStatus, Labelled> = {
  PENDING: { label: 'Chờ thẩm định', tone: 'warning' },
  APPROVED: { label: 'Đã duyệt', tone: 'success' },
  REJECTED: { label: 'Bị từ chối', tone: 'danger' },
  NEEDS_REVISION: { label: 'Cần bổ sung', tone: 'info' },
};

export const verificationTypeLabels: Record<VerificationRequestType, string> = {
  INITIAL: 'Xác minh lần đầu',
  UPDATE: 'Cập nhật hồ sơ',
  RENEWAL: 'Tái xác minh',
};

export const documentTypeLabels: Record<DocumentType, string> = {
  BUSINESS_LICENSE: 'Giấy chứng nhận đăng ký kinh doanh',
  FIRE_SAFETY: 'Giấy chứng nhận PCCC',
  SECURITY_CERTIFICATE: 'Giấy chứng nhận đủ điều kiện ANTT',
  ID_CARD: 'CCCD người đại diện',
  OTHER: 'Quyết định công nhận hạng sao',
};

/** Verification fields by path (`draft.missing` of the Excel import, e.g. `legal.taxCode`). */
const verificationFieldLabels: Record<string, string> = {
  'legal.legalName': 'Tên pháp nhân',
  'legal.taxCode': 'Mã số thuế',
  'legal.businessType': 'Loại hình doanh nghiệp',
  'legal.representativeName': 'Người đại diện',
  'legal.representativeTitle': 'Chức danh người đại diện',
  'legal.representativeIdNumber': 'Số CCCD / hộ chiếu',
  'legal.contactPhone': 'Điện thoại liên hệ',
  'legal.notificationEmail': 'Email nhận kết quả',
  'beneficiary.bankName': 'Ngân hàng',
  'beneficiary.accountNumber': 'Số tài khoản',
  'beneficiary.accountHolder': 'Chủ tài khoản',
  'property.tradeName': 'Tên thương mại',
  'property.propertyType': 'Loại hình lưu trú',
  'property.starRating': 'Hạng sao',
  'property.physicalRooms': 'Số phòng vật lý',
  'property.propertyManager': 'Người quản lý cơ sở',
  'property.licensedAddress': 'Địa chỉ theo giấy phép',
  'property.landmark': 'Mốc nhận diện',
  'property.frontDeskHours': 'Giờ lễ tân',
};

export function verificationFieldLabel(path: string) {
  return verificationFieldLabels[path] ?? path;
}

const moneyFormat = new Intl.NumberFormat('vi-VN', {
  style: 'currency',
  currency: 'VND',
  maximumFractionDigits: 2,
});

export function formatMoney(amount: number | null | undefined) {
  return amount == null ? '—' : moneyFormat.format(amount);
}

/** ISO string → "dd/MM/yyyy HH:mm" in the viewer's time zone (Asia/Ho_Chi_Minh for the target users). */
export function formatDateTime(iso: string | null | undefined) {
  return iso ? format(new Date(iso), 'dd/MM/yyyy HH:mm', { locale: vi }) : '—';
}

export const bookingStatusLabels: Record<BookingStatus, Labelled> = {
  PENDING: { label: 'Chờ thanh toán', tone: 'warning' },
  CONFIRMED: { label: 'Đã xác nhận', tone: 'success' },
  CHECKED_IN: { label: 'Đang lưu trú', tone: 'info' },
  COMPLETED: { label: 'Hoàn tất', tone: 'muted' },
  CANCELLED: { label: 'Đã huỷ', tone: 'danger' },
  NO_SHOW: { label: 'Không đến', tone: 'danger' },
  EXPIRED: { label: 'Hết hạn giữ chỗ', tone: 'muted' },
};

export const walletTxnTypeLabels: Record<WalletTxnType, string> = {
  BOOKING_PAYMENT: 'Tiền khách đặt phòng',
  COMMISSION: 'Phí hoa hồng nền tảng',
  REFUND: 'Hoàn tiền cho khách hủy phòng',
  SETTLEMENT: 'Tất toán: Đang chờ → Khả dụng',
  PAYOUT: 'Rút tiền về tài khoản ngân hàng',
  ADJUSTMENT: 'Điều chỉnh số dư',
  TOPUP: 'Nạp tiền vào ví',
};

/**
 * The label of one ledger movement. A settlement is written as two movements (pending −X, available +X), so a
 * settlement row shown on its own says which side it moved.
 */
export function walletTxnLabel(type: WalletTxnType, amount: number): string {
  if (type === 'SETTLEMENT') {
    return amount < 0
      ? 'Tất toán – trừ khỏi số dư đang chờ'
      : 'Tất toán – cộng vào số dư khả dụng';
  }
  return walletTxnTypeLabels[type];
}

export const payoutStatusLabels: Record<PayoutStatus, Labelled> = {
  PENDING: { label: 'Chờ xử lý', tone: 'warning' },
  PAID: { label: 'Đã chuyển', tone: 'success' },
  REJECTED: { label: 'Bị từ chối', tone: 'danger' },
  CANCELLED: { label: 'Đã huỷ', tone: 'muted' },
};

export const paymentStatusLabels: Record<PaymentStatus, Labelled> = {
  UNPAID: { label: 'Chưa thanh toán', tone: 'warning' },
  PAID: { label: 'Đã thanh toán', tone: 'success' },
  REFUND_PENDING: { label: 'Chờ hoàn tiền', tone: 'warning' },
  PARTIALLY_REFUNDED: { label: 'Hoàn một phần', tone: 'info' },
  REFUNDED: { label: 'Đã hoàn tiền', tone: 'muted' },
  FAILED: { label: 'Thanh toán thất bại', tone: 'danger' },
};

/** Events of `Booking.timeline` (docs/api/customer.md). */
export const bookingEventLabels: Record<string, string> = {
  CREATED: 'Tạo booking',
  PAID: 'Thanh toán thành công',
  EXPIRED: 'Hết hạn giữ chỗ',
  CANCEL_REQUESTED: 'Khách yêu cầu huỷ',
  REFUND_FORWARDED: 'Nhân viên chuyển yêu cầu hoàn tiền',
  REFUND_APPROVED: 'Duyệt hoàn tiền',
  REFUND_REJECTED: 'Từ chối hoàn tiền',
  CANCELLED: 'Đã huỷ',
  CHECKED_IN: 'Nhận phòng',
  COMPLETED: 'Trả phòng',
  AUTO_CHECKED_OUT: 'Hệ thống tự trả phòng',
  NO_SHOW: 'Khách không đến',
  STAY_RESTORED: 'StayReco xác nhận khách đã ở',
  TURNED_AWAY: 'StayReco xác nhận khách bị từ chối nhận phòng',
  CHANGE_REQUESTED: 'Khách yêu cầu đổi thông tin',
  CHANGE_ACCEPTED: 'Chấp nhận đổi thông tin',
  CHANGE_REJECTED: 'Từ chối đổi thông tin',
};

export const pricingRuleTypeLabels: Record<
  'SEASON' | 'EARLY_BIRD' | 'LAST_MINUTE',
  { label: string; description: string }
> = {
  SEASON: {
    label: 'Lễ, Tết, mùa cao điểm',
    description: 'Giá khác cho các đêm trong một khoảng ngày bạn chọn.',
  },
  EARLY_BIRD: {
    label: 'Khách đặt sớm',
    description: 'Khi khách đặt phòng trước ngày nhận phòng nhiều ngày.',
  },
  LAST_MINUTE: {
    label: 'Khách đặt sát ngày',
    description: 'Khi khách đặt phòng chỉ vài ngày trước ngày nhận phòng.',
  },
};

export const adjustmentTypeLabels: Record<PriceAdjustmentType, string> = {
  SET_PRICE: 'Đổi thành một giá mới',
  AMOUNT: 'Tăng hoặc giảm một số tiền',
  PERCENT: 'Tăng hoặc giảm theo phần trăm',
};

export const dayOfWeekLabels: Record<DayOfWeek, string> = {
  MON: 'Thứ 2',
  TUE: 'Thứ 3',
  WED: 'Thứ 4',
  THU: 'Thứ 5',
  FRI: 'Thứ 6',
  SAT: 'Thứ 7',
  SUN: 'Chủ nhật',
};

/** "YYYY-MM-DD" (a calendar date, no time zone) → "dd/MM/yyyy". */
export function formatDate(date: string | null | undefined) {
  if (!date) return '—';
  const [year, month, day] = date.split('-');
  return `${day}/${month}/${year}`;
}
