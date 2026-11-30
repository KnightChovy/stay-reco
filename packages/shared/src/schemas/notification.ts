import { z } from 'zod';
import { NotificationType } from '../enums';
import { listQuerySchema, repeatedQuery } from './common';

/**
 * `GET /me/notifications`: newest first; `unread=true` keeps only the unread ones; `type` (repeatable) keeps those
 * kinds, e.g. `type=BOOKING&type=PAYMENT` for a "Bookings" tab.
 */
export const notificationListQuerySchema = listQuerySchema.omit({ sort: true, search: true }).extend({
  unread: z.stringbool().optional(),
  type: repeatedQuery(z.enum(NotificationType)).optional(),
});
export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;

/** Expo push tokens look like `ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]` (older SDKs: `ExpoPushToken[...]`). */
export const EXPO_PUSH_TOKEN_PATTERN = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$/;

/**
 * `PUT /me/push-token`: the Expo push token of the phone, from `Notifications.getExpoPushTokenAsync()`. It is kept on
 * the signed-in session, so signing out (or the session being revoked) stops the pushes to that phone.
 */
export const pushTokenSchema = z.strictObject({
  token: z.string().trim().max(255).regex(EXPO_PUSH_TOKEN_PATTERN, 'not an Expo push token'),
});
export type PushTokenInput = z.infer<typeof pushTokenSchema>;
