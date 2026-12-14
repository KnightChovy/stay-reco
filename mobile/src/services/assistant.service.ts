import { Platform } from "react-native";
import { fetch as expoFetch } from "expo/fetch";
import type { APIResponse, AssistantMessage, AssistantReply, Booking, Conversation, ConversationSummary, EscalateConversationInput } from "@stayreco/shared";
import { BOOKING_LIMITS } from "@stayreco/shared";
import { tooManyExpiredHoldsMessage } from "@/lib/stay";
import { isAxiosError } from "axios";
import { apiService, refreshSession, session } from "./ApiService";

/**
 * Trợ lý đặt phòng của khách (docs/api/assistant.md), cùng endpoint với frontend/src/services/assistant.service.ts.
 * Một câu trả lời có thể mất vài chục giây (model tìm phòng, tính giá) nên hai lệnh gửi có timeout 90s.
 */
const REPLY_TIMEOUT_MS = 90_000;

export const getConversations = async () => {
  const { data } = await apiService.get<APIResponse<ConversationSummary[]>>("/me/conversations");
  return data.data;
};

export const getConversation = async (conversationId: string) => {
  const { data } = await apiService.get<APIResponse<Conversation>>(`/conversations/${conversationId}`);
  return data.data;
};

/** Mở cuộc trò chuyện mới bằng tin nhắn đầu tiên. */
export const startConversation = async (content: string) => {
  const { data } = await apiService.post<APIResponse<AssistantReply>>(
    "/me/conversations",
    { content, channel: "MOBILE" },
    { timeout: REPLY_TIMEOUT_MS },
  );
  return data.data;
};

export const sendMessage = async (conversationId: string, content: string) => {
  const { data } = await apiService.post<APIResponse<AssistantReply>>(
    `/conversations/${conversationId}/messages`,
    { content },
    { timeout: REPLY_TIMEOUT_MS },
  );
  return data.data;
};

export type StreamHandlers = {
  /** Trợ lý đang làm gì (tìm phòng, tính giá…) trong lúc chạy công cụ. */
  onStatus: (text: string) => void;
  /** Đoạn tiếp theo của câu trả lời. */
  onDelta: (text: string) => void;
  /** Bỏ chữ đã hiện: model quyết định gọi thêm công cụ. */
  onReset: () => void;
};

/** Giống lỗi axios để chatErrorMessage đọc như nhau. */
const streamError = (status: number, data: unknown) => Object.assign(new Error("Assistant stream failed"), { response: { status, data } });

