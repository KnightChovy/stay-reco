import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { getReviewEligibility } from '@/services/reviews.service';

/** Hỏi backend có viết đánh giá được không thay vì tự suy luật (hạn 30 ngày, một đánh giá mỗi đơn). */
export function ReviewAction({ bookingId }: { bookingId: string }) {
  const { data } = useQuery({
    queryKey: ['bookings', bookingId, 'review-eligibility'],
    queryFn: () => getReviewEligibility(bookingId),
  });
  if (data?.canReview)
    return (
      <Button
        label="Viết đánh giá"
        leadingIcon="star"
        size="lg"
        onPress={() => router.push({ pathname: '/booking/review', params: { id: bookingId } })}
      />
    );
  if (data?.reason === 'REVIEW_ALREADY_EXISTS' && data.reviewId) {
    const reviewId = data.reviewId;
    // Sửa được trong cùng hạn đánh giá; hết hạn thì chỉ còn lời cảm ơn.
    return data.closesAt && new Date(data.closesAt) > new Date() ? (
      <Button
        label="Sửa đánh giá"
        leadingIcon="edit"
        variant="ghost"
        onPress={() => router.push({ pathname: '/booking/review', params: { id: bookingId, reviewId } })}
      />
    ) : (
      <Text variant="caption" color={colors.onSurfaceVariant} center>
        Bạn đã đánh giá chuyến đi này. Cảm ơn bạn!
      </Text>
    );
  }
  return null;
}
