import type { IconName } from '@/components/ui/icon';

/**
 * Danh sách sở thích dùng chung cho /account/preferences và onboarding lần đầu, cùng id với
 * frontend/src/features/account/lib/preference-options.ts. Id là thứ được lưu (`travelStyles`, `roomAmenities`, ngăn
 * bằng dấu phẩy) và recommender đọc: không bao giờ đổi tên.
 */
export const STYLES: { id: string; title: string; icon: IconName; desc: string }[] = [
  // Nhãn khách sạn đọc từ tiện nghi (shared TRAVEL_STYLES); bản web đã thay câu hỏi này bằng "Bạn hay đi với ai?".
  { id: 'resort', title: 'Hồ bơi & spa', icon: 'beach_access', desc: 'Có hồ bơi và spa' },
  { id: 'business', title: 'Chỗ làm việc', icon: 'work', desc: 'Có Wi-Fi miễn phí, bàn làm việc và lễ tân 24/7' },
  { id: 'family', title: 'Khu vui chơi trẻ em', icon: 'group', desc: 'Có khu vui chơi trẻ em' },
];

export const AMENITIES = [
  { id: 'pool', label: 'Hồ bơi' },
  { id: 'view', label: 'View sông / view biển' },
  { id: 'breakfast', label: 'Bữa sáng bao gồm' },
  { id: 'spa', label: 'Spa & massage' },
  { id: 'quiet', label: 'Phòng yên tĩnh, tầng cao' },
  { id: 'tub', label: 'Bồn tắm' },
  { id: 'shuttle', label: 'Đưa đón sân bay' },
  { id: 'parking', label: 'Chỗ đậu xe' },
];

/** Key màn /account/preferences sở hữu trong `customer_preference`; danh sách lưu ngăn bằng dấu phẩy. */
export const PREF_KEYS = {
  styles: 'travelStyles',
  amenities: 'roomAmenities',
  views: 'preferredViews',
  /** Khách sạn yêu thích, id ngăn bằng dấu phẩy. */
  hotels: 'likedHotels',
  city: 'favouriteCity',
  /** Tối đa 5 thành phố, cách nhau bởi dấu phẩy; recommender đọc key này trước `favouriteCity`. */
  cities: 'preferredCities',
  /** Đầu trên khoảng giá mỗi đêm. */
  budget: 'budgetPerNight',
  /** Đầu dưới, chỉ lưu khi có đầu trên. */
  budgetMin: 'budgetMin',
} as const;

export const splitList = (value: string | undefined) => (value ? value.split(',').filter(Boolean) : []);

export const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]);
