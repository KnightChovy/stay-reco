"use client";

import { BadgePercent, Newspaper, Ticket } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import ArticleCard from "@/components/common/card/ArticleCard";
import { useBlogPosts, usePublicPromotions } from "@/features/blog/blog-queries";
import { toArticleCard } from "@/features/blog/to-article-card";
import { promotionValue } from "@/features/blog/promotion-value";
import { formatDate, formatMoney } from "../lib/format";
import { Section } from "./StayParts";
import { useAuthStore } from "@/lib/auth-store";
import { useMyVouchers } from "@/features/account/api/rewards-queries";
import { describeVoucherDiscount } from "@/features/account/lib/rewards-labels";

/** Campaigns a booking here gets by itself (`GET /promotions?hotelId=`); hidden when there are none. */
export function HotelPromotions({ hotelId }: { hotelId: string }) {
  const { t } = useTranslation("home");
  const { data } = usePublicPromotions({ hotelId, pageSize: 6 });
  const promotions = data?.promotions ?? [];
  if (promotions.length === 0) return null;
  return (
    <section aria-label={t("promotions.active.hotelTitle")} className="rounded-2xl border border-rose-200 bg-rose-50/50 p-4">
      <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-rose-700">
        <BadgePercent className="size-4" aria-hidden /> {t("promotions.active.hotelTitle")}
      </h2>
      <ul className="grid gap-2 sm:grid-cols-2">
        {promotions.map((promo) => (
          <li key={promo.id} className="rounded-xl bg-white p-3 text-xs shadow-2xs">
            <p className="text-base font-extrabold text-rose-600">{promotionValue(promo, t)}</p>
            <p className="font-semibold text-gray-900">{promo.name}</p>
            <p className="mt-0.5 text-gray-500">
              {promo.minBookingAmount != null ? `${t("promotions.active.min", { amount: formatMoney(promo.minBookingAmount) })} · ` : ""}
              {promo.validTo ? t("promotions.active.until", { date: formatDate(promo.validTo) }) : t("promotions.active.noEnd")}
            </p>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-rose-700/80">{t("promotions.active.autoApplied")}</p>
    </section>
  );
}

/** Blog posts about this hotel (`GET /blog/posts?hotelId=`); hidden when there are none. */
export function HotelBlogPosts({ hotelId }: { hotelId: string }) {
  const { t } = useTranslation("blog");
  const { data } = useBlogPosts({ hotelId, pageSize: 3 });
  const posts = data?.posts ?? [];
  if (posts.length === 0) return null;
  return (
    <Section id="blog" title={t("hotelSection")} icon={Newspaper}>
      <div className="grid gap-4 md:grid-cols-3">
        {posts.map((post) => <ArticleCard key={post.id} {...toArticleCard(post)} variant="grid" />)}
      </div>
    </Section>
  );
}

/**
 * The customer's codes that work here: StayReco's own (`hotelId` null) and this hotel's. Always shown, so a guest
 * knows there is none rather than wondering whether the page forgot them; a visitor is asked to sign in.
 */
export function HotelVouchers({ hotelId }: { hotelId: string }) {
  const { t } = useTranslation("home");
  const pathname = usePathname();
  const search = useSearchParams();
  const isCustomer = useAuthStore((state) => state.user?.role === "customer");
  const hasHydrated = useAuthStore((state) => state.hasHydrated);
  const query = useMyVouchers({ page: 1, pageSize: 100, active: true }, isCustomer);
  const vouchers = (isCustomer ? query.data?.vouchers ?? [] : [])
    .filter((voucher) => voucher.usable && (voucher.hotelId === null || voucher.hotelId === hotelId))
    .sort((a, b) => (a.expiresAt ?? "9999").localeCompare(b.expiresAt ?? "9999"));
  if (!hasHydrated) return null;

  const next = `${pathname}${search.size ? `?${search.toString()}` : ""}`;
  let body;
  if (!isCustomer) {
    body = (
      <p className="text-xs text-gray-600">
        <Link href={`/login?next=${encodeURIComponent(next)}`} className="font-semibold text-primary hover:underline">
          {t("promotions.vouchers.signIn")}
        </Link>{" "}
        {t("promotions.vouchers.signInHint")}
      </p>
    );
  } else if (query.isLoading) {
    body = <p className="text-xs text-gray-500">{t("promotions.vouchers.loading")}</p>;
  } else if (vouchers.length === 0) {
    body = <p className="text-xs text-gray-500">{t("promotions.vouchers.empty")}</p>;
  } else {
    body = (
      <ul className="grid gap-2 sm:grid-cols-2">
        {vouchers.map((voucher) => (
          <li key={voucher.id} className="rounded-xl bg-white p-3 text-xs shadow-2xs">
            <p className="flex items-center justify-between gap-2">
              <span className="text-base font-extrabold text-sky-700">{describeVoucherDiscount(voucher)}</span>
              <span className="shrink-0 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">
                {voucher.hotelId === null ? t("promotions.vouchers.platform") : t("promotions.vouchers.hotel")}
              </span>
            </p>
            <p className="font-semibold text-gray-900">{voucher.promotionName}</p>
            <p className="mt-0.5 text-gray-500">
              {t("promotions.vouchers.code", { code: voucher.code })}
              {voucher.minBookingAmount != null ? ` · ${t("promotions.active.min", { amount: formatMoney(voucher.minBookingAmount) })}` : ""}
              {voucher.expiresAt ? ` · ${t("promotions.active.until", { date: formatDate(voucher.expiresAt.slice(0, 10)) })}` : ""}
            </p>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section aria-label={t("promotions.vouchers.title")} className="rounded-2xl border border-sky-200 bg-sky-50/50 p-4">
      <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-sky-800">
        <Ticket className="size-4" aria-hidden /> {t("promotions.vouchers.title")}
      </h2>
      {body}
      {isCustomer && vouchers.length > 0 && <p className="mt-2 text-[11px] text-sky-800/80">{t("promotions.vouchers.howTo")}</p>}
    </section>
  );
}
