import { api } from "@/lib/axios";
import type { BlogPost, BlogPostSummary } from "@stayreco/shared";
import type { APIResponse, PageMeta } from "@/types/response.type";

export type BlogListQuery = { search?: string; city?: string; hotelId?: string; page?: number; pageSize?: number };
export type BlogListMeta = PageMeta & { cities: { city: string; count: number }[] };

/** Public blog (`GET /blog/posts`): hotel marketing posts of type BLOG the owner approved and published to the blog. */
export async function listBlogPosts(query: BlogListQuery) {
  const { data } = await api.get<APIResponse<BlogPostSummary[]>>("/blog/posts", { params: query });
  return { posts: data.data, meta: data.meta as BlogListMeta };
}

/** One post by slug or id; 404 `CONTENT_NOT_FOUND` when it is not on the blog. */
export async function getBlogPost(slug: string) {
  const { data } = await api.get<APIResponse<BlogPost>>(`/blog/posts/${encodeURIComponent(slug)}`);
  return data.data;
}
