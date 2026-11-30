"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import * as blogService from "@/services/blog.service";
import * as promotionsService from "@/services/promotions.service";
import type { BlogListQuery } from "@/services/blog.service";
import type { PromotionListQuery } from "@/services/promotions.service";

export function useBlogPosts(query: BlogListQuery) {
  return useQuery({
    queryKey: ["blog", "list", query],
    queryFn: () => blogService.listBlogPosts(query),
    placeholderData: keepPreviousData,
  });
}

export function useBlogPost(slug: string | undefined) {
  return useQuery({
    queryKey: ["blog", "post", slug],
    queryFn: () => blogService.getBlogPost(slug!),
    enabled: !!slug,
    retry: false,
  });
}

export function usePublicPromotions(query: PromotionListQuery, enabled = true) {
  return useQuery({
    queryKey: ["promotions", "public", query],
    queryFn: () => promotionsService.listPublicPromotions(query),
    placeholderData: keepPreviousData,
    enabled,
  });
}
