import type { AxiosError } from 'axios';
import { BOOKING_LIMITS, type z } from '@stayreco/shared';
import type { APIError } from '@/types/response.type';
import i18n from '@/i18n';

/** Field path ("legal.taxCode", "documents.0.fileId") → message shown under the input. */
export type FieldErrors = Record<string, string>;

/** Error codes with a message in `common:errors.codes`  the partner screens can receive (docs/api-guide.md §4.3). */
const errorCodes: Record<string, string> = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  BAD_REQUEST: 'BAD_REQUEST',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  TOO_MANY_REQUESTS: 'TOO_MANY_REQUESTS',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  AUTH_EMAIL_TAKEN: 'AUTH_EMAIL_TAKEN',
  AUTH_WRONG_PASSWORD: 'AUTH_WRONG_PASSWORD',
  AUTH_SESSION_NOT_FOUND: 'AUTH_SESSION_NOT_FOUND',
  AUTH_TOKEN_INVALID: 'AUTH_TOKEN_INVALID',
  AUTH_INVITATION_ACCEPTED: 'AUTH_INVITATION_ACCEPTED',
  HOTEL_NOT_FOUND: 'HOTEL_NOT_FOUND',
  PARTNER_SUSPENDED: 'PARTNER_SUSPENDED',
  HOTEL_STATUS_CONFLICT: 'HOTEL_STATUS_CONFLICT',
  HOTEL_DUPLICATE: 'HOTEL_DUPLICATE',
  HOTEL_NOT_READY_TO_PUBLISH: 'HOTEL_NOT_READY_TO_PUBLISH',
  ROOM_TYPE_NOT_FOUND: 'ROOM_TYPE_NOT_FOUND',
  ROOM_NOT_FOUND: 'ROOM_NOT_FOUND',
  ROOM_NUMBER_TAKEN: 'ROOM_NUMBER_TAKEN',
  ROOM_LIMIT_REACHED: 'ROOM_LIMIT_REACHED',
  ROOM_TYPE_IN_USE: 'ROOM_TYPE_IN_USE',
  ROOM_NOT_LOCKABLE: 'ROOM_NOT_LOCKABLE',
  STAFF_NOT_FOUND: 'STAFF_NOT_FOUND',
  STAFF_STATUS_CONFLICT: 'STAFF_STATUS_CONFLICT',
  VERIFICATION_PENDING: 'VERIFICATION_PENDING',
  VERIFICATION_DOCUMENTS_MISSING: 'VERIFICATION_DOCUMENTS_MISSING',
  VERIFICATION_NOT_FOUND: 'VERIFICATION_NOT_FOUND',
  VERIFICATION_ALREADY_DECIDED: 'VERIFICATION_ALREADY_DECIDED',
  UPLOAD_INVALID_FILE: 'UPLOAD_INVALID_FILE',
  REPORT_ALREADY_RAISED: 'REPORT_ALREADY_RAISED',
  REVIEW_IMAGE_REPORTED: 'REVIEW_IMAGE_REPORTED',
  REVIEW_IMAGE_NOT_FOUND: 'REVIEW_IMAGE_NOT_FOUND',
  UPLOAD_UNAVAILABLE: 'UPLOAD_UNAVAILABLE',
  IMAGE_NOT_FOUND: 'IMAGE_NOT_FOUND',
  IMAGE_LIMIT_REACHED: 'IMAGE_LIMIT_REACHED',
  PRICING_RULE_NOT_FOUND: 'PRICING_RULE_NOT_FOUND',
  AVAILABILITY_BELOW_BOOKED: 'AVAILABILITY_BELOW_BOOKED',
  BOOKING_NOT_FOUND: 'BOOKING_NOT_FOUND',
  BOOKING_STATUS_CONFLICT: 'BOOKING_STATUS_CONFLICT',
  REFUND_STATUS_CONFLICT: 'REFUND_STATUS_CONFLICT',
  DISPUTE_NOT_ALLOWED: 'DISPUTE_NOT_ALLOWED',
  DISPUTE_EXISTS: 'DISPUTE_EXISTS',
  DISPUTE_NOT_FOUND: 'DISPUTE_NOT_FOUND',
  DISPUTE_STATUS_CONFLICT: 'DISPUTE_STATUS_CONFLICT',
  CHECK_IN_NOT_OPEN: 'CHECK_IN_NOT_OPEN',
  CHECK_OUT_NOT_ALLOWED: 'CHECK_OUT_NOT_ALLOWED',
  REFUND_DECISION_PENDING: 'REFUND_DECISION_PENDING',
  ROOM_NOT_ASSIGNABLE: 'ROOM_NOT_ASSIGNABLE',
  NO_SHOW_NOT_ALLOWED: 'NO_SHOW_NOT_ALLOWED',
  VOUCHER_INVALID: 'VOUCHER_INVALID',
  ROOM_STATUS_CONFLICT: 'ROOM_STATUS_CONFLICT',
  CHANGE_REQUEST_STATUS_CONFLICT: 'CHANGE_REQUEST_STATUS_CONFLICT',
  // Phase 4: discounts, points, wallet, reviews (docs/api/promotions.md, loyalty.md, customer-wallet.md, reviews.md).
  BOOKING_PRICE_CHANGED: 'BOOKING_PRICE_CHANGED',
  ROOM_SOLD_OUT: 'ROOM_SOLD_OUT',
  UNPAID_BOOKINGS_LIMIT: 'UNPAID_BOOKINGS_LIMIT',
  TOO_MANY_EXPIRED_HOLDS: 'TOO_MANY_EXPIRED_HOLDS',
  VOUCHER_NOT_FOUND: 'VOUCHER_NOT_FOUND',
  VOUCHER_ALREADY_USED: 'VOUCHER_ALREADY_USED',
  VOUCHER_EXPIRED: 'VOUCHER_EXPIRED',
  VOUCHER_NOT_APPLICABLE: 'VOUCHER_NOT_APPLICABLE',
  PROMOTION_NOT_FOUND: 'PROMOTION_NOT_FOUND',
  PROMOTION_NOT_ACTIVE: 'PROMOTION_NOT_ACTIVE',
  LOYALTY_PROGRAM_NOT_FOUND: 'LOYALTY_PROGRAM_NOT_FOUND',
  LOYALTY_POINTS_INSUFFICIENT: 'LOYALTY_POINTS_INSUFFICIENT',
  WALLET_INSUFFICIENT: 'WALLET_INSUFFICIENT',
  REVIEW_NOT_FOUND: 'REVIEW_NOT_FOUND',
  REVIEW_NOT_ALLOWED: 'REVIEW_NOT_ALLOWED',
  REVIEW_ALREADY_EXISTS: 'REVIEW_ALREADY_EXISTS',
  REVIEW_WINDOW_CLOSED: 'REVIEW_WINDOW_CLOSED',
  RATING_CRITERION_NOT_FOUND: 'RATING_CRITERION_NOT_FOUND',
  // Phase 5: AI marketing (docs/api/marketing.md).
  AI_UNAVAILABLE: 'AI_UNAVAILABLE',
  AI_BUDGET_EXCEEDED: 'AI_BUDGET_EXCEEDED',
  AI_REFUSED: 'AI_REFUSED',
  AI_LIMIT_REACHED: 'AI_LIMIT_REACHED',
  AI_BLOCKED_CONTENT: 'AI_BLOCKED_CONTENT',
  KNOWLEDGE_ARTICLE_NOT_FOUND: 'KNOWLEDGE_ARTICLE_NOT_FOUND',
  ALERT_NOT_FOUND: 'ALERT_NOT_FOUND',
  ALERT_STATUS_CONFLICT: 'ALERT_STATUS_CONFLICT',
  CONTENT_NOT_FOUND: 'CONTENT_NOT_FOUND',
  CONTENT_STATUS_CONFLICT: 'CONTENT_STATUS_CONFLICT',
  CONTENT_NOT_APPROVED: 'CONTENT_NOT_APPROVED',
  SOCIAL_ACCOUNT_NOT_FOUND: 'SOCIAL_ACCOUNT_NOT_FOUND',
  SCHEDULE_NOT_FOUND: 'SCHEDULE_NOT_FOUND',
  SCHEDULE_STATUS_CONFLICT: 'SCHEDULE_STATUS_CONFLICT',
  SOCIAL_PUBLISH_FAILED: 'SOCIAL_PUBLISH_FAILED',
  SOCIAL_PLATFORM_UNSUPPORTED: 'SOCIAL_PLATFORM_UNSUPPORTED',
};

