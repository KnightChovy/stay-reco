import { useState } from 'react';
import { RefreshControl } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { colors } from '@/constants/theme';

/**
 * Kéo xuống để tải lại: hỏi lại mọi query đang hiện trên màn (`type: 'active'`), nên màn nào cũng dùng được mà không
 * phải liệt kê query của nó. Gắn vào `refreshControl` của ScrollView.
 */
export function usePullRefresh() {
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = () => {
    setRefreshing(true);
    void queryClient.refetchQueries({ type: 'active' }).finally(() => setRefreshing(false));
  };
  return <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} tintColor={colors.primary} />;
}
