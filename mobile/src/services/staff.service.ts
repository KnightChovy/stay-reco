import type {
  AlertListQuery,
  AlertSettings,
  AssistantMessage,
  HotelAlert,
  HotelConversation,
  HotelConversationListQuery,
  HotelConversationSummary,
  ActionItemList,
  AddBookingAddOnInput,
  APIResponse,
  AvailabilityDay,
  AvailabilityQuery,
  OccupancyForecast,
  PricingRule,
  RoomType,
  RoomTypeListing,
  Booking,
  BookingSummary,
  CancelForNoRoomInput,
  CheckInInput,
  CheckOutInput,
  CheckOutQuote,
  ForwardRefundInput,
  HotelAddOn,
  HotelBookingsQuery,
  HotelSummary,
  HotelTodayStats,
  PageMeta,
  Promotion,
  PromotionListQuery,
  RejectChangeInput,
  Room,
  RoomListQuery,
  RoomOptions,
} from "@stayreco/shared";
import { apiService } from "./ApiService";

/** Khách sạn nhân viên được phân công (cùng endpoint với StaffHotelProvider bên web). */
export const getMyHotels = async () => {
  const { data } = await apiService.get<APIResponse<HotelSummary[]>>("/me/hotels");
  return data.data;
};

// Cùng endpoint với frontend/src/services/staff.service.ts (docs/api/staff.md).

/** Danh sách đơn của khách sạn; hàng đợi hoàn tiền là `paymentStatus: ['REFUND_PENDING']`. */
export const getHotelBookings = async (hotelId: string, params: Partial<HotelBookingsQuery> = {}) => {
  const { data } = await apiService.get<APIResponse<BookingSummary[]>>(`/hotels/${hotelId}/bookings`, {
    params,
    // `status` lặp key (`?status=A&status=B`), không dùng `status[]`.
    paramsSerializer: { indexes: null },
  });
  return { bookings: data.data, meta: data.meta as PageMeta };
};

/** Token QR trên voucher có dấu chấm, mã đơn thì không: cùng quy ước với trang web. */
export const toLookup = (raw: string) => (raw.includes(".") ? { qrToken: raw } : { code: raw });

/** Mã đơn gõ tại quầy (có hoặc không dấu gạch) hoặc token QR trên voucher, đúng một trong hai. */
export const lookupBooking = async (hotelId: string, query: { code?: string; qrToken?: string }) => {
  const { data } = await apiService.get<APIResponse<Booking>>(`/hotels/${hotelId}/bookings/lookup`, { params: query });
  return data.data;
};

/** Phòng đang giữ cho đơn và các phòng trống khác cùng hạng (BR-10). */
export const getRoomOptions = async (bookingId: string) => {
  const { data } = await apiService.get<APIResponse<RoomOptions>>(`/bookings/${bookingId}/room-options`);
  return data.data;
};

export const checkInBooking = async (bookingId: string, input: CheckInInput = {}) => {
  const { data } = await apiService.post<APIResponse<Booking>>(`/bookings/${bookingId}/check-in`, input);
  return data.data;
};

/** Trả phòng ngay lúc này nghĩa là gì: trả sớm, phí trả muộn, số tiền đã thanh toán. */
export const getCheckOutQuote = async (bookingId: string) => {
  const { data } = await apiService.get<APIResponse<CheckOutQuote>>(`/bookings/${bookingId}/check-out-quote`);
  return data.data;
};

export const checkOutBooking = async (bookingId: string, input: CheckOutInput = {}) => {
  const { data } = await apiService.post<APIResponse<Booking>>(`/bookings/${bookingId}/check-out`, input);
  return data.data;
};

/** Khách sạn không có phòng cho khách: hoàn 100% vào ví khách, khách sạn vẫn chịu hoa hồng. Chỉ đơn CONFIRMED đã PAID. */
export const cancelForNoRoom = async (bookingId: string, input: CancelForNoRoomInput) => {
  const { data } = await apiService.post<APIResponse<Booking>>(`/bookings/${bookingId}/cancel-for-no-room`, input);
  return data.data;
};