/** Custom messages written in the shared zod schemas (packages/shared/src/schemas), also returned in `details`. */
const schemaMessages: Record<string, string> = {
  'phone must be a valid phone number': 's1',
  'password must contain at least one letter and one number': 's2',
  'at least one field is required': 's3',
  'at least one field must be given': 's4',
  'dateOfBirth must be between 1900-01-01 and today': 's5',
  'time must be HH:mm': 's6',
  'ids must be unique': 's7',
  'latitude and longitude must be sent together': 's8',
  'policy key must be snake_case': 's9',
  'at most 30 policies': 's10',
  'at most 2 decimal places': 's11',
  'bed types must be unique': 's12',
  'permissions must be unique': 's13',
  'tax code must be 10 or 13 digits': 's14',
  'ID number must be 8-12 letters or digits': 's15',
  'account number must be 6-20 digits': 's16',
  'each document must be a different file': 's17',
  'the new price must be greater than 0': 's18',
  'an adjustment of 0 changes nothing': 's19',
  'percent must be between -90 and 300': 's20',
  'validFrom and validTo must be sent together': 's21',
  'validTo must not be before validFrom': 's22',
  'a rule covers at most 366 days': 's23',
  'a SEASON rule needs validFrom and validTo': 's24',
  'an EARLY_BIRD rule needs minDaysBefore': 's25',
  'a LAST_MINUTE rule needs maxDaysBefore': 's26',
  'only for EARLY_BIRD rules': 's27',
  'only for LAST_MINUTE rules': 's28',
  'to must not be before from': 's29',
  'at most 62 days per request': 's30',
  'checkInTo must not be before checkInFrom': 's31',
  'at most 1 decimal place': 's32',
  'at least one preference must be given': 's33',
  'name at least one room': 's34',
  'send either customerIds or audience': 's35',
  'stayedSince goes with audience': 's36',
  'maxItems must not be above maxRooms': 's37',
  'maxRooms must not be above maxGuests': 's38',
  'must be in the future': 's39',
};

