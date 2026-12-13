import type { Amenity, APIResponse, BookingLimits, Destination, FilterSuggestion, HotelListing, HotelSearchQuery, HotelSearchResult, PageMeta, StayQuery } from "@stayreco/shared";
import { apiService } from "./ApiService";

/** Chỉ khách hàng: tối đa 4 bộ lọc gợi ý cho lượt tìm này, tốt nhất trước (`GET /me/filter-suggestions`). */
export const getFilterSuggestions = async (query: HotelSearchQuery) => {
  const { data } = await apiService.get<APIResponse<FilterSuggestion[]>>("/me/filter-suggestions", {
    params: query,
    paramsSerializer: { indexes: null },
  });
  return data.data;
};

/** Tìm kiếm và trang khách sạn công khai (docs/api/customer.md), giống frontend/src/services/stays.service.ts. */

export const searchHotels = async (query: HotelSearchQuery) => {
  const { data } = await apiService.get<APIResponse<HotelSearchResult[]>>("/hotels", {
    params: query,
    // `starRating` / `amenityIds` lặp lại khóa (`?starRating=5&starRating=4`), không phải `starRating[]`.
    paramsSerializer: { indexes: null },
  });
  return { hotels: data.data, meta: data.meta as PageMeta };
};

export const getHotelListing = async (hotelId: string, query: StayQuery) => {
  const { data } = await apiService.get<APIResponse<HotelListing>>(`/hotels/${hotelId}/listing`, { params: query });
  return data.data;
};

/** Màn khách sạn và màn đặt phòng dùng chung key nên màn đặt phòng đọc lại từ cache. */
export const hotelListingQuery = (hotelId: string, { checkIn, checkOut, guests, rooms }: Required<StayQuery>) => ({
  queryKey: ["stays", "hotel", hotelId, { checkIn, checkOut, guests, rooms }],
  queryFn: () => getHotelListing(hotelId, { checkIn, checkOut, guests, rooms }),
});

/** Số đêm, số phòng, số hạng phòng và số khách tối đa của một đơn, admin đặt (`GET /booking-limits`, công khai). */
export const getBookingLimits = async () => {
  const { data } = await apiService.get<APIResponse<BookingLimits>>("/booking-limits");
  return data.data;
};

/** Tiện nghi cho bộ lọc tìm kiếm (danh mục công khai). */
export const getAmenities = async () => {
  const { data } = await apiService.get<APIResponse<Amenity[]>>("/amenities");
  return data.data;
};

/** Thành phố đang có khách sạn mở bán, nhiều khách sạn trước (`GET /destinations`, công khai), như web. */
export const getDestinations = async (limit = 20) => {
  const { data } = await apiService.get<APIResponse<Destination[]>>("/destinations", { params: { limit } });
  return data.data;
};

export type PriceBounds = { min: number; max: number };

/** Giá rẻ nhất và đắt nhất đang bán (`GET /destinations/price-range`, công khai), hai đầu thanh khoảng giá như web; `null` khi chưa có gì mở bán. */
export const getPriceBounds = async () => {
  const { data } = await apiService.get<APIResponse<PriceBounds | null>>("/destinations/price-range");
  return data.data;
};
