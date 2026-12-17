import { getApiErrorCode, getApiErrorDetails } from "@/lib/api-error";

/**
 * The id of the partner's own hotel that a create, edit or Excel import would duplicate (`409 HOTEL_DUPLICATE`, same
 * name, address and city): the backend puts it in `details[0].message`. Undefined for any other error.
 */
export function duplicateHotelId(error: unknown): string | undefined {
  if (getApiErrorCode(error) !== "HOTEL_DUPLICATE") return undefined;
  return getApiErrorDetails(error).find((detail) => detail.field === "hotelId")?.message || undefined;
}