/** Backend messages that carry a value, so they cannot be keys of `schemaMessages`. */
const patternMessages: Array<[RegExp, (match: RegExpMatchArray) => string]> = [
  // zod's own range messages, as the backend sends them in `details`.
  [
    /^Too big: expected number to be <=(-?[\d.]+)$/,
    (match) => i18n.t('common:errors.issues.maxValue', { max: Number(match[1]) }),
  ],
  [
    /^Too small: expected number to be >=(-?[\d.]+)$/,
    (match) => i18n.t('common:errors.issues.minValue', { min: Number(match[1]) }),
  ],
  [
    /^the price would be 0 or less \(base price ([\d.]+)\)$/,
    (match) =>
      i18n.t('common:errors.issues.priceNotPositive', {
        base: new Intl.NumberFormat('vi-VN').format(Number(match[1])),
      }),
  ],
  [
    /^at most (\d+) days ahead$/,
    (match) => i18n.t('common:errors.issues.maxDaysAhead', { max: Number(match[1]) }),
  ],
  // Room number lists of `POST /hotels/:hotelId/rooms/bulk` (`expandRoomNumbers` in @stayreco/shared).
  [
    /^"(.+)": both ends need the same prefix$/,
    (match) =>
      i18n.t('common:errors.issues.roomRangePrefix', { range: match[1] }),
  ],
  [
    /^"(.+)": the range goes down$/,
    (match) =>
      i18n.t('common:errors.issues.roomRangeDown', { range: match[1] }),
  ],
  [
    /^at most (\d+) rooms at once$/,
    (match) =>
      i18n.t('common:errors.issues.roomBulkMax', { max: Number(match[1]) }),
  ],
  [
    /^"(.+)" is longer than 20 characters$/,
    (match) =>
      i18n.t('common:errors.issues.roomNumberTooLong', { value: match[1] }),
  ],
  [
    /^written twice: (.+)$/,
    (match) =>
      i18n.t('common:errors.issues.roomNumberRepeated', { values: match[1] }),
  ],
];

/** A backend or shared-schema message in the current language; unknown messages are returned as they are. */
export function translateMessage(message: string): string {
  if (schemaMessages[message])
    return i18n.t(`common:errors.schema.${schemaMessages[message]}`);
  for (const [pattern, format] of patternMessages) {
    const match = message.match(pattern);
    if (match) return format(match);
  }
  return message;
}

function getErrorBody(error: unknown): Partial<APIError> | undefined {
  return (error as AxiosError<APIError> | undefined)?.response?.data;
}

/** Branch on this, never on the message (api-guide §4.2). */
export function getApiErrorCode(error: unknown): string | undefined {
  return getErrorBody(error)?.code;
}

/** An ISO instant as `HH:mm dd/MM/yyyy` in Vietnam time (UTC+7, no daylight saving); undefined when unreadable. */
export function formatRetryAt(iso: string | undefined): string | undefined {
  const time = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(time)) return undefined;
  const vn = new Date(time + 7 * 60 * 60 * 1000);
  const two = (value: number) => String(value).padStart(2, '0');
  return `${two(vn.getUTCHours())}:${two(vn.getUTCMinutes())} ${two(vn.getUTCDate())}/${two(vn.getUTCMonth() + 1)}/${vn.getUTCFullYear()}`;
}

