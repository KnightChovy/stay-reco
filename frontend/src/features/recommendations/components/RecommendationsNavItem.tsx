"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { ArrowRight, BedDouble, Heart } from "lucide-react";
import type { Recommendations } from "@stayreco/shared";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { formatMoney } from "@/features/stays/lib/format";
import { useAuthStore } from "@/lib/auth-store";
import { cn } from "@/lib/utils";
import { useRecommendations } from "../api/recommendation-queries";
import { SEEN_TOP, useSeenRecommendations } from "../lib/seen-store";

const HREF = "/recommendations";
/** A longer given name would push the header links apart; the generic label is used instead. */
const MAX_NAME_LENGTH = 12;

/**
 * The header's entry to the recommendations: one warm pill, the only one in the header (navy stays for search and
 * sign-in), named after the customer, with a dot while the top of their list holds hotels they have not seen yet. On
 * desktop, hovering it previews the first three hotels with the reason each was picked.
 */
export function RecommendationsNavItem({ active }: { active: boolean }) {
  const { t } = useTranslation("common");
  const { data, isLoading, top, label, hasNew, markSeen } = useRecommendationsNav(active);

  const linkProps = {
    href: HREF,
    "aria-current": active ? ("page" as const) : undefined,
    className: "group relative py-4 text-base leading-6 focus-visible:outline-none",
  };
  const pill = <RecommendationsPill label={label} active={active} hasNew={hasNew} />;

  // Nothing to preview (the recommender has not run yet): a plain link.
  if (!isLoading && top.length === 0) return <Link {...linkProps}>{pill}</Link>;

  return (
    <HoverCard onOpenChange={(open) => open && markSeen()}>
      <HoverCardTrigger delay={250} closeDelay={150} render={<Link {...linkProps} />}>
        {pill}
      </HoverCardTrigger>
      <HoverCardContent align="start" sideOffset={2} className="w-96 overflow-hidden rounded-2xl p-0 shadow-dialog">
        <p className="border-b border-border bg-warning-soft px-4 py-3 text-xs font-semibold text-warning">
          {previewHeading(data, t)}
        </p>
        {isLoading ? (
          <div className="space-y-2 p-3" aria-hidden="true">
            {[0, 1, 2].map((row) => (
              <div key={row} className="h-14 animate-pulse rounded-xl bg-muted" />
            ))}
          </div>
        ) : (
          <ul className="p-2">
            {top.map((hotel, index) => (
              <li key={hotel.id} className="sr-reco-item" style={{ animationDelay: `${index * 60}ms` }}>
                <Link
                  href={`/hotels/${hotel.id}${hotel.recommendationId ? `?recommendationId=${hotel.recommendationId}` : ""}`}
                  className="group/item flex items-start gap-3 rounded-xl p-2 transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                >
                  <span className="relative size-16 shrink-0 overflow-hidden rounded-lg bg-muted">
                    {hotel.coverImageUrl ? (
                      <Image
                        src={hotel.coverImageUrl}
                        alt=""
                        fill
                        sizes="64px"
                        className="object-cover transition-transform duration-300 group-hover/item:scale-110"
                      />
                    ) : (
                      <BedDouble className="absolute inset-0 m-auto size-5 text-muted-foreground" aria-hidden="true" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-foreground group-hover/item:text-primary">
                      {hotel.name}
                    </span>
                    <span className="mt-0.5 line-clamp-2 text-xs leading-4 text-muted-foreground">
                      {hotel.reason ?? hotel.city}
                    </span>
                    {hotel.pricePerNightFrom !== null && (
                      <span className="mt-1 block text-xs whitespace-nowrap text-muted-foreground">
                        {t("header.recoPreview.from")}{" "}
                        <span className="text-sm font-bold text-primary tabular-nums">
                          {formatMoney(hotel.pricePerNightFrom)}
                        </span>{" "}
                        {t("header.recoPreview.perNight")}
                      </span>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <Link
          href={HREF}
          className="flex items-center justify-end gap-1.5 border-t border-border px-4 py-3 text-sm font-semibold text-primary transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
        >
          {t("header.recoPreview.seeAll", { count: data?.items.length ?? 0 })}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </HoverCardContent>
    </HoverCard>
  );
}

/** The mobile menu has no hover: the same pill, as a plain link. */
export function RecommendationsMobileItem({ active, onNavigate }: { active: boolean; onNavigate: () => void }) {
  const { label, hasNew } = useRecommendationsNav(active);
  return (
    <Link
      href={HREF}
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
      className="group rounded-lg px-4 py-2 focus-visible:outline-none"
    >
      <RecommendationsPill label={label} active={active} hasNew={hasNew} />
    </Link>
  );
}

/** Styled by `.sr-reco-pill` in globals.css. */
function RecommendationsPill({ label, active, hasNew }: { label: string; active: boolean; hasNew: boolean }) {
  const { t } = useTranslation("common");
  return (
    // The nudge plays once, when new hotels are found, not on every page.
    <span className={cn("sr-reco-pill", hasNew && "sr-reco-pill--nudge")} data-active={active || undefined}>
      <Heart className="sr-reco-pill__icon size-4 shrink-0" aria-hidden="true" />
      {label}
      {hasNew && (
        <>
          <span className="sr-reco-pill__dot" aria-hidden="true" />
          <span className="sr-only">{t("header.recoPreview.newAria")}</span>
        </>
      )}
    </span>
  );
}

function useRecommendationsNav(active: boolean) {
  const { t } = useTranslation("common");
  const user = useAuthStore((state) => state.user);
  const customerId = user?.role === "customer" ? user.id : undefined;
  const { data, isLoading } = useRecommendations();
  const top = (data?.items ?? []).slice(0, SEEN_TOP);
  const seen = useSeenRecommendations((state) => (customerId ? state.seen[customerId] : undefined));
  const storeMarkSeen = useSeenRecommendations((state) => state.markSeen);
  const [seenReady, setSeenReady] = useState(false);

  useEffect(() => {
    void Promise.resolve(useSeenRecommendations.persist.rehydrate()).then(() => setSeenReady(true));
  }, []);

  const topIds = top.map((hotel) => hotel.id).join(",");
  const markSeen = () => {
    if (customerId && topIds) storeMarkSeen(customerId, topIds.split(","));
  };
  // Opening the page counts as seeing the list.
  useEffect(() => {
    if (active && seenReady && customerId && topIds) storeMarkSeen(customerId, topIds.split(","));
  }, [active, seenReady, customerId, topIds, storeMarkSeen]);

  // Only a list of their own can hold something new for them; the signed-out list is the same for everyone.
  const hasNew =
    seenReady && !active && Boolean(data?.personalized) && top.some((hotel) => !seen?.includes(hotel.id));

  const givenName = user?.name?.trim().split(/\s+/).at(-1);
  const label =
    customerId && givenName && givenName.length <= MAX_NAME_LENGTH
      ? t("header.nav.recommendationsFor", { name: givenName })
      : t("header.nav.recommendations");

  return { data, isLoading, top, label, hasNew, markSeen };
}

function previewHeading(data: Recommendations | undefined, t: (key: string) => string) {
  if (!data?.personalized) return t("header.recoPreview.popular");
  if (data.source === "MODEL" && (data.profile?.stays ?? 0) > 0) return t("header.recoPreview.fromStays");
  return t("header.recoPreview.fromPreferences");
}
