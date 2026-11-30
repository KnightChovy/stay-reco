'use client';

import Link from 'next/link';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';
import HotelCard from '@/components/common/card/HotelCard';
import DestinationCard from '@/components/common/card/DestinationCard';
import { useBlogPosts } from '@/features/blog/blog-queries';
import { toArticleCard } from '@/features/blog/to-article-card';
import ArticleCard from '@/components/common/card/ArticleCard';
import { StaySearchBar } from '@/features/stays/components/StaySearchBar';
import { useHotelSearch } from '@/features/stays/api/stays-queries';
import { discountLabel, formatDate, formatMoney } from '@/features/stays/lib/format';
import { defaultStay, nightsBetween } from '@/features/stays/lib/params';
import { HomeRecommendations } from '@/features/recommendations/components/HomeRecommendations';
import { useTranslation } from 'react-i18next';

const FEATURED_STAYS = {
  destination: 'Đà Nẵng',
  ...defaultStay(7, 2),
  guests: 2,
  rooms: 1,
  page: 1,
  pageSize: 4,
  sort: 'recommended' as const,
};

export default function HomePage() {
  const { t } = useTranslation('home');
  const { data: featuredData, isLoading: featuredLoading, error: featuredError, refetch: refetchFeatured } =
    useHotelSearch(FEATURED_STAYS);
  const featuredStays = featuredData?.hotels ?? [];
  const featuredNights = nightsBetween(FEATURED_STAYS.checkIn, FEATURED_STAYS.checkOut);
  const featuredHotel = featuredStays[0];
  const featuredHref = (hotelId: string) =>
    `/hotels/${hotelId}?checkIn=${FEATURED_STAYS.checkIn}&checkOut=${FEATURED_STAYS.checkOut}&guests=2&rooms=1`;


  // Fixed list until the backend serves `GET /destinations`; no hotel counts, since they would be made up.
  const destinations = [
    {
      name: 'Hội An',
      image: 'https://lh3.googleusercontent.com/aida-public/AB6AXuAsiNPMoR80a471Yprz9VZm8dWikwo5riP15btQ6MV0P-HYp9ZIqLT5SuGAzJPDQ_c-DBH1zJ9mRckeYXHHsXpQfrd8EyhqzD2-J1kc9xqODOMJs9XHhwnqZk7phj0SObVWzHXhV81SHb5IqHiqjxbEdsqA3GRKzT5of_JsHY0n19frLX5HIo7GIJvjTBsKha1EEgXNMT2HTIXVJ8aiB75ppqFkrUNHCgqCuDxbHqSe3pznv7LEWJTK',
      countText: t('destinations.explore'),
      href: `/search?destination=${encodeURIComponent('Hội An')}`,
    },
    {
      name: 'Đà Lạt',
      image: 'https://lh3.googleusercontent.com/aida-public/AB6AXuDQJJI3prPOAY-_on21KHQ8vwpEZEq529kN0Q4BMs9C3_Y8nqlgs2REq8l8_Dszj-oK8RxqWDtmUd7oF5C2zWkayEpQm3Wm71mekprEsxJAnTWQicloD1nyzuFQ1rWXVc1PA60tYY8JpiDrHEUFjmBvd5dXJz9LhFPBpJVyEs6IStqidRaOwjetbRRMz6DfSFfybAASCWBAcKodqOJjvlIZB5DFDes1d6MVW-FYU2B113Hmx71eH_U6',
      countText: t('destinations.explore'),
      href: `/search?destination=${encodeURIComponent('Đà Lạt')}`,
    },
    {
      name: 'Phú Quốc',
      image: 'https://lh3.googleusercontent.com/aida-public/AB6AXuA4XhdLh0CuG_TSo4zX2jjwnskgidplTzgcvX4_z38uO04Ev9LyHQUOklP_--sH_pjyjnODhlBAGQtvgW8Ro8jQQHqFz3_FJUjigdM0_0WD6YzLixfwS0zZAB7uJwT72mYpbgPbB7x1Y-LLblOktBu-5SAg3TCIPKdMi3zleWmgZ3da_q4s1LZhVEg7-8A_0zLFn44y-XBRY_tTKX-L-hDwEwHcX1DND-U-6hc6ojzeD01xKYoXhtmZ',
      countText: t('destinations.explore'),
      href: `/search?destination=${encodeURIComponent('Phú Quốc')}`,
    },
    {
      name: 'Ninh Bình',
      image: 'https://lh3.googleusercontent.com/aida-public/AB6AXuBq_dh6uInEnJdBqblYzP09L3o0LSR_Ys-nNYyOL5TvkKC-xzzMjumnkifQuOmxTipnmtabnuSi8axc-7tytfAgej_ZhDUx0OrzwmX90VLcaoQV9WQj2ET9mpNWApHGNbSLU_t4XNzvKJSOYl1_J-rmS5BgSo3TGzJJFcsULm7eUHiuHH6WDSeJpC1Ux7ynZqpWSXGM4KrQ2b9rTE0KhyTlit7ZEAn31j_QdpPobwbhyGyKnHTfJFsk',
      countText: t('destinations.explore'),
      href: `/search?destination=${encodeURIComponent('Ninh Bình')}`,
    },
  ];

  const { data: latestBlog } = useBlogPosts({ pageSize: 3 });
  const blogArticles = (latestBlog?.posts ?? []).map((post) => toArticleCard(post));

  return (
    <div className="min-h-screen flex flex-col bg-[#fbfbfa] text-[#1b2a32]">
      {/* Common Header */}
      <Header />

      <main className="flex-grow">
        {/* HERO SECTION */}
        <section className="pt-8 pb-12 md:pt-12 md:pb-16 bg-gradient-to-b from-[#f7f9fb] to-[#ffffff]">
          <div className="max-w-[100rem] mx-auto px-4 sm:px-6 lg:px-7">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Left Column: Search & Intro */}
              <div className="lg:col-span-7 pt-2">
                {/* Badge */}
                <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#edf4f9] text-[#1b4360] text-xs font-semibold tracking-wide mb-5">
                  <svg className="w-3.5 h-3.5 text-[#1b4360]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
                  </svg>
                  <span>{t('hero.badge')}</span>
                </div>

                {/* Main Heading */}
                <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-[#142d42] leading-[1.2] mb-4">
                  {t('hero.titleLine1')}<br className="hidden sm:inline" />{t('hero.titleLine2')}
                </h1>
                <p className="text-gray-600 text-sm md:text-base leading-relaxed max-w-xl mb-7">
                  {t('hero.intro')}
                </p>

                {/* Search Panel Component */}
                <StaySearchBar />
              </div>

              {/* Right Column: Hero Featured Card */}
              <div className="lg:col-span-5 relative mt-4 lg:mt-0">
                {featuredHotel ? (
                  <Link
                    href={featuredHref(featuredHotel.id)}
                    className="block relative rounded-3xl overflow-hidden shadow-xl aspect-[4/3] sm:aspect-[16/11] lg:aspect-[4/3.3] bg-gray-100 group"
                  >
                    <img
                      src={featuredHotel.coverImageUrl ?? 'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1200&q=80'}
                      alt={featuredHotel.name}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                    <div className="absolute bottom-4 left-4 right-4 bg-white/95 backdrop-blur-md rounded-2xl p-4 shadow-lg flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold tracking-wider text-amber-700 uppercase block mb-0.5">{t('hero.weeklyPick')}</span>
                        <h3 className="truncate text-base font-bold leading-snug text-gray-900">{featuredHotel.name}</h3>
                        <p className="truncate text-xs text-gray-500">{featuredHotel.city} · {formatDate(FEATURED_STAYS.checkIn)} → {formatDate(FEATURED_STAYS.checkOut)}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <span className="text-[10px] text-gray-500 block">{t('hero.from')}</span>
                        <span className="whitespace-nowrap">
                          <span className="text-base font-bold text-[#1b4360]">
                            {formatMoney(featuredHotel.fromTotal / Math.max(featuredNights, 1))}
                          </span>
                          <span className="ml-1 text-[10px] text-gray-400">{t('hero.perNight')}</span>
                        </span>
                      </div>
                    </div>
                  </Link>
                ) : (
                  <div className="aspect-[4/3] sm:aspect-[16/11] lg:aspect-[4/3.3] animate-pulse rounded-3xl bg-gray-200" />
                )}
              </div>
            </div>
          </div>
        </section>

        {/* PERSONAL RECOMMENDATIONS (hidden until the recommender has a list) */}
        <HomeRecommendations />

        {/* CURATED STAYS SECTION */}
        <section className="py-12 bg-white">
          <div className="max-w-[100rem] mx-auto px-4 sm:px-6 lg:px-7">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-8">
              <div>
                <span className="text-xs font-bold text-[#d96a43] uppercase tracking-wider block mb-1">{t('featured.eyebrow')}</span>
                <h2 className="text-2xl sm:text-3xl font-bold text-[#16364f]">{t('featured.title')}</h2>
                <p className="text-sm text-gray-500 mt-1">{t('featured.subtitle')}</p>
              </div>
              <Link
                href="/search"
                className="mt-3 sm:mt-0 inline-flex items-center text-sm font-semibold text-[#1b4360] hover:text-[#122e42] transition-colors"
              >
                <span>{t('featured.viewAll')}</span>
                <svg className="w-4 h-4 ml-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path d="M14 5l7 7m0 0l-7 7m7-7H3" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
                </svg>
              </Link>
            </div>

            {featuredError ? (
              <div className="rounded-2xl border border-red-200 bg-red-50 p-8 text-center">
                <p className="text-sm font-semibold text-red-700">{t('featured.loadError')}</p>
                <button
                  onClick={() => void refetchFeatured()}
                  className="mt-3 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
                >
                  {t('featured.retry')}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                {featuredLoading
                  ? [0, 1, 2, 3].map((item) => (
                      <div key={item} className="h-[360px] animate-pulse rounded-2xl border border-gray-200 bg-gray-100" />
                    ))
                  : featuredStays.map((stay) => (
                      <HotelCard
                        key={stay.id}
                        id={stay.id}
                        name={stay.name}
                        image={stay.coverImageUrl ?? 'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=800&q=80'}
                        starBadge={stay.starRating ? t('featured.stars', { count: stay.starRating }) : t('featured.stay')}
                        location={`${stay.city}`}
                        rating={stay.rating ?? 0}
                        reviewCount={stay.reviewCount}
                        tags={[stay.freeCancellation ? t('featured.freeCancel') : t('featured.nonRefundable')]}
                        cancellationPolicy={stay.freeCancellation ? t('featured.freeCancelPolicy') : t('featured.nonRefundable')}
                        price={formatMoney(stay.fromTotal / Math.max(featuredNights, 1))}
                        originalPrice={stay.fromTotalBeforeDiscount != null ? formatMoney(stay.fromTotalBeforeDiscount / Math.max(featuredNights, 1)) : undefined}
                        discountLabel={discountLabel(stay.bestPromotion?.amount, stay.fromTotalBeforeDiscount)}
                        pricePeriod={t('hero.perNight')}
                        detailsHref={featuredHref(stay.id)}
                        layout="grid"
                      />
                    ))}
              </div>
            )}

            {!featuredLoading && !featuredError && featuredStays.length === 0 && (
              <p className="mt-6 text-center text-sm text-gray-500">
                {t('featured.empty', { destination: FEATURED_STAYS.destination })}
              </p>
            )}
          </div>
        </section>

        {/* POPULAR DESTINATIONS SECTION */}
        <section className="py-12 bg-[#fcfbfa]">
          <div className="max-w-[100rem] mx-auto px-4 sm:px-6 lg:px-7">
            <div className="mb-8">
              <span className="text-xs font-bold text-[#d96a43] uppercase tracking-wider block mb-1">{t('destinations.eyebrow')}</span>
              <h2 className="text-2xl sm:text-3xl font-bold text-[#16364f]">{t('destinations.title')}</h2>
              <p className="text-sm text-gray-500 mt-1">{t('destinations.subtitle')}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {destinations.map((dest, idx) => (
                <DestinationCard key={idx} {...dest} />
              ))}
            </div>
          </div>
        </section>

        {/* TRUST COMMITMENTS SECTION */}
        <section className="py-12 bg-white">
          <div className="max-w-[100rem] mx-auto px-4 sm:px-6 lg:px-7">
            <div className="border border-gray-200 rounded-3xl p-6 sm:p-10 bg-white">
              <div className="text-center max-w-2xl mx-auto mb-10">
                <span className="text-xs font-bold text-[#d96a43] uppercase tracking-wider block mb-1">{t('trust.eyebrow')}</span>
                <h2 className="text-2xl sm:text-3xl font-bold text-[#16364f]">{t('trust.title')}</h2>
                <p className="text-sm text-gray-500 mt-2">{t('trust.subtitle')}</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="p-6 rounded-2xl bg-[#f8fafc] border border-gray-100 flex flex-col items-start">
                  <div className="w-10 h-10 rounded-xl bg-white border border-gray-200 flex items-center justify-center text-[#1b4360] mb-4 shadow-xs">
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
                    </svg>
                  </div>
                  <h3 className="text-base font-bold text-gray-900 mb-2">{t('trust.verifiedTitle')}</h3>
                  <p className="text-xs text-gray-600 leading-relaxed">{t('trust.verifiedText')}</p>
                </div>

                <div className="p-6 rounded-2xl bg-[#f8fafc] border border-gray-100 flex flex-col items-start">
                  <div className="w-10 h-10 rounded-xl bg-white border border-gray-200 flex items-center justify-center text-[#1b4360] mb-4 shadow-xs">
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
                    </svg>
                  </div>
                  <h3 className="text-base font-bold text-gray-900 mb-2">{t('trust.priceTitle')}</h3>
                  <p className="text-xs text-gray-600 leading-relaxed">{t('trust.priceText')}</p>
                </div>

                <div className="p-6 rounded-2xl bg-[#f8fafc] border border-gray-100 flex flex-col items-start">
                  <div className="w-10 h-10 rounded-xl bg-white border border-gray-200 flex items-center justify-center text-[#1b4360] mb-4 shadow-xs">
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
                    </svg>
                  </div>
                  <h3 className="text-base font-bold text-gray-900 mb-2">{t('trust.assistantTitle')}</h3>
                  <p className="text-xs text-gray-600 leading-relaxed">{t('trust.assistantText')}</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* BLOG & ARTICLES SECTION */}
        <section className="py-12 bg-white">
          <div className="max-w-[100rem] mx-auto px-4 sm:px-6 lg:px-7">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-8">
              <div>
                <span className="text-xs font-bold text-[#d96a43] uppercase tracking-wider block mb-1">{t('blog.eyebrow')}</span>
                <h2 className="text-2xl sm:text-3xl font-bold text-[#16364f]">{t('blog.title')}</h2>
                <p className="text-sm text-gray-500 mt-1">{t('blog.subtitle')}</p>
              </div>
              <Link
                href="/blog"
                className="mt-3 sm:mt-0 inline-flex items-center text-sm font-semibold text-[#1b4360] hover:text-[#122e42] transition-colors"
              >
                <span>{t('blog.viewAll')}</span>
                <svg className="w-4 h-4 ml-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path d="M14 5l7 7m0 0l-7 7m7-7H3" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
                </svg>
              </Link>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {blogArticles.map((article) => (
                <ArticleCard key={article.href} {...article} />
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* Common Footer */}
      <Footer />
    </div>
  );
}