export function getApiErrorMessage(
  error: unknown,
  fallback = i18n.t('common:errors.issues.generic'),
): string {
  const code = getApiErrorCode(error);
  // The code's minimum is checked on what the hotel's promotion left (discounts stack), so say so plainly.
  if (
    code === 'VOUCHER_NOT_APPLICABLE' &&
    getErrorBody(error)?.details?.some((detail) => /minimum/i.test(detail.message))
  ) {
    return i18n.t('common:errors.issues.voucherBelowMinimum');
  }
  // Blocked after too many holds left to expire; `details` carries `retryAt` (UTC), shown in Vietnam time.
  if (code === 'TOO_MANY_EXPIRED_HOLDS') {
    const retryAt = formatRetryAt(
      getErrorBody(error)?.details?.find((detail) => detail.field === 'retryAt')
        ?.message,
    );
    return retryAt
      ? i18n.t('common:errors.codes.TOO_MANY_EXPIRED_HOLDS', { retryAt })
      : i18n.t('common:errors.codes.TOO_MANY_EXPIRED_HOLDS_SOON');
  }
  // The limit is the shared constant, never a number typed here.
  if (code === 'UNPAID_BOOKINGS_LIMIT')
    return i18n.t('common:errors.codes.UNPAID_BOOKINGS_LIMIT', {
      max: BOOKING_LIMITS.maxUnpaid,
    });
  if (code && errorCodes[code])
    return i18n.t(`common:errors.codes.${errorCodes[code]}`);
  if (
    (error as AxiosError | undefined)?.isAxiosError &&
    !(error as AxiosError).response
  ) {
    return i18n.t('common:errors.issues.network');
  }
  return fallback;
}

/** `details` of a 400 VALIDATION_ERROR, keyed by field path. */
export function getApiFieldErrors(error: unknown): FieldErrors {
  const details = getErrorBody(error)?.details ?? [];
  return Object.fromEntries(
    details.map((detail) => [detail.field, translateMessage(detail.message)]),
  );
}

/** Every `details` entry as sent; for errors that list several items under one field (AVAILABILITY_BELOW_BOOKED). */
export function getApiErrorDetails(error: unknown) {
  return getErrorBody(error)?.details ?? [];
}

function describeIssue(issue: z.core.$ZodIssue): string {
  const translated = translateMessage(issue.message);
  if (translated !== issue.message) return translated;
  switch (issue.code) {
    case 'too_small':
      if (issue.origin === 'string') {
        return Number(issue.minimum) <= 1
          ? i18n.t('common:errors.issues.required')
          : i18n.t('common:errors.issues.minChars', {
              count: Number(issue.minimum),
            });
      }
      if (issue.origin === 'array')
        return i18n.t('common:errors.issues.minItems', {
          count: Number(issue.minimum),
        });
      return i18n.t('common:errors.issues.minValue', { min: issue.minimum });
    case 'too_big':
      if (issue.origin === 'string')
        return i18n.t('common:errors.issues.maxChars', {
          count: Number(issue.maximum),
        });
      if (issue.origin === 'array')
        return i18n.t('common:errors.issues.maxItems', {
          count: Number(issue.maximum),
        });
      return i18n.t('common:errors.issues.maxValue', { max: issue.maximum });
    case 'invalid_type':
      // Issues drop `input` by default; zod's own message still says what was received.
      return issue.message.endsWith('received undefined')
        ? i18n.t('common:errors.issues.requiredField')
        : i18n.t('common:errors.issues.invalidValue');
    case 'invalid_format':
      if (issue.format === 'email')
        return i18n.t('common:errors.issues.invalidEmail');
      if (issue.format === 'date')
        return i18n.t('common:errors.issues.invalidDate');
      return i18n.t('common:errors.issues.invalidFormat');
    case 'invalid_value':
      return i18n.t('common:errors.issues.invalidValue');
    default:
      return i18n.t('common:errors.issues.invalidValue');
  }
}

/**
 * Validates with the same shared zod schema the backend uses. Returns the parsed value, or Vietnamese messages keyed
 * by field path so the form can show them before the request is sent.
 */
export function validateWith<S extends z.ZodType>(
  schema: S,
  value: unknown,
):
  | { data: z.output<S>; errors?: undefined }
  | { data?: undefined; errors: FieldErrors } {
  const result = schema.safeParse(value);
  if (result.success) return { data: result.data };
  const errors: FieldErrors = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join('.');
    errors[key] ??= describeIssue(issue);
  }
  return { errors };
}
