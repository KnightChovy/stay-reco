"use client";

import { BadgePercent, Newspaper } from "lucide-react";
import { useTranslation } from "react-i18next";
import ArticleCard from "@/components/common/card/ArticleCard";
import { useBlogPosts, usePublicPromotions } from "@/features/blog/blog-queries";
import { toArticleCard } from "@/features/blog/to-article-card";
import { promotionValue } from "@/features/blog/promotion-value";
import { formatDate, formatMoney } from "../lib/format";
import { Section } from "./StayParts";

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
