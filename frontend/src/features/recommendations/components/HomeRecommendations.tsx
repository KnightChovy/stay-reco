"use client";

import Link from "next/link";
import { useTranslation } from "react-i18next";
import { useAuthStore } from "@/lib/auth-store";
import { useRecommendations } from "../api/recommendation-queries";
import { useWaitingForOwnList } from "../lib/pending-list";
import { RecommendedHotelCard, RecommendedHotelSkeleton } from "./RecommendedHotelCard";

/**
 * "Gợi ý cho bạn" on the home page: the top four of the visitor's list. Hidden when the recommender has nothing yet or
 * the list fails: the page has other ways in, and an empty section would only say "nothing here".
 */
export function HomeRecommendations() {
  const isCustomer = useAuthStore((state) => state.user?.role === "customer");
  const { t } = useTranslation("recommendations");
  const query = useRecommendations({ limit: 4 });
  // Just after onboarding the model's own list is seconds away: placeholders until it comes.
  const waiting = useWaitingForOwnList(query.data?.source, isCustomer, query.data?.updating);
  const items = query.data?.items ?? [];
  // Empty while the model rescores a customer who cleared their answers: wait with the placeholders, do not hide.
  if (query.error || (query.data && items.length === 0 && !waiting)) return null;

  const personalized = !!query.data?.personalized;

  return (
    <section className="bg-background py-12">
      <div className="mx-auto max-w-[100rem] px-4 sm:px-6 lg:px-7">
        <div className="mb-8 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <span className="mb-1 block text-xs font-bold tracking-wider text-[#d96a43] uppercase">
              {personalized ? t("home.eyebrowPersonal") : t("home.eyebrowGeneral")}
            </span>
            <h2 className="text-2xl font-bold text-[#16364f] sm:text-3xl">
              {personalized ? t("home.titlePersonal") : t("home.titleGeneral")}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {query.data?.source === "PREFERENCES"
                ? t("home.subtitlePreferences")
                : personalized
                  ? t("home.subtitlePersonal")
                  : isCustomer
                    ? t("home.subtitleCustomer")
                    : t("home.subtitleGuest")}
            </p>
          </div>
          <Link
            href="/recommendations"
            className="inline-flex min-h-10 shrink-0 items-center text-sm font-semibold text-[#1b4360] hover:underline"
          >
            {t("home.viewAll")}
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {query.isLoading || waiting
            ? [0, 1, 2, 3].map((item) => <RecommendedHotelSkeleton key={item} />)
            : items.map((hotel) => (
                <RecommendedHotelCard
                  key={hotel.id}
                  hotel={hotel}
                />
              ))}
        </div>
      </div>
    </section>
  );
}
