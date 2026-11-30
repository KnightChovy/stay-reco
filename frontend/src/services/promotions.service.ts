import { api } from "@/lib/axios";
import type { PublicPromotion } from "@stayreco/shared";
import type { APIResponse, PageMeta } from "@/types/response.type";

export type PromotionListQuery = {
  city?: string;
  hotelId?: string;
  sort?: "ending_soon" | "biggest" | "newest";
  page?: number;
  pageSize?: number;
};

/** Public auto-applied promotions usable today (`GET /promotions`). Platform-wide ones (`hotel: null`) are always in. */
export async function listPublicPromotions(query: PromotionListQuery) {
  const { data } = await api.get<APIResponse<PublicPromotion[]>>("/promotions", { params: query });
  return { promotions: data.data, meta: data.meta as PageMeta };
}
