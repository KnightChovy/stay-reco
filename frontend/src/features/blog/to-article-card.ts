import type { BlogPostSummary } from "@stayreco/shared";
import type { ArticleCardProps } from "@/components/common/card/ArticleCard";
import i18n from "@/i18n";
import { usePreferencesStore } from "@/lib/preferences-store";

const FALLBACK_IMAGE = "https://picsum.photos/seed/stayreco-blog/1200/800";

export function formatPostDate(iso: string) {
  const locale = usePreferencesStore.getState().language === "en" ? "en-US" : "vi-VN";
  return new Date(iso).toLocaleDateString(locale, { day: "2-digit", month: "2-digit", year: "numeric" });
}

/** A blog post summary in the shape the shared article card takes; the category chip is the hotel's city. */
export function toArticleCard(post: BlogPostSummary, author?: string): ArticleCardProps {
  return {
    image: post.coverImageUrl ?? post.hotel.coverImageUrl ?? FALLBACK_IMAGE,
    category: post.hotel.city,
    title: post.title,
    excerpt: post.excerpt,
    date: formatPostDate(post.publishedAt),
    readTime: i18n.t("blog:readMinutes", { count: post.readingMinutes }),
    author: author ?? i18n.t("blog:hotelTeam", { hotel: post.hotel.name }),
    href: `/blog/${post.slug}`,
  };
}
