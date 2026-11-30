'use client';

import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';
import AppBreadcrumb from '@/components/common/breadcrumb/AppBreadcrumb';
import ArticleCard from '@/components/common/card/ArticleCard';
import Pagination from '@/components/common/pagination/Pagination';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useBlogPosts } from '@/features/blog/blog-queries';
import { toArticleCard } from '@/features/blog/to-article-card';

const PAGE_SIZE = 7;

export default function BlogPage() {
  const { t } = useTranslation('blog');
  const [city, setCity] = useState<string | undefined>();
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState<string | undefined>();

  const { data, isPending, isError, refetch } = useBlogPosts({ search, city, page, pageSize: PAGE_SIZE });
  const posts = data?.posts ?? [];
  const cities = data?.meta.cities ?? [];
  const allCount = cities.reduce((sum, c) => sum + c.count, 0);
  // The newest post leads the first page; the rest go in the grid.
  const [featured, ...rest] = page === 1 ? posts : [undefined, ...posts];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSearch(draft.trim() || undefined);
    setPage(1);
  };
  const pickCity = (next?: string) => {
    setCity(next);
    setPage(1);
  };

  const tabs = [{ id: undefined, label: t('list.tabs.all'), count: allCount }, ...cities.map((c) => ({ id: c.city, label: c.city, count: c.count }))];

  return (
    <div className="min-h-screen flex flex-col antialiased text-slate-800 bg-[#f7f6f2]">
      <Header />

      <main className="grow w-full max-w-marketplace mx-auto px-4 sm:px-6 py-6 sm:py-8">
        <AppBreadcrumb items={[{ label: t('breadcrumb.home'), href: '/' }, { label: t('breadcrumb.blog') }]} className="mb-3" />

        <div className="mb-6 max-w-3xl">
          <h1 className="text-2xl sm:text-[32px] font-bold tracking-tight text-[#1a2d42] leading-tight mb-2">{t('list.title')}</h1>
          <p className="text-stone-600 text-sm sm:text-[15px] leading-relaxed">{t('list.subtitle')}</p>
        </div>

        <form onSubmit={submit} className="mb-5 max-w-2xl">
          <div className="relative flex items-center bg-white border border-stone-300/80 rounded-xl p-1.5 shadow-xs focus-within:ring-2 focus-within:ring-[#18385c]/20 focus-within:border-[#18385c] transition-all">
            <div className="pl-3 pr-2 text-stone-400">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
              </svg>
            </div>
            <Input
              type="search"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={t('list.searchPlaceholder')}
              className="w-full bg-transparent border-0 focus-visible:ring-0 text-sm text-stone-700 placeholder-stone-400 shadow-none"
            />
            <Button type="submit" className="bg-[#18385c] hover:bg-[#122b47] text-white px-5 py-2 rounded-lg text-sm font-medium whitespace-nowrap shrink-0">
              {t('list.search')}
            </Button>
          </div>
        </form>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-3 mb-8 text-xs sm:text-sm whitespace-nowrap">
          {tabs.map((tab) => {
            const isActive = city === tab.id;
            return (
              <Button
                key={tab.id ?? 'all'}
                variant={isActive ? 'default' : 'outline'}
                size="sm"
                onClick={() => pickCity(tab.id)}
                className={`rounded-full px-4 py-1.5 h-auto text-xs sm:text-sm font-medium ${
                  isActive ? 'bg-[#18385c] text-white hover:bg-[#122b47]' : 'bg-white border border-stone-200 text-stone-600 hover:bg-stone-50'
                }`}
              >
                {tab.label} <span className={isActive ? 'text-blue-100 font-normal ml-1' : 'text-stone-400 font-normal ml-1'}>({tab.count})</span>
              </Button>
            );
          })}
        </div>

        {isPending ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-80 rounded-2xl" />)}
          </div>
        ) : isError ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center">
            <p className="text-sm text-stone-600 mb-3">{t('list.error')}</p>
            <Button variant="outline" onClick={() => refetch()}>{t('list.retry')}</Button>
          </div>
        ) : posts.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center text-sm text-stone-600">
            {search ? t('list.emptySearch', { search }) : t('list.empty')}
          </div>
        ) : (
          <>
            {featured && (
              <section className="mb-14">
                <ArticleCard {...toArticleCard(featured)} variant="featured" />
              </section>
            )}

            {rest.length > 0 && (
              <section className="mb-14">
                <div className="mb-6 pb-2 border-b border-stone-200">
                  <h2 className="text-xl sm:text-2xl font-bold text-slate-900">{t('list.recentTitle')}</h2>
                  <p className="text-xs sm:text-sm text-stone-500 mt-1">{t('list.recentSubtitle')}</p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {rest.map((post) => post && <ArticleCard key={post.id} {...toArticleCard(post)} variant="grid" />)}
                </div>
              </section>
            )}

            {(data?.meta.totalPages ?? 1) > 1 && (
              <div className="mt-4 flex justify-center">
                <Pagination currentPage={page} totalPages={data!.meta.totalPages} onPageChange={setPage} />
              </div>
            )}
          </>
        )}
      </main>

      <Footer />
    </div>
  );
}
