"use client";

import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  BedDouble,
  Building2,
  CalendarDays,
  Clock,
  ConciergeBell,
  Globe,
  Images,
  Loader2,
  MapPin,
  Phone,
  ScrollText,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Users,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { BOOKING_LIMITS, type RoomTypeListing, type StayQuery } from "@stayreco/shared";
import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";
import AppBreadcrumb from "@/components/common/breadcrumb/AppBreadcrumb";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/StateViews";
import { buttonVariants } from "@/components/ui/button";
import { getApiErrorCode } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import { useHotelRatingSummary } from "@/features/account/api/rewards-queries";
import { HotelReviews, ratingWord } from "@/features/reviews/components/HotelReviews";
import { StarDisplay } from "@/features/reviews/components/StarRating";
import { useHotelListing } from "../api/stays-queries";
import { autoDiscount, formatMoney, type AutoCampaign } from "../lib/format";
import { DiscountedPrice } from "./DiscountedPrice";
import { usePublicPromotions } from "@/features/blog/blog-queries";
import { bookingItemsParam } from "../lib/params";
import { StaySearchBar } from "./StaySearchBar";
import { HotelBlogPosts, HotelPromotions } from "./HotelExtras";
import { HotelMap } from "@/components/common/map/HotelMap";
import { StayGallery } from "./StayGallery";
import {
  AddOnsPreview,
  AmenityGroups,
  AvailabilityPill,
  CancellationLine,
  RoomStepper,
  defaultPicks,
  Section,
  SectionNav,
  StickyBookingBar,
  offerBlocker,
  stayNights,
  staySearch,
  staySummary,
  summarizePicks,
  type RoomPicks,
} from "./StayParts";

const FALLBACK_IMAGE = "https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1200&q=80";

const POLICY_LABEL_KEYS = ["cancellation", "children", "pets", "smoking"];

/** Bookable rooms first, then by price for the stay; the API order otherwise. */
function sortRooms(rooms: RoomTypeListing[], query: StayQuery) {
  return [...rooms].sort((a, b) => {
    const blockedA = offerBlocker(a.offer, query) ? 1 : 0;
    const blockedB = offerBlocker(b.offer, query) ? 1 : 0;
    if (blockedA !== blockedB) return blockedA - blockedB;
    return (a.offer?.total ?? Infinity) - (b.offer?.total ?? Infinity);
  });
}

