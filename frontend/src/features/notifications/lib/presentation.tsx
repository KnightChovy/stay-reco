import type { NotificationType } from '@stayreco/shared';
import i18n from '@/i18n';
import { Calendar, CreditCard, Gift, Info, ShieldAlert, Star } from 'lucide-react';

export const NOTIFICATION_TYPE_ICON: Record<NotificationType, typeof Calendar> = {
  BOOKING: Calendar,
  PAYMENT: CreditCard,
  PROMOTION: Gift,
  REVIEW: Star,
  ALERT: ShieldAlert,
  SYSTEM: Info,
};

export const NOTIFICATION_TYPE_TONE: Record<NotificationType, string> = {
  BOOKING: 'text-primary bg-primary/10',
  PAYMENT: 'text-emerald-600 bg-emerald-50',
  PROMOTION: 'text-amber-500 bg-amber-50',
  REVIEW: 'text-violet-600 bg-violet-50',
  ALERT: 'text-red-500 bg-red-50',
  SYSTEM: 'text-slate-500 bg-slate-100',
};

/** Getters, so each read follows the current language. */
export const NOTIFICATION_TYPE_LABEL: Record<NotificationType, string> = {
  get BOOKING() { return i18n.t('notifications:type.BOOKING'); },
  get PAYMENT() { return i18n.t('notifications:type.PAYMENT'); },
  get PROMOTION() { return i18n.t('notifications:type.PROMOTION'); },
  get REVIEW() { return i18n.t('notifications:type.REVIEW'); },
  get ALERT() { return i18n.t('notifications:type.ALERT'); },
  get SYSTEM() { return i18n.t('notifications:type.SYSTEM'); },
};

/** "Vừa xong", "12 phút trước"… then a date after a month. */
export function notificationTimeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.max(0, Math.floor(diff / 60_000));
  if (minutes < 1) return i18n.t('notifications:timeAgo.justNow');
  if (minutes < 60) return i18n.t('notifications:timeAgo.minutes', { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return i18n.t('notifications:timeAgo.hours', { count: hours });
  const days = Math.floor(hours / 24);
  if (days < 30) return i18n.t('notifications:timeAgo.days', { count: days });
  return new Date(iso).toLocaleDateString(i18n.language === 'en' ? 'en-US' : 'vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}
