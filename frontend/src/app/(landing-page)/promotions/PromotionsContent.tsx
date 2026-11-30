'use client';

import { useState } from 'react';

import Link from 'next/link';
import { useTranslation } from 'react-i18next';
import { ArrowRight, BadgePercent, CalendarClock, Coins, Gift, LogIn, Search, Ticket, TicketCheck } from 'lucide-react';
import type { Voucher } from '@stayreco/shared';
import AppBreadcrumb from '@/components/common/breadcrumb/AppBreadcrumb';
import HotelCard from '@/components/common/card/HotelCard';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/lib/auth-store';
import { useMyLoyalty, useMyVouchers } from '@/features/account/api/rewards-queries';
import { describeVoucherDiscount, formatPoints, TIER_LABELS } from '@/features/account/lib/rewards-labels';
import { VoucherCodeCopy } from '@/features/account/rewards/VoucherCodeCopy';
import { useHotelSearch } from '@/features/stays/api/stays-queries';
import { usePublicPromotions } from '@/features/blog/blog-queries';
import type { PublicPromotion } from '@stayreco/shared';
import { promotionValue } from '@/features/blog/promotion-value';
import { discountLabel, formatDate, formatMoney } from '@/features/stays/lib/format';
import { defaultStay, nightsBetween } from '@/features/stays/lib/params';

const DEALS_STAY = {
  destination: 'Đà Nẵng',
  ...defaultStay(14, 2),
  guests: 2,
  rooms: 1,
  page: 1,
  pageSize: 4,
  sort: 'price-asc' as const,
};

const STEPS = [
  { icon: Ticket, key: 'collect' },
  { icon: Search, key: 'pick' },
  { icon: BadgePercent, key: 'apply' },
] as const;

/**
 * The promotions page: the customer's own discount codes and StayMiles, hotels to use them at, and how a discount
 * reaches the bill. Hotel campaigns apply on their own, so their prices already show in search.
 */
export default function PromotionsContent() {
  const { t } = useTranslation('home');
  const user = useAuthStore((state) => state.user);
  const hasHydrated = useAuthStore((state) => state.hasHydrated);
  const isCustomer = hasHydrated && user?.role === 'customer';

  return (
    <>
      <AppBreadcrumb items={[{ label: t('promotions.home'), href: '/' }, { label: t('promotions.breadcrumb') }]} className="mb-4" />

      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#1b4360] to-[#0b1f30] px-6 py-8 text-white shadow-sm sm:px-10 sm:py-10">
        <div className="absolute inset-0 opacity-15 bg-[radial-gradient(#ffffff_1px,transparent_1px)] [background-size:16px_16px]" aria-hidden />
        <div className="relative flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/20 px-3 py-1 text-xs font-semibold text-amber-200">
              <BadgePercent className="size-3.5" aria-hidden /> {t('promotions.badge')}
            </span>
            <h1 className="mt-3 text-2xl font-bold leading-tight sm:text-4xl">{t('promotions.title')}</h1>
            <p className="mt-2 text-sm leading-relaxed text-white/80 sm:text-base">{t('promotions.intro')}</p>
          </div>
          <Link href="/search" className={cn(buttonVariants({ variant: 'secondary' }), 'h-11 shrink-0 gap-2 px-5')}>
            <Search className="size-4" aria-hidden /> {t('promotions.search')}
          </Link>
        </div>
      </section>

      <ActivePromotions />

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-2xs lg:col-span-2" aria-labelledby="my-codes">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 id="my-codes" className="flex items-center gap-2 text-lg font-bold text-gray-900">
              <TicketCheck className="size-5 text-primary" aria-hidden /> {t('promotions.codes.title')}
            </h2>
            {isCustomer && (
              <Link href="/account/rewards" className="text-sm font-semibold text-primary hover:underline">
                {t('promotions.codes.all')}
              </Link>
            )}
          </div>
          {isCustomer ? <MyVouchers /> : <SignInPrompt text={t('promotions.codes.signIn')} />}
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-2xs" aria-labelledby="my-points">
          <h2 id="my-points" className="mb-4 flex items-center gap-2 text-lg font-bold text-gray-900">
            <Coins className="size-5 text-amber-600" aria-hidden /> {t('promotions.points.title')}
          </h2>
          {isCustomer ? <MyPoints /> : <SignInPrompt text={t('promotions.points.signIn')} />}
        </section>
      </div>

      <section className="mt-6" aria-labelledby="how-it-works">
        <h2 id="how-it-works" className="mb-3 text-lg font-bold text-gray-900">{t('promotions.how.title')}</h2>
        <ol className="grid gap-4 sm:grid-cols-3">
          {STEPS.map(({ icon: Icon, key }, index) => (
            <li key={key} className="rounded-2xl border border-gray-200 bg-white p-5 shadow-2xs">
              <div className="mb-3 flex items-center gap-2">
                <span className="grid size-7 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground">{index + 1}</span>
                <Icon className="size-5 text-primary" aria-hidden />
              </div>
              <h3 className="text-sm font-bold text-gray-900">{t(`promotions.how.${key}.title`)}</h3>
              <p className="mt-1 text-xs leading-relaxed text-gray-500">{t(`promotions.how.${key}.text`)}</p>
            </li>
          ))}
        </ol>
      </section>

      <Deals />
    </>
  );
}