export const markNoShow = async (bookingId: string) => {
  const { data } = await apiService.post<APIResponse<Booking>>(`/bookings/${bookingId}/no-show`);
  return data.data;
};

export const acceptBookingChange = async (bookingId: string) => {
  const { data } = await apiService.post<APIResponse<Booking>>(`/bookings/${bookingId}/accept-change`);
  return data.data;
};

export const rejectBookingChange = async (bookingId: string, input: RejectChangeInput) => {
  const { data } = await apiService.post<APIResponse<Booking>>(`/bookings/${bookingId}/reject-change`, input);
  return data.data;
};

/** Staff có quyền REFUND chuyển yêu cầu hoàn tiền của khách lên partner kèm ghi chú. */
export const forwardRefund = async (bookingId: string, input: ForwardRefundInput) => {
  const { data } = await apiService.post<APIResponse<Booking>>(`/bookings/${bookingId}/forward-refund`, input);
  return data.data;
};

export const getActionItems = async (hotelId: string) => {
  const { data } = await apiService.get<APIResponse<ActionItemList>>(`/hotels/${hotelId}/action-items`);
  return data.data;
};

export const getTodayStats = async (hotelId: string) => {
  const { data } = await apiService.get<APIResponse<HotelTodayStats>>(`/hotels/${hotelId}/stats/today`);
  return data.data;
};

/** Danh sách phòng của khách sạn, lọc theo trạng thái. */
export const getRooms = async (hotelId: string, params: Partial<RoomListQuery> = {}) => {
  const { data } = await apiService.get<APIResponse<Room[]>>(`/hotels/${hotelId}/rooms`, { params });
  return data.data;
};

/**
 * Lễ tân (FRONT_DESK) khoá/mở khoá như chủ khách sạn. Khách đã đặt được tự dời sang phòng trống cùng hạng; hết phòng thì
 * 409 ROOM_LOCK_SHORTAGE, gửi lại với `force: true` để vẫn khoá. `force` chưa có trong LockRoomInput của @stayreco/shared.
 */
export const lockRoom = async (roomId: string, input: { reason?: string; force?: boolean }) => {
  const { data } = await apiService.post<APIResponse<Room>>(`/rooms/${roomId}/lock`, input);
  return data.data;
};

export const unlockRoom = async (roomId: string) => {
  const { data } = await apiService.post<APIResponse<Room>>(`/rooms/${roomId}/unlock`);
  return data.data;
};

/** Phòng đã dọn xong: `CLEANING` → `AVAILABLE` (quyền FRONT_DESK). */
export const cleanRoom = async (roomId: string) => {
  const { data } = await apiService.post<APIResponse<Room>>(`/rooms/${roomId}/clean`);
  return data.data;
};

/** Ưu đãi của khách sạn, chỉ đọc: lễ tân trả lời khách; chủ khách sạn tạo, đơn đặt tự áp dụng. */
export const getHotelPromotions = async (hotelId: string, params: Partial<PromotionListQuery> = {}) => {
  const { data } = await apiService.get<APIResponse<Promotion[]>>(`/hotels/${hotelId}/promotions`, { params });
  return { promotions: data.data, meta: data.meta as PageMeta };
};

export const getRoomTypes = async (hotelId: string) => {
  const { data } = await apiService.get<APIResponse<RoomType[]>>(`/hotels/${hotelId}/room-types`);
  return data.data;
};

/** Số phòng còn bán mỗi đêm theo hạng phòng. */
export const getAvailability = async (hotelId: string, params: AvailabilityQuery) => {
  const { data } = await apiService.get<APIResponse<AvailabilityDay[]>>(`/hotels/${hotelId}/availability`, { params });
  return data.data;
};

/** Quy tắc giá, staff chỉ xem; ưu tiên cao nhất trước. */
export const getPricingRules = async (hotelId: string) => {
  const { data } = await apiService.get<APIResponse<PricingRule[]>>(`/hotels/${hotelId}/pricing-rules`);
  return data.data;
};

