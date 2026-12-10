import { getApiErrorCode, getApiErrorMessage } from "@/lib/api-error";
import i18n from "@/i18n";

/**
 * The assistant's errors in the words a customer needs; the shared messages for these codes are written for the
 * marketing writer (a hotel's budget), not for a guest chatting.
 */
export function chatErrorMessage(error: unknown): string {
  switch (getApiErrorCode(error)) {
    case "AI_UNAVAILABLE":
      return i18n.t("assistant:errors.aiUnavailable");
    case "AI_BUDGET_EXCEEDED":
      return i18n.t("assistant:errors.budgetExceeded");
    case "AI_REFUSED":
      return i18n.t("assistant:errors.refused");
    case "CONVERSATION_NOT_FOUND":
      return i18n.t("assistant:errors.conversationNotFound");
    case "BOOKING_PROPOSAL_INVALID":
      return i18n.t("assistant:errors.proposalInvalid");
    case "BOOKING_PROPOSAL_NOT_FOUND":
      return i18n.t("assistant:errors.proposalNotFound");
    case "BOOKING_PRICE_CHANGED":
      return i18n.t("assistant:errors.priceChanged");
    case "CONVERSATION_STATUS_CONFLICT":
      return i18n.t("assistant:errors.statusConflict");
    case "VALIDATION_ERROR":
      if (/hotelId/.test(JSON.stringify((error as { response?: { data?: unknown } })?.response?.data ?? "")))
        return i18n.t("assistant:errors.needHotel");
      return getApiErrorMessage(error, i18n.t("assistant:errors.invalid"));
    case "ROOM_SOLD_OUT":
      return i18n.t("assistant:errors.soldOut");
    case "UNPAID_BOOKINGS_LIMIT":
    case "TOO_MANY_EXPIRED_HOLDS":
      return getApiErrorMessage(error);
    default:
      if (error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "ECONNABORTED") {
        return i18n.t("assistant:errors.timeout");
      }
      return getApiErrorMessage(error, i18n.t("assistant:errors.sendFailed"));
  }
}

/** The assistant cannot be used at all (no key on the server): the chat is hidden or replaced by a notice. */
export function isAssistantOff(error: unknown) {
  return getApiErrorCode(error) === "AI_UNAVAILABLE";
}
