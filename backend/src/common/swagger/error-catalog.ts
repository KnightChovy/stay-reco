import { ErrorCode } from '../errors/error-code';

interface ErrorInfo {
  status: number;
  description: string;
}

/**
 * HTTP status and meaning of every error code, as listed in docs/api-guide.md §4.3. Typed as a full record so a new
 * code does not compile until it is described here too.
 */
export const ERROR_CATALOG: Record<ErrorCode, ErrorInfo> = {
  BAD_REQUEST: { status: 400, description: 'Malformed request' },
  VALIDATION_ERROR: {
    status: 400,
    description:
      'Invalid body or query, or unknown fields; `details` lists each field',
  },
  UNAUTHENTICATED: {
    status: 401,
    description:
      'Missing, invalid or expired access token, or revoked session; refresh the token',
  },
  FORBIDDEN: { status: 403, description: 'Signed in but not allowed' },
  NOT_FOUND: { status: 404, description: 'Resource or route not found' },
  CONFLICT: { status: 409, description: 'Data conflict' },
  TOO_MANY_REQUESTS: {
    status: 429,
    description: 'Rate limited (login 5/min, emails 3 per 15 min)',
  },
  INTERNAL_ERROR: { status: 500, description: 'Server error' },
  SERVICE_UNAVAILABLE: {
    status: 503,
    description: 'The database is down or not answering; try again later',
  },

  AUTH_INVALID_CREDENTIALS: {
    status: 401,
    description: 'Wrong email or password (including unknown email)',
  },
  AUTH_ACCOUNT_LOCKED: {
    status: 403,
    description: '5 wrong passwords; locked for 15 minutes',
  },
  AUTH_ACCOUNT_SUSPENDED: { status: 403, description: 'Account suspended' },
  AUTH_ACCOUNT_DEACTIVATED: {
    status: 403,
    description: 'Staff account turned off by the hotel partner',
  },
  AUTH_ACCOUNT_INACTIVE: {
    status: 403,
    description: 'Password reset for an inactive account',
  },
  AUTH_EMAIL_NOT_VERIFIED: {
    status: 403,
    description:
      'Correct password but the email code was not entered yet; show the OTP screen',
  },
  AUTH_OTP_INVALID: {
    status: 400,
    description: 'Wrong email code (also returned for unknown emails)',
  },
  AUTH_OTP_EXPIRED: {
    status: 400,
    description: 'Email code expired, already used, or 5 attempts used',
  },
  AUTH_EMAIL_TAKEN: { status: 409, description: 'Email already registered' },
  AUTH_WRONG_PASSWORD: {
    status: 401,
    description: 'Wrong current password',
  },
  AUTH_TOKEN_INVALID: {
    status: 400,
    description:
      'Password-reset or invitation link is invalid, expired or already used',
  },
  AUTH_REFRESH_TOKEN_INVALID: {
    status: 401,
    description:
      'Refresh token missing, invalid, expired or reused; sign in again',
  },
  AUTH_INVITATION_ACCEPTED: {
    status: 409,
    description: 'Invitation already accepted',
  },
  AUTH_SESSION_NOT_FOUND: {
    status: 404,
    description: "Session doesn't exist",
  },
  AUTH_SOCIAL_TOKEN_INVALID: {
    status: 401,
    description:
      'Google or Apple token not signed by the provider, expired, for another app, or without a verified email',
  },
  AUTH_SOCIAL_ACCOUNT_NOT_ALLOWED: {
    status: 409,
    description:
      'The email belongs to a hotel, staff, manager or admin account; it signs in with its password',
  },
  AUTH_SOCIAL_DISABLED: {
    status: 503,
    description: 'Google or Apple sign-in is not configured on this server',
  },

  HOTEL_NOT_FOUND: {
    status: 404,
    description: "Hotel doesn't exist or the caller has no access to it",
  },
  PARTNER_SUSPENDED: {
    status: 403,
    description:
      'The partner is suspended: hotels stay readable, changes are refused',
  },
  HOTEL_STATUS_CONFLICT: {
    status: 409,
    description: "The hotel's status does not allow the action",
  },
  HOTEL_NOT_READY_TO_PUBLISH: {
    status: 409,
    description:
      'The hotel cannot go on sale yet: fewer than 3 photos or no room type with a price and a room (`details`)',
  },
  HOTEL_DUPLICATE: {
    status: 409,
    description:
      'The partner already has a hotel with this name, address and city; `details[0].message` is its id',
  },
  ROOM_TYPE_NOT_FOUND: {
    status: 404,
    description: "Room type doesn't exist or belongs to another hotel",
  },
  ROOM_NOT_FOUND: {
    status: 404,
    description: "Room doesn't exist or belongs to another hotel",
  },
  STAFF_NOT_FOUND: {
    status: 404,
    description: "Staff member doesn't exist or works at another hotel",
  },
  STAFF_STATUS_CONFLICT: {
    status: 409,
    description: "The staff member's status does not allow the action",
  },
  ROOM_NUMBER_TAKEN: {
    status: 409,
    description: 'Room number already used in this hotel',
  },
  ROOM_LIMIT_REACHED: {
    status: 409,
    description:
      'No room configuration yet, or more rooms than its declared total',
  },
  ROOM_TYPE_IN_USE: {
    status: 409,
    description: 'The room type still has rooms or bookings',
  },
  ROOM_NOT_LOCKABLE: {
    status: 409,
    description:
      'Locking a room that has a guest, or unlocking a room that is not locked',
  },
  ROOM_LOCK_SHORTAGE: {
    status: 409,
    description:
      'Locking the room leaves booked guests of its type without a room on some night; `details` lists them, send `force` to lock anyway',
  },
  VERIFICATION_NOT_FOUND: {
    status: 404,
    description:
      "Verification request or document doesn't exist or the caller cannot see it",
  },
  VERIFICATION_PENDING: {
    status: 409,
    description: 'A verification request is already waiting for review',
  },
  VERIFICATION_DOCUMENTS_MISSING: {
    status: 400,
    description:
      'A required document is missing (business license, fire safety, security certificate)',
  },
  VERIFICATION_ALREADY_DECIDED: {
    status: 409,
    description: 'The request already has a decision; reload it',
  },
  UPLOAD_INVALID_FILE: {
    status: 400,
    description:
      'File missing, of a type not allowed, larger than 10 MB, or damaged',
  },
  UPLOAD_UNAVAILABLE: {
    status: 503,
    description: 'File storage not configured or unreachable',
  },
  IMAGE_NOT_FOUND: {
    status: 404,
    description:
      "Image doesn't exist or belongs to a hotel the caller doesn't manage",
  },
  IMAGE_LIMIT_REACHED: {
    status: 409,
    description: 'Already 30 images',
  },

  PRICING_RULE_NOT_FOUND: {
    status: 404,
    description: "Pricing rule doesn't exist or belongs to another hotel",
  },
  AVAILABILITY_BELOW_BOOKED: {
    status: 409,
    description:
      'More rooms asked on sale than are left after bookings and holds on some day; `details` lists those days',
  },
  ROOM_SOLD_OUT: {
    status: 409,
    description: 'Not enough rooms of the type left for every night (MSG12)',
  },
  TOO_MANY_EXPIRED_HOLDS: {
    status: 409,
    description:
      'The customer let 5 holds expire unpaid within 24 hours and cannot book until 24 hours after the last; `details` gives `retryAt`',
  },
  UNPAID_BOOKINGS_LIMIT: {
    status: 409,
    description:
      'The customer already holds 2 bookings waiting for payment; `details` lists their codes',
  },
  BOOKING_PRICE_CHANGED: {
    status: 409,
    description:
      'The total differs from expectedTotal; details holds the new total (MSG13)',
  },
  BOOKING_NOT_FOUND: {
    status: 404,
    description: "Booking doesn't exist or the caller cannot see it",
  },
  ADD_ON_NOT_FOUND: {
    status: 404,
    description:
      "Add-on doesn't exist, belongs to another hotel, is off sale or cannot be booked in advance",
  },
  BOOKING_STATUS_CONFLICT: {
    status: 409,
    description: "The booking's status does not allow the action",
  },
  CANCELLATION_NOT_ALLOWED: {
    status: 409,
    description: 'The booking is already checked in (BR-09)',
  },
  CANCELLATION_QUOTE_CHANGED: {
    status: 409,
    description:
      'Cancelling now no longer refunds what the customer was shown (the free period ended in between); `details[0].message` is the refund now. Nothing changed: show the new quote and ask again.',
  },
  REFUND_STATUS_CONFLICT: {
    status: 409,
    description: 'The refund is not pending',
  },
  DISPUTE_NOT_ALLOWED: {
    status: 409,
    description:
      'The booking cannot be disputed now: wrong status, not paid, a refund still waiting, before the check-in date without a refused refund, or more than 7 days after the check-out date',
  },
  DISPUTE_EXISTS: {
    status: 409,
    description: 'The booking already has a dispute (one per booking)',
  },
  DISPUTE_NOT_FOUND: {
    status: 404,
    description: 'No such dispute, or the booking has none',
  },
  DISPUTE_STATUS_CONFLICT: {
    status: 409,
    description:
      'The dispute is already decided, or the hotel has already answered it',
  },
  VOUCHER_INVALID: {
    status: 400,
    description: 'The voucher QR token was edited or is not a StayReco voucher',
  },
  CHECK_IN_NOT_OPEN: {
    status: 409,
    description:
      'Check-in before the check-in date, or on / after the check-out date',
  },
  REFUND_DECISION_PENDING: {
    status: 409,
    description: 'A refund request waits for the hotel; decide it first',
  },
  ROOM_NOT_ASSIGNABLE: {
    status: 409,
    description:
      'A chosen room is of a type that is neither booked nor an upgrade, not AVAILABLE, or taken on a remaining night',
  },
  NO_SHOW_NOT_ALLOWED: {
    status: 409,
    description: 'A no-show can be marked from the day after the check-in date',
  },
  ROOM_STATUS_CONFLICT: {
    status: 409,
    description: 'The room is not CLEANING',
  },
  CHANGE_REQUEST_PENDING: {
    status: 409,
    description: 'The booking already has a change request waiting',
  },
  CHANGE_REQUEST_STATUS_CONFLICT: {
    status: 409,
    description: 'No change request is waiting',
  },
  REVIEW_NOT_FOUND: {
    status: 404,
    description: "Review doesn't exist or belongs to another customer",
  },
  REVIEW_NOT_ALLOWED: {
    status: 409,
    description: 'The stay is not completed, so it cannot be reviewed yet',
  },
  REVIEW_ALREADY_EXISTS: {
    status: 409,
    description: 'The booking already has a review; one review per stay',
  },
  REVIEW_WINDOW_CLOSED: {
    status: 409,
    description:
      'The review window closed (REVIEW_WINDOW_DAYS after check-out)',
  },
  RATING_CRITERION_NOT_FOUND: {
    status: 404,
    description: 'A sub-rating names a criterion that does not exist',
  },
  REVIEW_IMAGE_NOT_FOUND: {
    status: 404,
    description: "Review photo doesn't exist or belongs to another review",
  },
  REPORT_ALREADY_RAISED: {
    status: 409,
    description: 'You have already flagged this review or photo',
  },
  REPORT_NOT_FOUND: { status: 404, description: "Report doesn't exist" },
  REPORT_STATUS_CONFLICT: {
    status: 409,
    description: 'The report is already resolved or dismissed',
  },
  VOUCHER_NOT_FOUND: {
    status: 404,
    description: "Discount code doesn't exist or belongs to another customer",
  },
  VOUCHER_ALREADY_USED: {
    status: 409,
    description: 'The voucher was already used on another booking',
  },
  VOUCHER_EXPIRED: {
    status: 409,
    description: 'The voucher, or the campaign behind it, is past its end date',
  },
  VOUCHER_NOT_APPLICABLE: {
    status: 409,
    description:
      "The stay is below the campaign's minimum amount, or is at another hotel",
  },
  PROMOTION_NOT_FOUND: {
    status: 404,
    description: "Promotion doesn't exist or belongs to another hotel",
  },
  PROMOTION_NOT_ACTIVE: {
    status: 409,
    description:
      'The campaign is switched off, outside its dates, or has run out of uses',
  },
  ONBOARDING_ALREADY_COMPLETED: {
    status: 409,
    description:
      'Onboarding was already completed; the picks are changed with PUT /me/preferences',
  },
  ONBOARDING_REQUIRED: {
    status: 403,
    description: 'Onboarding cannot be skipped: a new customer answers it',
  },
  LOYALTY_PROGRAM_NOT_FOUND: {
    status: 404,
    description: 'No loyalty programme is running, so points cannot be used',
  },
  LOYALTY_POINTS_INSUFFICIENT: {
    status: 409,
    description: 'Spending more points than the customer holds',
  },
  LOYALTY_POINTS_NOT_ACCEPTED: {
    status: 409,
    description:
      'The hotel of the stay does not take loyalty points as payment',
  },
  WALLET_INSUFFICIENT: {
    status: 409,
    description:
      'The wallet balance does not cover the whole booking; paying from it is all or nothing',
  },
  AI_UNAVAILABLE: {
    status: 503,
    description: 'The AI writer is not configured, or answered unusably',
  },
  AI_BUDGET_EXCEEDED: {
    status: 403,
    description:
      "The hotel, or the customer's assistant chat, has used its AI budget for this calendar month",
  },
  AI_REFUSED: {
    status: 403,
    description: 'The model declined to write what was asked for',
  },
  AI_LIMIT_REACHED: {
    status: 429,
    description:
      "The admin's limit on assistant messages per day was reached; it resets at midnight (Vietnam)",
  },
  AI_BLOCKED_CONTENT: {
    status: 400,
    description: 'The message holds a word the admin blocked for the assistant',
  },
  KNOWLEDGE_ARTICLE_NOT_FOUND: {
    status: 404,
    description: 'No knowledge article (or category) with this id',
  },
  ALERT_NOT_FOUND: {
    status: 404,
    description: 'No alert with this id at a hotel you can see',
  },
  ALERT_STATUS_CONFLICT: {
    status: 409,
    description: 'The alert was taken by someone else, or is already closed',
  },
  CONVERSATION_NOT_FOUND: {
    status: 404,
    description:
      "The conversation doesn't exist or belongs to another customer",
  },
  CONVERSATION_STATUS_CONFLICT: {
    status: 409,
    description:
      'The conversation is not in the state the action needs: already handed to staff, closed, taken by someone else, or not taken by the caller',
  },
  MESSAGE_NOT_FOUND: {
    status: 404,
    description: 'No answer of the assistant with this id in the conversation',
  },
  BOOKING_PROPOSAL_NOT_FOUND: {
    status: 404,
    description: 'No booking proposal with this id in the conversation',
  },
  BOOKING_PROPOSAL_INVALID: {
    status: 409,
    description:
      'The proposal was already confirmed or has expired; ask the assistant again',
  },
  SOCIAL_ACCOUNT_NOT_FOUND: {
    status: 404,
    description: "A connected page doesn't exist or belongs to another hotel",
  },
  SCHEDULE_NOT_FOUND: {
    status: 404,
    description: "A scheduled post doesn't exist or belongs to another hotel",
  },
  SCHEDULE_STATUS_CONFLICT: {
    status: 409,
    description:
      'Cancelling or reading figures for a post whose status does not allow it',
  },
  CONTENT_NOT_APPROVED: {
    status: 409,
    description: 'Scheduling content the owner has not approved',
  },
  SOCIAL_PUBLISH_FAILED: {
    status: 502,
    description:
      'The platform refused the post or could not be reached; its own message is passed through',
  },
  SOCIAL_PLATFORM_UNSUPPORTED: {
    status: 501,
    description:
      'Posting to this platform is not built yet (TikTok takes video only)',
  },
  SOCIAL_OAUTH_DISABLED: {
    status: 503,
    description:
      'No Meta app is configured on this server, so the owner cannot be sent to Facebook; a page token can still be pasted',
  },
  SOCIAL_OAUTH_INVALID: {
    status: 400,
    description:
      'The `state` or `connectionToken` handed back is not ours, is for another hotel, or has expired',
  },
  SOCIAL_OAUTH_FAILED: {
    status: 502,
    description:
      'Facebook refused the exchange, or granted no page we can post to; its own message is passed through',
  },
  CONTENT_NOT_FOUND: {
    status: 404,
    description: "Marketing content doesn't exist or belongs to another hotel",
  },
  CONTENT_STATUS_CONFLICT: {
    status: 409,
    description: 'The content status does not allow that action',
  },
  NOTIFICATION_NOT_FOUND: {
    status: 404,
    description: "Notification doesn't exist or belongs to someone else",
  },
  PAYOUT_NOT_FOUND: {
    status: 404,
    description: "Withdrawal doesn't exist or belongs to another hotel",
  },
  PAYOUT_PENDING: {
    status: 409,
    description:
      'The hotel already has a withdrawal waiting for a platform manager',
  },
  PAYOUT_EXCEEDS_BALANCE: {
    status: 409,
    description:
      'More than the available balance (MSG30); `details[0].message` holds the available balance',
  },
  BENEFICIARY_MISSING: {
    status: 409,
    description:
      'The hotel has no approved verification with a beneficiary account',
  },
  VIOLATION_NOT_FOUND: {
    status: 404,
    description: "Compliance case doesn't exist",
  },
  VIOLATION_STATUS_CONFLICT: {
    status: 409,
    description:
      'The case is closed, or the change does not follow OPEN → INVESTIGATING → RESOLVED / DISMISSED',
  },
  SUSPENSION_REQUEST_PENDING: {
    status: 409,
    description:
      'The partner already has a suspension request waiting for the admin',
  },
  PARTNER_STATUS_CONFLICT: {
    status: 409,
    description:
      "The partner's status does not allow it (reinstating a partner that is not suspended)",
  },
  SUSPENSION_REQUEST_NOT_FOUND: {
    status: 404,
    description: "Suspension request doesn't exist",
  },
  SUSPENSION_STATUS_CONFLICT: {
    status: 409,
    description: 'The suspension request was already decided',
  },
  USER_NOT_FOUND: {
    status: 404,
    description: "Account doesn't exist",
  },
  ACCOUNT_STATUS_CONFLICT: {
    status: 409,
    description:
      "The account's status does not allow it (locking a locked account, unlocking an active one)",
  },
  PARTNER_NOT_FOUND: {
    status: 404,
    description: "Hotel partner doesn't exist",
  },
  PAYOUT_STATUS_CONFLICT: {
    status: 409,
    description:
      'The withdrawal is no longer pending (paid, rejected or cancelled in the meantime)',
  },
  INVALID_API_KEY: {
    status: 401,
    description: 'Missing or wrong webhook API key; nothing is processed',
  },
};
