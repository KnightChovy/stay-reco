import i18n from "@/i18n";
import { getApiErrorCode, getApiErrorMessage } from "@/lib/api-error";

/**
 * The marketing endpoints need the MARKETING permission on top of being a member of the hotel; `/me/hotels` does not
 * say which permissions a staff member has, so a 403 FORBIDDEN is the only signal and is worded for it.
 */
export function getMarketingErrorMessage(error: unknown, fallback?: string) {
  if (getApiErrorCode(error) === "FORBIDDEN") {
    return i18n.t("staffOps:marketing.missingPermission");
  }
  return getApiErrorMessage(error, fallback);
}

export function isMissingMarketingPermission(error: unknown) {
  return getApiErrorCode(error) === "FORBIDDEN";
}