function RoomOffer({
  room,
  query,
  hotelId,
  recommendationId,
  picked,
  canAddType,
  canRemove,
  onPick,
  campaigns,
}: {
  room: RoomTypeListing;
  query: StayQuery;
  hotelId: string;
  recommendationId?: string;
  picked: number;
  /** False once the booking holds 8 rooms, or 5 room types and this is not one of them. */
  canAddType: boolean;
  /** False when this type holds the last room picked: a booking never drops to 0 rooms. */
  canRemove: boolean;
  onPick: (rooms: number) => void;
  campaigns?: readonly AutoCampaign[];
}) {
  const { t } = useTranslation("stays");
  const { roomType, offer } = room;
  const image = roomType.images[0]?.url ?? FALLBACK_IMAGE;
  const href = `/hotels/${hotelId}/rooms/${roomType.id}?${staySearch(query, recommendationId)}`;
  // Rooms of several types can be combined, so only no dates or no free room stops a type here; guests are checked
  // against all the rooms picked (`summarizePicks`).
  const pickable = !!offer && offer.available > 0;
  const blocker = pickable ? null : offerBlocker(offer, query);
  const shownAmenities = roomType.amenities.slice(0, 5);
  const moreAmenities = roomType.amenities.length - shownAmenities.length;

  return (
    <article className="overflow-hidden rounded-2xl border border-border bg-card shadow-2xs md:flex">
      <Link href={href} className="relative block aspect-[4/3] shrink-0 bg-muted md:aspect-auto md:w-72" aria-label={t("hotel.viewRoomDetails", { name: roomType.name })}>
        <Image src={image} alt={roomType.name} fill sizes="(min-width: 768px) 288px, 100vw" className="object-cover" />
        {roomType.images.length > 1 && (
          <span className="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-md bg-black/60 px-2 py-1 text-xs font-semibold text-white">
            <Images className="size-3.5" aria-hidden /> {roomType.images.length}
          </span>
        )}
      </Link>

      <div className="flex flex-1 flex-col justify-between gap-4 p-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h3 className="text-lg font-bold text-foreground">
              <Link href={href} className="hover:text-primary hover:underline">
                {roomType.name}
              </Link>
            </h3>
            <AvailabilityPill offer={offer} query={query} />
          </div>
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <li className="inline-flex items-center gap-1.5"><Users className="size-4" aria-hidden /> {t("hotel.maxGuests", { count: roomType.maxOccupancy })}</li>
            <li className="inline-flex items-center gap-1.5"><BedDouble className="size-4" aria-hidden /> {roomType.beds.map((bed) => `${bed.quantity} ${bed.name}`).join(", ") || t("room.noBeds")}</li>
            <li className="inline-flex items-center gap-1.5"><Building2 className="size-4" aria-hidden /> {roomType.areaSqm} m²</li>
          </ul>
          {shownAmenities.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {shownAmenities.map((amenity) => amenity.name).join(" · ")}
              {moreAmenities > 0 && ` · ${t("hotel.moreAmenities", { count: moreAmenities })}`}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-3 border-t border-border pt-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <CancellationLine offer={offer} />
            {blocker && offer && <p className="text-xs font-medium text-amber-800">{blocker}</p>}
          </div>
          <div className="flex items-end justify-between gap-4 sm:flex-col sm:items-end sm:gap-2">
            {offer ? (
              <div className="text-right">
                <p className="text-xs text-muted-foreground">{t("units.nights", { count: stayNights(query) })} · {t("units.rooms", { count: 1 })}</p>
                <p><DiscountedPrice before={offer.perRoomTotal} discount={autoDiscount(offer.perRoomTotal, campaigns)} className="text-xl" /></p>
                <p className="text-xs text-muted-foreground">{t("price.taxesIncluded")}</p>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{t("hotel.pickDatesForPrice")}</p>
            )}
            {pickable ? (
              <RoomStepper
                name={roomType.name}
                value={picked}
                canAdd={picked < offer.available && canAddType}
                canRemove={canRemove}
                onChange={onPick}
              />
            ) : (
              <Link href={href} className={cn(buttonVariants({ variant: "outline" }), "h-10 shrink-0 px-5 whitespace-nowrap")}>
                {t("hotel.viewDetails")}
              </Link>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

export function HotelDetail({ hotelId, query, recommendationId }: { hotelId: string; query: StayQuery; recommendationId?: string }) {
  const { t } = useTranslation("stays");
  const router = useRouter();
  const { data, isLoading, isFetching, isPlaceholderData, error, refetch } = useHotelListing(hotelId, query);
  const rating = useHotelRatingSummary(hotelId).data;
  // Same query as the "offers" box above the rooms, so it is fetched once.
  const campaigns = usePublicPromotions({ hotelId, pageSize: 6 }).data?.promotions;
  // null until the guest changes a stepper: the default pick follows the listing (dates, free rooms) until then.
  const [ownPicks, setPicks] = useState<RoomPicks | null>(null);

  if (isLoading) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Header />
        <main className="mx-auto w-full max-w-[100rem] flex-1 px-4 py-6 sm:px-6 lg:px-7">
          <LoadingState rows={4} label={t("loading.hotel")} className="[&>*:first-of-type]:h-80" />
        </main>
      </div>
    );
  }

  if (error || !data) {
    const notFound = ["HOTEL_NOT_FOUND", "NOT_FOUND"].includes(getApiErrorCode(error) ?? "");
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Header />
        <main className="mx-auto w-full max-w-lg flex-1 px-4 py-16">
          {notFound || !error ? (
            <EmptyState
              icon={Search}
              title={t("hotel.notFoundTitle")}
              description={t("hotel.notFoundDescription")}
              action={
                <Link href="/search" className={cn(buttonVariants(), "h-10")}>
                  {t("hotel.findOther")}
                </Link>
              }
            />
          ) : (
            <ErrorState
              title={t("hotel.loadError")}
              error={error}
              onRetry={() => void refetch()}
              action={
                <Link href="/search" className={cn(buttonVariants({ variant: "ghost" }), "h-10")}>
                  {t("hotel.backToSearch")}
                </Link>
              }
            />
          )}
        </main>
        <Footer />
      </div>
    );
  }

  const { hotel } = data;
  const roomTypes = sortRooms(data.roomTypes, query);
  const bookable = roomTypes.filter((room) => !offerBlocker(room.offer, query));
  const cheapest = bookable[0];
  const images = hotel.images.length > 0 ? hotel.images : [{ id: "fallback", url: FALLBACK_IMAGE, caption: null }];
  const policies = Object.entries(hotel.policies);
  const mapsHref =
    hotel.latitude != null && hotel.longitude != null
      ? `https://www.google.com/maps/search/?api=1&query=${hotel.latitude},${hotel.longitude}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${hotel.name}, ${hotel.address}, ${hotel.city}`)}`;
  const searchHref = `/search?destination=${encodeURIComponent(hotel.city)}&${staySearch(query)}`;
  const updating = isPlaceholderData || isFetching;

  const sectionLinks = [
    { href: "#rooms", label: t("hotel.nav.rooms") },
    { href: "#amenities", label: t("hotel.nav.amenities") },
    ...(hotel.addOns.length > 0 ? [{ href: "#add-ons", label: t("hotel.nav.addOns") }] : []),
    ...(hotel.latitude != null ? [{ href: "#location", label: t("hotel.location") }] : []),
    { href: "#policies", label: t("hotel.nav.policies") },
    { href: "#reviews", label: rating && rating.count > 0 ? t("hotel.nav.reviewsCount", { count: rating.count }) : t("hotel.nav.reviews") },
  ];

  // One booking for every room picked, of one or several room types.
  // The guest's own picks, unless they no longer hold a room (e.g. after a change of dates): then the default again.
  const ownHasRoom = ownPicks !== null && summarizePicks(ownPicks, data.roomTypes, query.guests).rooms > 0;
  const picks = ownHasRoom ? ownPicks : defaultPicks(data.roomTypes, query.rooms, BOOKING_LIMITS.maxRooms);
  const picked = summarizePicks(picks, data.roomTypes, query.guests);
  const pickedTypes = picked.lines.length;
  const canAddType = (roomTypeId: string) =>
    picked.rooms < BOOKING_LIMITS.maxRooms && ((picks[roomTypeId] ?? 0) > 0 || pickedTypes < BOOKING_LIMITS.maxItems);
  const bookingHref =
    `/booking?hotelId=${hotelId}&items=${bookingItemsParam(picked.items)}` +
    `&checkIn=${query.checkIn ?? ""}&checkOut=${query.checkOut ?? ""}&guests=${query.guests}&rooms=${picked.rooms}` +
    (recommendationId ? `&recommendationId=${encodeURIComponent(recommendationId)}` : "");
  const pickedSummary = `${t("units.rooms", { count: picked.rooms })} · ${t("hotel.types", { count: pickedTypes })} · ${t("units.nights", { count: stayNights(query) })}`;

  const primaryAction =
    picked.rooms > 0 ? (
      picked.problem ? (
        <a href="#rooms" className={cn(buttonVariants({ variant: "outline" }), "h-11 px-5 whitespace-nowrap")}>
          {t("hotel.editPicks")}
        </a>
      ) : (
        <Link href={bookingHref} className={cn(buttonVariants(), "h-11 px-5 whitespace-nowrap")}>
          {t("shared.bookRooms", { count: picked.rooms })}
        </Link>
      )
    ) : (
      <a href="#rooms" className={cn(buttonVariants(), "h-11 px-5 whitespace-nowrap")}>
        {t("hotel.pickRooms")}
      </a>
    );

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground antialiased">
      <Header />
      <main className="mx-auto w-full max-w-[100rem] flex-grow px-4 pt-5 pb-28 sm:px-6 lg:px-7 lg:pb-10">
        <AppBreadcrumb
          items={[
            { label: t("shared.breadcrumbHome"), href: "/" },
            { label: t("shared.hotelsIn", { city: hotel.city }), href: searchHref },
            { label: hotel.name },
          ]}
          className="mb-4"
        />

        <header className="mb-4 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {hotel.starRating ? (
                <span className="inline-flex items-center gap-1" aria-label={`${hotel.starRating} sao`}>
                  <StarDisplay value={hotel.starRating} size="size-4" />
                </span>
              ) : null}
              {rating && rating.count > 0 && (
                <a
                  href="#reviews"
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-primary px-2 py-1 text-sm font-semibold text-primary-foreground hover:opacity-90"
                >
                  <Star className="size-3.5 fill-current" aria-hidden /> {rating.average.toFixed(1)} {ratingWord(rating.average)}
                  <span className="font-normal opacity-80">· {t("hotel.reviewCount", { count: rating.count })}</span>
                </a>
              )}
            </div>
            <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{hotel.name}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-4 shrink-0" aria-hidden /> {hotel.address}, {hotel.city}
              </span>
              <a href={mapsHref} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary hover:underline">
                {t("hotel.viewMap")}
              </a>
            </p>
          </div>
        </header>

        <StayGallery images={images} alt={hotel.name} />

        <SectionNav links={sectionLinks} />

        <div className="mt-6 grid items-start gap-6 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-8">
            <HotelPromotions hotelId={hotelId} />

            <section id="stay" aria-label={t("shared.yourStay")} className="scroll-mt-36">
              <h2 className="mb-2 flex items-center gap-2 text-sm font-bold">
                <CalendarDays className="size-4 text-primary" aria-hidden /> {t("shared.yourStay")}
                {updating && <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-label={t("shared.updatingPrice")} />}
              </h2>
              <StaySearchBar
                key={staySearch(query)}
                showDestination={false}
                submitLabel={t("shared.updatePrice")}
                initialCheckIn={query.checkIn}
                initialCheckOut={query.checkOut}
                initialGuests={query.guests}
                initialRooms={query.rooms}
                onSearch={(params) => router.replace(`/hotels/${hotelId}?${staySearch(params, recommendationId)}`, { scroll: false })}
              />
            </section>

            <section id="rooms" className="scroll-mt-36 space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <h2 className="text-lg font-bold">{t("hotel.nav.rooms")}</h2>
                <span className="text-sm text-muted-foreground">
                  {staySummary(query)} · {t("hotel.bookableTypes", { bookable: bookable.length, total: roomTypes.length })}
                </span>
              </div>
              <div className={cn("space-y-4 transition-opacity", updating && "opacity-60")}>
                {roomTypes.map((room) => (
                  <RoomOffer
                    key={room.roomType.id}
                    room={room}
                    query={query}
                    hotelId={hotelId}
                    recommendationId={recommendationId}
                    picked={picks[room.roomType.id] ?? 0}
                    canAddType={canAddType(room.roomType.id)}
                    canRemove={picked.rooms > 1}
                    onPick={(rooms) => setPicks({ ...picks, [room.roomType.id]: rooms })}
                    campaigns={campaigns}
                  />
                ))}
                {roomTypes.length > 1 && (
                  <p className="text-xs text-muted-foreground">
                    {t("hotel.multiTypes", { maxItems: BOOKING_LIMITS.maxItems, maxRooms: BOOKING_LIMITS.maxRooms })}
                  </p>
                )}
              </div>
              {roomTypes.length === 0 && (
                <EmptyState icon={BedDouble} title={t("hotel.noRoomTypesTitle")} description={t("hotel.noRoomTypesDescription")} />
              )}
              {roomTypes.length > 0 && bookable.length === 0 && (
                <EmptyState
                  icon={CalendarDays}
                  title={t("hotel.noMatchTitle")}
                  description={t("hotel.noMatchDescription")}
                  action={
                    <a href="#stay" className={cn(buttonVariants({ variant: "outline" }), "h-10")}>
                      {t("shared.changeStay")}
                    </a>
                  }
                />
              )}
            </section>

            <Section id="overview" title={t("hotel.overview")} icon={Building2}>
              <p className="text-sm leading-relaxed whitespace-pre-line text-muted-foreground">
                {hotel.description || t("hotel.noDescription")}
              </p>
              {(hotel.phone || hotel.website) && (
                <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm">
                  {hotel.phone && (
                    <a href={`tel:${hotel.phone}`} className="inline-flex min-h-10 items-center gap-1.5 font-semibold text-primary hover:underline">
                      <Phone className="size-4" aria-hidden /> {hotel.phone}
                    </a>
                  )}
                  {hotel.website && (
                    <a href={hotel.website} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1.5 font-semibold text-primary hover:underline">
                      <Globe className="size-4" aria-hidden /> {t("hotel.website")}
                    </a>
                  )}
                </div>
              )}
            </Section>

            <Section id="amenities" title={t("hotel.nav.amenities")} icon={Sparkles}>
              <AmenityGroups amenities={hotel.amenities} />
            </Section>

            {hotel.addOns.length > 0 && (
              <Section id="add-ons" title={t("hotel.nav.addOns")} icon={ConciergeBell}>
                <p className="mb-3 text-sm text-muted-foreground">
                  {t("hotel.addOnsNote")}
                </p>
                <AddOnsPreview addOns={hotel.addOns} />
              </Section>
            )}

            {hotel.latitude != null && hotel.longitude != null && (
              <Section id="location" title={t("hotel.location")} icon={MapPin}>
                <HotelMap points={[{ id: hotel.id, lat: hotel.latitude, lng: hotel.longitude, title: hotel.name }]} />
                <p className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
                  <span>{hotel.address}, {hotel.city}</span>
                  <a href={mapsHref} target="_blank" rel="noreferrer" className="font-semibold text-primary hover:underline">{t("hotel.openMaps")}</a>
                </p>
              </Section>
            )}

            <HotelBlogPosts hotelId={hotelId} />

            <Section id="policies" title={t("hotel.policies")} icon={ScrollText}>
              <dl className="grid gap-4 text-sm sm:grid-cols-2">
                <div className="rounded-xl bg-muted p-3">
                  <dt className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"><Clock className="size-3.5" aria-hidden /> {t("shared.checkIn")}</dt>
                  <dd className="mt-1 text-base font-bold">{t("hotel.fromTime", { time: hotel.checkInTime ?? "14:00" })}</dd>
                </div>
                <div className="rounded-xl bg-muted p-3">
                  <dt className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"><Clock className="size-3.5" aria-hidden /> {t("shared.checkOut")}</dt>
                  <dd className="mt-1 text-base font-bold">{t("hotel.beforeTime", { time: hotel.checkOutTime ?? "12:00" })}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="font-semibold">{t("hotel.policyLabels.cancellation")}</dt>
                  <dd className="text-muted-foreground">
                    {hotel.cancellationPolicy.freeCancellationDays == null
                      ? t("hotel.noFreeCancel", { percent: hotel.cancellationPolicy.feePercent })
                      : t("hotel.freeCancel", { time: hotel.checkInTime ?? "14:00", days: hotel.cancellationPolicy.freeCancellationDays, percent: hotel.cancellationPolicy.feePercent })}
                  </dd>
                </div>
                {hotel.lateCheckoutPolicy && (
                  <div className="sm:col-span-2">
                    <dt className="font-semibold">{t("hotel.lateCheckout")}</dt>
                    <dd className="text-muted-foreground">
                      {t("hotel.lateCheckoutText", {
                        grace: hotel.lateCheckoutPolicy.graceMinutes,
                        cutoff: hotel.lateCheckoutPolicy.cutoffTime,
                        before: hotel.lateCheckoutPolicy.beforeCutoffPercent,
                        after: hotel.lateCheckoutPolicy.afterCutoffPercent,
                      })}
                    </dd>
                  </div>
                )}
                {policies
                  .filter(([key]) => key !== "cancellation")
                  .map(([key, value]) => (
                    <div key={key} className="sm:col-span-2">
                      <dt className="font-semibold">{POLICY_LABEL_KEYS.includes(key) ? t(`hotel.policyLabels.${key}`) : key}</dt>
                      <dd className="text-muted-foreground">{value}</dd>
                    </div>
                  ))}
              </dl>
            </Section>

            <HotelReviews hotelId={hotelId} />
          </div>

          <aside className="hidden space-y-4 lg:sticky lg:top-36 lg:col-span-4 lg:block">
            <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <p className="text-sm text-muted-foreground">{staySummary(query)}</p>
              {picked.rooms > 0 ? (
                <>
                  <p className="mt-2 text-xs text-muted-foreground">{t("hotel.yourRooms")}</p>
                  <ul className="mt-1 space-y-1 text-sm">
                    {picked.lines.map((line) => (
                      <li key={line.room.roomType.id} className="flex justify-between gap-3">
                        <span className="min-w-0 truncate">
                          {line.rooms} × {line.room.roomType.name}
                        </span>
                        <span className="shrink-0 font-semibold">{formatMoney(line.room.offer!.perRoomTotal * line.rooms)}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 flex items-baseline justify-between gap-3 border-t border-border pt-3">
                    <span className="text-sm font-semibold">{t("hotel.totalOf", { summary: pickedSummary })}</span>
                    <DiscountedPrice before={picked.total} discount={autoDiscount(picked.total, campaigns)} className="text-2xl" />
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {autoDiscount(picked.total, campaigns) > 0 ? t("price.taxesIncluded") : t("hotel.taxesDiscountLater")}
                  </p>
                  {picked.problem && <p className="mt-2 text-xs font-medium text-amber-800">{picked.problem}</p>}
                  <div className="mt-4 [&>a]:w-full">{primaryAction}</div>
                </>
              ) : cheapest?.offer ? (
                <>
                  <p className="mt-2 text-xs text-muted-foreground">{t("hotel.lowestPrice")}</p>
                  <p><DiscountedPrice before={cheapest.offer.total} discount={autoDiscount(cheapest.offer.total, campaigns)} className="text-2xl" /></p>
                  <p className="text-xs text-muted-foreground">{cheapest.roomType.name} · {t("hotel.taxesIncludedLower")}</p>
                  <CancellationLine offer={cheapest.offer} className="mt-3" />
                  <div className="mt-4 [&>a]:w-full">{primaryAction}</div>
                </>
              ) : (
                <>
                  <p className="mt-2 text-sm font-semibold">{t("hotel.noMatchShort")}</p>
                  <p className="text-sm text-muted-foreground">{t("hotel.changeToSeeRooms")}</p>
                  <a href="#stay" className={cn(buttonVariants({ variant: "outline" }), "mt-4 h-11 w-full")}>
                    {t("shared.changeStay")}
                  </a>
                </>
              )}
            </section>
            <section className="rounded-2xl border border-border bg-card p-5 text-sm shadow-2xs">
              <h2 className="mb-1 flex items-center gap-2 font-bold">
                <ShieldCheck className="size-4 text-primary" aria-hidden /> {t("hotel.bookWithUs")}
              </h2>
              <p className="text-muted-foreground">{t("hotel.bookWithUsText")}</p>
            </section>
          </aside>
        </div>
      </main>

      <StickyBookingBar
        price={
          picked.rooms > 0 ? (
            <>
              <span className="block text-xs text-muted-foreground">{pickedSummary}</span>
              <DiscountedPrice before={picked.total} discount={autoDiscount(picked.total, campaigns)} className="text-lg" />
            </>
          ) : cheapest?.offer ? (
            <>
              <span className="block text-xs text-muted-foreground">{t("hotel.from")}</span>
              <DiscountedPrice before={cheapest.offer.total} discount={autoDiscount(cheapest.offer.total, campaigns)} className="text-lg" />
            </>
          ) : (
            <span className="text-sm font-semibold">{t("hotel.noMatchShort")}</span>
          )
        }
        note={picked.problem ?? staySummary(query)}
        action={
          cheapest || picked.rooms > 0 ? (
            primaryAction
          ) : (
            <a href="#stay" className={cn(buttonVariants({ variant: "outline" }), "h-11 px-4")}>
              {t("hotel.changeDates")}
            </a>
          )
        }
      />
      <Footer />
    </div>
  );
}
