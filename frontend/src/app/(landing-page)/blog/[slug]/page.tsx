'use client';

import { use } from 'react';
import Link from 'next/link';
import { useTranslation } from 'react-i18next';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';
import AppBreadcrumb from '@/components/common/breadcrumb/AppBreadcrumb';
import ArticleCard from '@/components/common/card/ArticleCard';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { useBlogPost } from '@/features/blog/blog-queries';
import { formatPostDate, toArticleCard } from '@/features/blog/to-article-card';
import { formatMoney } from '@/features/stays/lib/format';

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(-2).map((w) => w[0]).join('').toUpperCase();

export default function BlogDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { t } = useTranslation('blog');
  const { data: post, isPending, isError } = useBlogPost(slug);

  return (
    <div className="min-h-screen flex flex-col antialiased text-slate-800 bg-[#f7f6f2]">
      <Header />

      <main className="grow w-full max-w-240 mx-auto px-4 sm:px-6 py-6 sm:py-10">
        <AppBreadcrumb
          items={[
            { label: t('breadcrumb.home'), href: '/' },
            { label: t('breadcrumb.blog'), href: '/blog' },
            { label: post?.title ?? '…' },
          ]}
          className="mb-4"
        />

        {isPending ? (
          <div className="space-y-4">
            <Skeleton className="h-10 w-3/4" />
            <Skeleton className="h-5 w-1/3" />
            <Skeleton className="h-100 w-full rounded-2xl" />
          </div>
        ) : isError || !post ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center">
            <h1 className="text-xl font-bold text-slate-900 mb-2">{t('detail.notFoundTitle')}</h1>
            <p className="text-sm text-stone-600 mb-5">{t('detail.notFoundBody')}</p>
            <Link href="/blog"><Button className="bg-[#18385c] hover:bg-[#122b47] text-white">{t('detail.backToBlog')}</Button></Link>
          </div>
        ) : (
          <>
            {(() => {
              const author = post.authorName ?? t('hotelTeam', { hotel: post.hotel.name });
              return (
                <header className="mb-8">
                  <Badge className="bg-[#18385c] text-white text-xs px-3 py-1 mb-4 rounded-full font-medium">{post.hotel.city}</Badge>
                  <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-[#1a2d42] leading-tight mb-6">{post.title}</h1>
                  <div className="flex items-center gap-3 py-4 border-y border-stone-200">
                    <Avatar className="size-11">
                      <AvatarFallback className="bg-[#18385c] text-white font-bold">{initials(author)}</AvatarFallback>
                    </Avatar>
                    <div>
                      <p className="font-bold text-slate-900 text-sm">{author}</p>
                      <p className="text-xs text-stone-500">
                        {formatPostDate(post.publishedAt)} • {t('readMinutes', { count: post.readingMinutes })}
                      </p>
                    </div>
                  </div>
                </header>
              );
            })()}

            {post.coverImageUrl && (
              <div className="rounded-2xl overflow-hidden mb-8 shadow-sm">
                <img src={post.coverImageUrl} alt={post.title} className="w-full h-100 sm:h-120 object-cover" />
              </div>
            )}

            <article className="max-w-none text-slate-700 leading-relaxed text-sm sm:text-base space-y-5">
              {post.body.split(/\n\s*\n/).map((para, i) => (
                <p key={i} className={`whitespace-pre-line ${i === 0 ? 'font-medium text-slate-900 text-base sm:text-lg' : ''}`}>{para}</p>
              ))}
            </article>

            <Card className="mt-10 border-2 border-[#18385c]/20 bg-white p-5 rounded-2xl shadow-xs">
              <CardContent className="p-0 flex flex-col sm:flex-row gap-5 items-center">
                {post.hotel.coverImageUrl && (
                  <img src={post.hotel.coverImageUrl} alt={post.hotel.name} className="w-full sm:w-48 h-36 object-cover rounded-xl shrink-0" />
                )}
                <div className="flex-1 text-xs sm:text-sm space-y-2 w-full">
                  <Badge className="bg-[#18385c] text-white">{t('detail.hotelBadge')}</Badge>
                  <h3 className="font-bold text-slate-900 text-base">{post.hotel.name}</h3>
                  <p className="text-slate-600">
                    {post.hotel.city}
                    {post.hotel.starRating ? ` • ${'★'.repeat(post.hotel.starRating)}` : ''}
                    {post.hotel.rating != null ? ` • ${post.hotel.rating.toFixed(1)}/10 (${t('detail.reviews', { count: post.hotel.reviewCount })})` : ''}
                  </p>
                  <div className="flex items-center justify-between gap-3 pt-2">
                    {post.hotel.fromPricePerNight != null ? (
                      <span className="font-bold text-[#18385c] text-base">{t('detail.priceFrom', { price: formatMoney(post.hotel.fromPricePerNight) })}</span>
                    ) : <span />}
                    <Link href={`/hotels/${post.hotel.id}`}>
                      <Button size="sm" className="bg-[#18385c] hover:bg-[#122b47] text-white text-xs">{t('detail.bookNow')}</Button>
                    </Link>
                  </div>
                </div>
              </CardContent>
            </Card>

            {post.related.length > 0 && (
              <>
                <Separator className="my-12" />
                <section className="mb-10">
                  <h2 className="text-xl sm:text-2xl font-bold text-slate-900 mb-6">{t('detail.related')}</h2>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    {post.related.map((r) => <ArticleCard key={r.id} {...toArticleCard(r)} variant="grid" />)}
                  </div>
                </section>
              </>
            )}
          </>
        )}
      </main>

      <Footer />
    </div>
  );
}