function SignInPrompt({ text }: { text: string }) {
  const { t } = useTranslation('home');
  return (
    <div className="flex flex-col items-start gap-3 rounded-xl bg-muted/50 p-4">
      <p className="text-sm text-gray-600">{text}</p>
      <Link href="/login?next=%2Fpromotions" className={cn(buttonVariants(), 'h-10 gap-2')}>
        <LogIn className="size-4" aria-hidden /> {t('promotions.signIn')}
      </Link>
    </div>
  );
}

function MyVouchers() {
  const { t } = useTranslation('home');
  const vouchers = useMyVouchers({ active: true, page: 1, pageSize: 6 });
  const items = vouchers.data?.vouchers ?? [];

  if (vouchers.isLoading) {
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        {[0, 1].map((key) => <div key={key} className="h-28 animate-pulse rounded-xl bg-gray-100" />)}
      </div>
    );
  }
  if (vouchers.isError) {
    return (
      <div className="flex items-center gap-3 text-sm text-gray-500">
        {t('promotions.codes.error')}
        <Button variant="outline" size="sm" onClick={() => void vouchers.refetch()}>{t('promotions.retry')}</Button>
      </div>
    );
  }
  if (items.length === 0) {
    return (
      <div className="flex items-start gap-3 rounded-xl bg-muted/50 p-4">
        <Gift className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
        <p className="text-sm text-gray-600">{t('promotions.codes.empty')}</p>
      </div>
    );
  }
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {items.map((voucher) => <VoucherTicket key={voucher.id} voucher={voucher} />)}
    </ul>
  );
}

/** One code as a ticket: what it takes off, under which conditions, and the code to copy. */
function VoucherTicket({ voucher }: { voucher: Voucher }) {
  const { t } = useTranslation('home');
  return (
    <li className="flex overflow-hidden rounded-xl border border-dashed border-primary/30 bg-primary/[0.03]">
      <div className="grid w-16 shrink-0 place-items-center border-r border-dashed border-primary/30 bg-primary/10 text-primary">
        <BadgePercent className="size-6" aria-hidden />
      </div>
      <div className="min-w-0 flex-1 space-y-1 p-3">
        <p className="text-sm font-bold text-gray-900">{describeVoucherDiscount(voucher)}</p>
        <p className="truncate text-xs text-gray-600">{voucher.promotionName}</p>
        <p className="text-xs text-gray-500">
          {voucher.minBookingAmount ? t('promotions.codes.minimum', { amount: formatMoney(voucher.minBookingAmount) }) : t('promotions.codes.noMinimum')}
          {' · '}
          {voucher.hotelId ? t('promotions.codes.oneHotel') : t('promotions.codes.anyHotel')}
        </p>
        {voucher.expiresAt && (
          <p className="flex items-center gap-1 text-xs text-amber-700">
            <CalendarClock className="size-3.5" aria-hidden /> {t('promotions.codes.expires', { date: formatDate(voucher.expiresAt.slice(0, 10)) })}
          </p>
        )}
        <VoucherCodeCopy code={voucher.code} className="pt-1" />
      </div>
    </li>
  );
}

function MyPoints() {
  const { t } = useTranslation('home');
  const loyalty = useMyLoyalty();
  const account = loyalty.data;

  if (loyalty.isLoading) return <div className="h-32 animate-pulse rounded-xl bg-gray-100" />;
  if (!account) return <p className="text-sm text-gray-500">{t('promotions.points.none')}</p>;

  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-gradient-to-br from-amber-50 to-amber-100/60 p-4 ring-1 ring-amber-200">
        <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">{TIER_LABELS[account.tier]}</p>
        <p className="mt-1 text-2xl font-bold text-gray-900">{formatPoints(account.pointsBalance)}</p>
        <p className="text-xs text-gray-600">{t('promotions.points.worth', { amount: formatMoney(account.balanceValue) })}</p>
      </div>
      {account.nextTier && (
        <p className="text-xs text-gray-600">
          {t('promotions.points.nextTier', { points: formatPoints(account.nextTier.pointsNeeded), tier: TIER_LABELS[account.nextTier.tier] })}
        </p>
      )}
      <Link href="/account/rewards" className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">
        {t('promotions.points.more')} <ArrowRight className="size-4" aria-hidden />
      </Link>
    </div>
  );
}

