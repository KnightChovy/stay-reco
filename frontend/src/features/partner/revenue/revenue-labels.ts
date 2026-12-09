import type { RevenueLineType, RevenueScope, SettlementStatus } from "@stayreco/shared";
import type { StatusTone } from "../lib/labels";

/** Vietnamese labels of the revenue statement (docs/api/partner-dashboard.md §4.9, money-rules §5.6). */

type Labelled = { label: string; tone: StatusTone; hint: string };

export const recognitionTypeLabels: Record<RevenueLineType, Labelled> = {
  STAY: { label: "Lưu trú", tone: "success", hint: "Ghi nhận khi khách trả phòng" },
  NO_SHOW: { label: "Không đến", tone: "warning", hint: "Khách sạn giữ tiền phòng, vẫn tính hoa hồng nền tảng" },
  CANCELLATION_FEE: { label: "Phí huỷ", tone: "info", hint: "Phần khách sạn giữ lại khi khách huỷ, có tính hoa hồng nền tảng trên phần này" },
  HOTEL_CANCELLED: { label: "KS huỷ (không có phòng)", tone: "danger", hint: "Hoàn toàn bộ cho khách, vẫn tính hoa hồng nền tảng" },
  ADJUSTMENT: { label: "Điều chỉnh", tone: "danger", hint: "Hoàn tiền do khiếu nại, quyết định sau kỳ đã ghi nhận" },
};

export const settlementLabels: Record<SettlementStatus, Labelled> = {
  SETTLED: { label: "Đã vào ví", tone: "success", hint: "Đã chuyển sang số dư khả dụng, rút được" },
  HOLDING: { label: "Đang giữ", tone: "info", hint: "Trong thời gian giữ sau khi ghi nhận" },
  DISPUTE_HOLD: { label: "Giữ do khiếu nại", tone: "warning", hint: "Chưa quyết toán cho tới khi StayReco xử lý xong" },
};

export const scopeLabels: Record<RevenueScope, string> = {
  RECOGNIZED: "Đã ghi nhận",
  UPCOMING: "Sắp ghi nhận",
};