/** Giá từng đêm như khách đặt hôm nay phải trả (cùng bộ tính giá với tìm kiếm). */
export const getNightlyPrices = async (roomTypeId: string, checkIn: string, checkOut: string) => {
  const { data } = await apiService.get<APIResponse<RoomTypeListing>>(`/room-types/${roomTypeId}/listing`, {
    params: { checkIn, checkOut, guests: 1, rooms: 1 },
  });
  return data.data.offer?.nightlyPrices ?? [];
};

export const getOccupancyForecast = async (hotelId: string, days?: number) => {
  const { data } = await apiService.get<APIResponse<OccupancyForecast>>(`/hotels/${hotelId}/stats/occupancy-forecast`, {
    params: days ? { days } : undefined,
  });
  return data.data;
};

/** Danh mục dịch vụ của khách sạn (đang bán trước). */
export const getHotelAddOns = async (hotelId: string) => {
  const { data } = await apiService.get<APIResponse<HotelAddOn[]>>(`/hotels/${hotelId}/add-ons`);
  return data.data;
};

/** Dịch vụ khách dùng trong kỳ lưu trú, thu tại quầy khi trả phòng (quyền FRONT_DESK). */
export const addBookingAddOn = async (bookingId: string, input: AddBookingAddOnInput) => {
  const { data } = await apiService.post<APIResponse<Booking>>(`/bookings/${bookingId}/add-ons`, input);
  return data.data;
};

/** Chỉ bỏ được dòng `FRONT_DESK`. */
export const removeBookingAddOn = async (bookingId: string, lineId: string) => {
  const { data } = await apiService.delete<APIResponse<Booking>>(`/bookings/${bookingId}/add-ons/${lineId}`);
  return data.data;
};

// ── Hộp thư khách (docs/api/assistant.md "Hand-over to hotel staff"), như frontend/src/services/inbox.service.ts ──
const inbox = (hotelId: string) => `/hotels/${hotelId}/conversations`;

export const getInbox = async (hotelId: string, params: Partial<HotelConversationListQuery>) => {
  const { data } = await apiService.get<APIResponse<HotelConversationSummary[]>>(inbox(hotelId), { params });
  return { conversations: data.data, meta: data.meta as PageMeta };
};

export const getInboxConversation = async (hotelId: string, conversationId: string) => {
  const { data } = await apiService.get<APIResponse<HotelConversation>>(`${inbox(hotelId)}/${conversationId}`);
  return data.data;
};

/** Nhận xử lý / trả lại trợ lý AI / kết thúc; chỉ nhân viên có quyền CUSTOMER_CARE. */
export const inboxAction = async (hotelId: string, conversationId: string, action: "take-over" | "release" | "close") => {
  const { data } = await apiService.post<APIResponse<HotelConversation>>(`${inbox(hotelId)}/${conversationId}/${action}`);
  return data.data;
};

export const replyToConversation = async (hotelId: string, conversationId: string, content: string) => {
  const { data } = await apiService.post<APIResponse<AssistantMessage>>(`${inbox(hotelId)}/${conversationId}/messages`, { content });
  return data.data;
};

// ── Cảnh báo bất thường (SRS 3.8.4), như frontend/src/services/care.service.ts ──
export const getAlerts = async (hotelId: string, params: Partial<AlertListQuery>) => {
  const { data } = await apiService.get<APIResponse<HotelAlert[]>>(`/hotels/${hotelId}/alerts`, { params });
  return { items: data.data, meta: data.meta as PageMeta };
};

export const getAlertSettings = async (hotelId: string) => {
  const { data } = await apiService.get<APIResponse<AlertSettings>>(`/hotels/${hotelId}/alert-settings`);
  return data.data;
};

export const takeAlert = async (alertId: string) => {
  const { data } = await apiService.post<APIResponse<HotelAlert>>(`/alerts/${alertId}/take`);
  return data.data;
};

export const resolveAlert = async (alertId: string, note: string) => {
  const { data } = await apiService.post<APIResponse<HotelAlert>>(`/alerts/${alertId}/resolve`, { note });
  return data.data;
};