/** A few good-value stays to use a code on, cheapest first. */
function Deals() {
  const { t } = useTranslation('home');
  const search = useHotelSearch(DEALS_STAY);
  const hotels = search.data?.hotels ?? [];
  const nights = Math.max(nightsBetween(DEALS_STAY.checkIn, DEALS_STAY.checkOut), 1);
  const href = (id: string) =>
    `/hotels/${id}?checkIn=${DEALS_STAY.checkIn}&checkOut=${DEALS_STAY.checkOut}&guests=${DEALS_STAY.guests}&rooms=${DEALS_STAY.rooms}`;

  if (!search.isLoading && hotels.length === 0) return null;
  return (
    <section className="mt-8" aria-labelledby="deals">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <h2 id="deals" className="text-lg font-bold text-gray-900">{t('promotions.deals.title', { destination: DEALS_STAY.destination })}</h2>
          <p className="text-sm text-gray-500">{t('promotions.deals.subtitle')}</p>
        </div>
        <Link
          href={`/search?destination=${encodeURIComponent(DEALS_STAY.destination)}&sort=price-asc`}
          className="shrink-0 text-sm font-semibold text-primary hover:underline"
        >
          {t('promotions.deals.all')}
        </Link>
      </div>
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {search.isLoading
          ? [0, 1, 2, 3].map((key) => <div key={key} className="h-[360px] animate-pulse rounded-2xl border border-gray-200 bg-gray-100" />)
          : hotels.map((stay) => (
              <HotelCard
                key={stay.id}
                id={stay.id}
                name={stay.name}
                image={stay.coverImageUrl ?? 'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=800&q=80'}
                starBadge={stay.starRating ? t('featured.stars', { count: stay.starRating }) : t('featured.stay')}
                location={stay.city}
                rating={stay.rating ?? 0}
                reviewCount={stay.reviewCount}
                tags={[stay.freeCancellation ? t('featured.freeCancel') : t('featured.nonRefundable')]}
                cancellationPolicy={stay.freeCancellation ? t('featured.freeCancelPolicy') : t('featured.nonRefundable')}
                price={formatMoney(stay.fromTotal / nights)}
                originalPrice={stay.fromTotalBeforeDiscount != null ? formatMoney(stay.fromTotalBeforeDiscount / nights) : undefined}
                discountLabel={discountLabel(stay.bestPromotion?.amount, stay.fromTotalBeforeDiscount)}
                pricePeriod={t('hero.perNight')}
                detailsHref={href(stay.id)}
                layout="grid"
              />
            ))}
      </div>
    </section>
  );
}

const PROMO_CITIES = ['Hà Nội', 'Đà Nẵng', 'TP. Hồ Chí Minh'];

/** Campaigns that apply by themselves today (`GET /promotions`), ending soonest first. */
function ActivePromotions() {
  const { t } = useTranslation('home');
  const [city, setCity] = useState<string | undefined>();
  const { data, isPending, isError } = usePublicPromotions({ city, sort: 'ending_soon', pageSize: 12 });
  const promotions = data?.promotions ?? [];

  return (
    <section className="mt-6 rounded-2xl border border-gray-200 bg-white p-5 shadow-2xs" aria-labelledby="active-promos">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 id="active-promos" className="flex items-center gap-2 text-lg font-bold text-gray-900">
          <BadgePercent className="size-5 text-rose-600" aria-hidden /> {t('promotions.active.title')}
        </h2>
        <div className="flex gap-2 overflow-x-auto no-scrollbar">
          {[undefined, ...PROMO_CITIES].map((c) => (
            <button
              key={c ?? 'all'}
              type="button"
              onClick={() => setCity(c)}
              className={cn(
                'shrink-0 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-medium',
                city === c ? 'border-primary bg-primary text-primary-foreground' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50',
              )}
            >
              {c ?? t('promotions.active.all')}
            </button>
          ))}
        </div>
      </div>
      {isPending ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((k) => <div key={k} className="h-32 animate-pulse rounded-xl bg-gray-100" />)}
        </div>
      ) : isError ? (
        <p className="text-sm text-gray-500">{t('promotions.active.error')}</p>
      ) : promotions.length === 0 ? (
        <p className="text-sm text-gray-500">{t('promotions.active.empty')}</p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {promotions.map((promo) => <li key={promo.id}><PromotionCard promo={promo} /></li>)}
        </ul>
      )}
    </section>
  );
}


function PromotionCard({ promo }: { promo: PublicPromotion }) {
  const { t } = useTranslation('home');
  const href = promo.hotel ? `/hotels/${promo.hotel.id}` : '/search';
  return (
    <Link href={href} className="flex h-full flex-col rounded-xl border border-rose-100 bg-rose-50/40 p-4 transition hover:border-rose-300 hover:shadow-sm">
      <span className="text-xl font-extrabold text-rose-600">{promotionValue(promo, t)}</span>
      <h3 className="mt-1 line-clamp-2 text-sm font-bold text-gray-900">{promo.name}</h3>
      {promo.description && <p className="mt-1 line-clamp-2 text-xs text-gray-500">{promo.description}</p>}
      <div className="mt-auto pt-3 text-xs text-gray-600 space-y-0.5">
        <p className="truncate font-medium">{promo.hotel ? `${promo.hotel.name} · ${promo.hotel.city}` : t('promotions.active.platform')}</p>
        {promo.minBookingAmount != null && <p>{t('promotions.active.min', { amount: formatMoney(promo.minBookingAmount) })}</p>}
        <p>{promo.validTo ? t('promotions.active.until', { date: formatDate(promo.validTo) }) : t('promotions.active.noEnd')}</p>
      </div>
    </Link>
  );
}
