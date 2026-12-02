import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import vi_common from "./locales/vi/common.json";
import en_common from "./locales/en/common.json";
import vi_home from "./locales/vi/home.json";
import en_home from "./locales/en/home.json";
import vi_stays from "./locales/vi/stays.json";
import en_stays from "./locales/en/stays.json";
import vi_booking from "./locales/vi/booking.json";
import en_booking from "./locales/en/booking.json";
import vi_account from "./locales/vi/account.json";
import en_account from "./locales/en/account.json";
import vi_assistant from "./locales/vi/assistant.json";
import en_assistant from "./locales/en/assistant.json";
import vi_auth from "./locales/vi/auth.json";
import en_auth from "./locales/en/auth.json";
import vi_blog from "./locales/vi/blog.json";
import en_blog from "./locales/en/blog.json";
import vi_staff from "./locales/vi/staff.json";
import en_staff from "./locales/en/staff.json";
import vi_reviews from "./locales/vi/reviews.json";
import en_reviews from "./locales/en/reviews.json";
import vi_notifications from "./locales/vi/notifications.json";
import en_notifications from "./locales/en/notifications.json";
import vi_recommendations from "./locales/vi/recommendations.json";
import en_recommendations from "./locales/en/recommendations.json";
import vi_disputes from "./locales/vi/disputes.json";
import en_disputes from "./locales/en/disputes.json";
import vi_staffOps from "./locales/vi/staffOps.json";
import en_staffOps from "./locales/en/staffOps.json";

/** One JSON file per area and language; Vietnamese is the source, English its translation. */
export const resources = {
  vi: { common: vi_common, home: vi_home, stays: vi_stays, booking: vi_booking, account: vi_account, assistant: vi_assistant, auth: vi_auth, blog: vi_blog, staff: vi_staff, reviews: vi_reviews, notifications: vi_notifications, recommendations: vi_recommendations, disputes: vi_disputes, staffOps: vi_staffOps },
  en: { common: en_common, home: en_home, stays: en_stays, booking: en_booking, account: en_account, assistant: en_assistant, auth: en_auth, blog: en_blog, staff: en_staff, reviews: en_reviews, notifications: en_notifications, recommendations: en_recommendations, disputes: en_disputes, staffOps: en_staffOps },
} as const;

export const NAMESPACES = ['common', 'home', 'stays', 'booking', 'account', 'assistant', 'auth', 'blog', 'staff', 'reviews', 'notifications', 'recommendations', 'disputes', 'staffOps'] as const;

if (!i18n.isInitialized) {
  void i18n.use(initReactI18next).init({
    resources,
    lng: "vi",
    fallbackLng: "vi",
    ns: [...NAMESPACES],
    defaultNS: "common",
    interpolation: { escapeValue: false },
    returnNull: false,
  });
}

export default i18n;