const openStream = (path: string, content: string, withChannel: boolean) =>
  // fetch của RN không đọc được luồng; expo/fetch thì được (web dùng fetch của trình duyệt).
  (Platform.OS === "web" ? fetch : expoFetch)(`${apiService.defaults.baseURL}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      "X-Client-Type": "mobile",
      ...(session.accessToken ? { Authorization: `Bearer ${session.accessToken}` } : {}),
    },
    body: JSON.stringify(withChannel ? { content, channel: "MOBILE" } : { content }),
  });

/**
 * Gửi một tin và đọc câu trả lời trong lúc nó được viết (`POST …/stream`, server-sent events), như streamMessage của
 * web: trạng thái khi công cụ chạy, chữ từng đoạn, rồi câu trả lời đã lưu (giá trị trả về). Hết hạn đăng nhập thì
 * làm mới token một lần rồi gửi lại.
 */
export async function streamReply(conversationId: string | null, content: string, handlers: StreamHandlers): Promise<AssistantReply> {
  const path = conversationId ? `/conversations/${conversationId}/messages/stream` : "/me/conversations/stream";
  let res = await openStream(path, content, !conversationId);
  if (res.status === 401 && session.refreshToken) {
    await refreshSession();
    res = await openStream(path, content, !conversationId);
  }
  if (!res.ok || !res.body) throw streamError(res.status, await res.json().catch(() => ({})));

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let end: number;
    while ((end = buffer.indexOf("\n\n")) !== -1) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const event = /^event: (.*)$/m.exec(block)?.[1];
      const raw = /^data: (.*)$/m.exec(block)?.[1];
      if (!event || raw === undefined) continue;
      const data = JSON.parse(raw) as Record<string, unknown>;
      if (event === "status") handlers.onStatus(String(data.text ?? ""));
      else if (event === "delta") handlers.onDelta(String(data.text ?? ""));
      else if (event === "reset") handlers.onReset();
      else if (event === "done") return data as unknown as AssistantReply;
      else if (event === "error") throw streamError(Number(data.status) || 500, data);
    }
  }
  throw streamError(0, { message: "Kết nối bị ngắt trước khi trợ lý trả lời xong." });
}

/** 👍 hoặc 👎 cho một câu trả lời; null là bỏ chọn. */
export const rateMessage = async (conversationId: string, messageId: string, value: "UP" | "DOWN" | null) => {
  const { data } = await apiService.put<APIResponse<AssistantMessage>>(`/conversations/${conversationId}/messages/${messageId}/feedback`, { value });
  return data.data;
};

/** Khách tự bấm "Xác nhận đặt phòng": tạo đơn PENDING như `POST /bookings`, sau đó thanh toán. */
export const confirmProposal = async (conversationId: string, proposalId: string) => {
  const { data } = await apiService.post<APIResponse<Booking>>(`/conversations/${conversationId}/confirm-booking`, { proposalId });
  return data.data;
};

/** Khách tự bấm "Xác nhận huỷ": hoàn 0đ thì huỷ ngay; có tiền hoàn thì thành yêu cầu chờ khách sạn duyệt. */
export const confirmCancellation = async (conversationId: string, proposalId: string) => {
  const { data } = await apiService.post<APIResponse<Booking>>(`/conversations/${conversationId}/confirm-cancellation`, { proposalId });
  return data.data;
};

/** Lỗi axios hoặc lỗi của streamReply (cùng dạng `response.data`). */
const errorBody = (error: unknown) => (error as { response?: { data?: { code?: string; message?: string; details?: { field?: string; message: string }[] } } } | null)?.response?.data;
/**
 * "Gặp nhân viên": chuyển cuộc trò chuyện cho nhân viên khách sạn. Trợ lý im lặng, tin nhắn sau của khách chờ nhân viên,
 * câu trả lời của họ về dạng tin `STAFF`. Bỏ `hotelId` được khi cuộc trò chuyện đã có khách sạn.
 */
export const escalateConversation = async (conversationId: string, input: EscalateConversationInput) => {
  const { data } = await apiService.post<APIResponse<Conversation>>(`/conversations/${conversationId}/escalate`, input);
  return data.data;
};

const errorCode = (error: unknown) => errorBody(error)?.code;

/** Lỗi của trợ lý theo lời khách cần đọc; cùng nội dung với frontend/src/features/assistant/lib/chat-errors.ts. */
export function chatErrorMessage(error: unknown): string {
  switch (errorCode(error)) {
    case "AI_UNAVAILABLE":
      return "Trợ lý AI đang tạm nghỉ. Bạn vẫn có thể tìm và đặt phòng như bình thường.";
    case "AI_BUDGET_EXCEEDED":
      return "Bạn đã dùng hết lượt trò chuyện với trợ lý trong tháng này. Lượt mới có vào đầu tháng sau.";
    case "AI_REFUSED":
      return "Trợ lý không trả lời được câu này. Bạn thử hỏi theo cách khác nhé.";
    case "CONVERSATION_NOT_FOUND":
      return "Không tìm thấy cuộc trò chuyện này. Hãy bắt đầu cuộc trò chuyện mới.";
    case "BOOKING_PROPOSAL_INVALID":
      return "Đề xuất này đã được đặt hoặc đã hết hạn (30 phút). Nhắn trợ lý báo giá lại nhé.";
    case "BOOKING_PROPOSAL_NOT_FOUND":
      return "Không tìm thấy đề xuất đặt phòng này.";
    case "BOOKING_PRICE_CHANGED":
      return "Giá phòng vừa thay đổi. Nhắn trợ lý báo giá lại để xem giá mới.";
    case "CONVERSATION_STATUS_CONFLICT":
      return "Cuộc trò chuyện này đã được chuyển cho nhân viên hoặc đã kết thúc. Bạn có thể bắt đầu cuộc trò chuyện mới.";
    case "VALIDATION_ERROR":
      if (isAxiosError(error) && /hotelId/.test(JSON.stringify(error.response?.data ?? "")))
        return "Hãy hỏi trợ lý về khách sạn bạn quan tâm trước, rồi bấm “Gặp nhân viên”.";
      return "Thông tin gửi đi chưa hợp lệ.";
    case "UNPAID_BOOKINGS_LIMIT":
      return "Bạn đang có 2 đơn chưa thanh toán. Thanh toán hoặc hủy một đơn ở mục Chuyến đi rồi đặt tiếp nhé.";
    case "ROOM_SOLD_OUT":
      return "Hạng phòng này vừa hết. Nhắn trợ lý tìm phòng khác nhé.";
    case "TOO_MANY_EXPIRED_HOLDS":
      return tooManyExpiredHoldsMessage(errorBody(error)?.details?.find((d) => d.field === "retryAt")?.message);
    case "UNPAID_BOOKINGS_LIMIT":
      return `Bạn đang có ${BOOKING_LIMITS.maxUnpaid} đơn chưa thanh toán. Vui lòng thanh toán hoặc hủy một đơn trước khi đặt thêm.`;
    default:
      if (isAxiosError(error) && error.code === "ECONNABORTED") return "Trợ lý trả lời quá lâu. Tin nhắn chưa được lưu, bạn gửi lại nhé.";
      return (
        errorBody(error)?.message ||
        "Không gửi được tin nhắn. Tin nhắn chưa được lưu, bạn gửi lại nhé."
      );
  }
}

export const isConversationNotFound = (error: unknown) => errorCode(error) === "CONVERSATION_NOT_FOUND";
