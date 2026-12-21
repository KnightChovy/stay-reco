'use client';

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import type { ActionItem, LateCheckoutPolicyInput, PublishHotelInput } from '@stayreco/shared';
import { getApiErrorMessage } from '@/lib/api-error';
import * as partnerService from '@/services/partner.service';
import { usePartnerActions } from '../components/PartnerActionProvider';
import { formatDateTime } from '../lib/labels';

export const partnerKeys = {
  all: ['partner'] as const,
  hotels: () => [...partnerKeys.all, 'hotels'] as const,
  hotel: (hotelId: string) => [...partnerKeys.all, 'hotel', hotelId] as const,
  /** Under the hotel's key: a change of its photos or status refetches what it still needs to go on sale. */
  publication: (hotelId: string) =>
    [...partnerKeys.hotel(hotelId), 'publication'] as const,
  roomTypes: (hotelId: string) =>
    [...partnerKeys.all, 'room-types', hotelId] as const,
  roomsOf: (hotelId: string) => [...partnerKeys.all, 'rooms', hotelId] as const,
  rooms: (hotelId: string, params: partnerService.RoomListParams) =>
    [...partnerKeys.roomsOf(hotelId), params] as const,
  staff: (hotelId: string) => [...partnerKeys.all, 'staff', hotelId] as const,
  verifications: (hotelId: string) =>
    [...partnerKeys.all, 'verifications', hotelId] as const,
  verification: (requestId: string) =>
    [...partnerKeys.all, 'verification', requestId] as const,
  verificationDraft: (hotelId: string) =>
    [...partnerKeys.all, 'verification-draft', hotelId] as const,
  pricingRules: (hotelId: string) =>
    [...partnerKeys.all, 'pricing-rules', hotelId] as const,
  pricePreview: (roomTypeId: string, date: string, bookedOn: string) =>
    [...partnerKeys.all, 'price-preview', roomTypeId, date, bookedOn] as const,
  availabilityOf: (hotelId: string) =>
    [...partnerKeys.all, 'availability', hotelId] as const,
  availability: (hotelId: string, from: string, to: string) =>
    [...partnerKeys.availabilityOf(hotelId), from, to] as const,
  bookingsOf: (hotelId: string) =>
    [...partnerKeys.all, 'bookings', hotelId] as const,
  bookings: (hotelId: string, params: partnerService.HotelBookingsParams) =>
    [...partnerKeys.bookingsOf(hotelId), params] as const,
  booking: (bookingId: string) =>
    [...partnerKeys.all, 'booking', bookingId] as const,
  checkOutQuote: (bookingId: string) =>
    [...partnerKeys.booking(bookingId), 'check-out-quote'] as const,
  roomOptions: (bookingId: string) =>
    [...partnerKeys.booking(bookingId), 'room-options'] as const,

  statsOf: (hotelId: string) => [...partnerKeys.all, 'stats', hotelId] as const,
  actionItems: (hotelId: string) =>
    [...partnerKeys.statsOf(hotelId), 'action-items'] as const,
  todayStats: (hotelId: string, arrivalsLimit?: number) =>
    [...partnerKeys.statsOf(hotelId), 'today', arrivalsLimit] as const,
  statsOverview: (hotelId: string, params: partnerService.StatsRangeParams) =>
    [...partnerKeys.statsOf(hotelId), 'overview', params] as const,
  statsSeries: (hotelId: string, params: partnerService.StatsSeriesParams) =>
    [...partnerKeys.statsOf(hotelId), 'series', params] as const,
  occupancyForecast: (hotelId: string, days?: number) =>
    [...partnerKeys.statsOf(hotelId), 'occupancy-forecast', days] as const,
  statsBreakdown: (hotelId: string, params: partnerService.StatsRangeParams) =>
    [...partnerKeys.statsOf(hotelId), 'breakdown', params] as const,
  promotionsOf: (hotelId: string) =>
    [...partnerKeys.all, 'promotions', hotelId] as const,
  promotions: (hotelId: string, params: partnerService.PromotionListParams) =>
    [...partnerKeys.promotionsOf(hotelId), params] as const,
  loyaltyProgram: (hotelId: string) =>
    [...partnerKeys.all, 'loyalty-program', hotelId] as const,
  walletOf: (hotelId: string) =>
    [...partnerKeys.all, 'wallet', hotelId] as const,
  walletTransactions: (
    hotelId: string,
    params: partnerService.WalletTransactionParams,
  ) => [...partnerKeys.walletOf(hotelId), 'transactions', params] as const,
  beneficiary: (hotelId: string) =>
    [...partnerKeys.walletOf(hotelId), 'beneficiary'] as const,
  payouts: (hotelId: string, params: partnerService.PayoutListParams) =>
    [...partnerKeys.walletOf(hotelId), 'payouts', params] as const,

  revenueOf: (hotelId: string) =>
    [...partnerKeys.all, 'revenue', hotelId] as const,
  revenue: (hotelId: string, params: partnerService.HotelRevenueParams) =>
    [...partnerKeys.revenueOf(hotelId), 'summary', params] as const,
  revenueLines: (hotelId: string, params: partnerService.RevenueLineParams) =>
    [...partnerKeys.revenueOf(hotelId), 'lines', params] as const,
  portfolioOf: () => [...partnerKeys.all, 'portfolio'] as const,
  portfolio: (params: partnerService.StatsRangeParams) =>
    [...partnerKeys.portfolioOf(), params] as const,
};

export const catalogKeys = {
  amenities: ['catalog', 'amenities'] as const,
  bedTypes: ['catalog', 'bed-types'] as const,
};

// ── Queries ─────────────────────────────────────────────────

export function useMyHotels() {
  return useQuery({
    queryKey: partnerKeys.hotels(),
    queryFn: partnerService.getMyHotels,
  });
}

export function useHotel(hotelId: string | undefined) {
  return useQuery({
    queryKey: partnerKeys.hotel(hotelId ?? ''),
    queryFn: () => partnerService.getHotel(hotelId!),
    enabled: !!hotelId,
  });
}

/** Polled while a time is scheduled: the backend's job puts the hotel on sale within a minute of it. */
export function useHotelPublication(hotelId: string | undefined) {
  return useQuery({
    queryKey: partnerKeys.publication(hotelId ?? ''),
    queryFn: () => partnerService.getHotelPublication(hotelId!),
    enabled: !!hotelId,
    refetchInterval: (query) => (query.state.data?.publishAt ? 30_000 : false),
  });
}

export function useAmenities() {
  return useQuery({
    queryKey: catalogKeys.amenities,
    queryFn: partnerService.getAmenities,
    staleTime: Infinity,
  });
}

export function useBedTypes() {
  return useQuery({
    queryKey: catalogKeys.bedTypes,
    queryFn: partnerService.getBedTypes,
    staleTime: Infinity,
  });
}

export function useRoomTypes(hotelId: string | undefined) {
  return useQuery({
    queryKey: partnerKeys.roomTypes(hotelId ?? ''),
    queryFn: () => partnerService.getRoomTypes(hotelId!),
    enabled: !!hotelId,
  });
}

export function useRooms(
  hotelId: string | undefined,
  params: partnerService.RoomListParams,
) {
  return useQuery({
    queryKey: partnerKeys.rooms(hotelId ?? '', params),
    queryFn: () => partnerService.getRooms(hotelId!, params),
    enabled: !!hotelId,
    placeholderData: keepPreviousData,
  });
}

export function useHotelStaff(hotelId: string | undefined) {
  return useQuery({
    queryKey: partnerKeys.staff(hotelId ?? ''),
    queryFn: () => partnerService.getHotelStaff(hotelId!),
    enabled: !!hotelId,
  });
}

export function useVerificationRequests(hotelId: string | undefined) {
  return useQuery({
    queryKey: partnerKeys.verifications(hotelId ?? ''),
    queryFn: () => partnerService.getVerificationRequests(hotelId!),
    enabled: !!hotelId,
  });
}

export function useVerificationRequest(requestId: string | undefined) {
  return useQuery({
    queryKey: partnerKeys.verification(requestId ?? ''),
    queryFn: () => partnerService.getVerificationRequest(requestId!),
    enabled: !!requestId,
  });
}

/** Owner only: the verification information imported from the workbook, to prefill the wizard. */
export function useVerificationDraft(hotelId: string | undefined) {
  return useQuery({
    queryKey: partnerKeys.verificationDraft(hotelId ?? ''),
    queryFn: () => partnerService.getVerificationDraft(hotelId!),
    enabled: !!hotelId,
  });
}

export function usePricingRules(hotelId: string | undefined) {
  return useQuery({
    queryKey: partnerKeys.pricingRules(hotelId ?? ''),
    queryFn: () => partnerService.getPricingRules(hotelId!),
    enabled: !!hotelId,
  });
}

export function usePricePreview(
  roomTypeId: string | undefined,
  date: string,
  bookedOn: string,
) {
  return useQuery({
    queryKey: partnerKeys.pricePreview(roomTypeId ?? '', date, bookedOn),
    queryFn: () =>
      partnerService.getPricePreview(roomTypeId!, { date, bookedOn }),
    enabled: !!roomTypeId && !!date && !!bookedOn,
  });
}

export function useAvailability(
  hotelId: string | undefined,
  from: string,
  to: string,
) {
  return useQuery({
    queryKey: partnerKeys.availability(hotelId ?? '', from, to),
    queryFn: () => partnerService.getAvailability(hotelId!, { from, to }),
    enabled: !!hotelId,
    placeholderData: keepPreviousData,
  });
}

export function useHotelBookings(
  hotelId: string | undefined,
  params: partnerService.HotelBookingsParams,
) {
  return useQuery({
    queryKey: partnerKeys.bookings(hotelId ?? '', params),
    queryFn: () => partnerService.getHotelBookings(hotelId!, params),
    enabled: !!hotelId,
    placeholderData: keepPreviousData,
  });
}

export function useRefundQueueCount(hotelId: string | undefined) {
  const query = useHotelBookings(hotelId, {
    paymentStatus: ['REFUND_PENDING'],
    page: 1,
    pageSize: 1,
  });
  return { ...query, count: query.data?.meta.total ?? 0 };
}

export function useCheckOutQuote(bookingId: string, enabled: boolean) {
  return useQuery({
    queryKey: partnerKeys.checkOutQuote(bookingId),
    queryFn: () => partnerService.getCheckOutQuote(bookingId),
    enabled,
    staleTime: 0,
  });
}

export function useRoomOptions(bookingId: string, enabled: boolean) {
  return useQuery({
    queryKey: partnerKeys.roomOptions(bookingId),
    queryFn: () => partnerService.getRoomOptions(bookingId),
    enabled,
    staleTime: 0,
    retry: false,
  });
}

export function useBooking(bookingId: string | undefined) {
  return useQuery({
    queryKey: partnerKeys.booking(bookingId ?? ''),
    queryFn: () => partnerService.getBooking(bookingId!),
    enabled: !!bookingId,
  });
}

export function useActionItems(hotelId: string | undefined) {
  return useQuery({
    queryKey: partnerKeys.actionItems(hotelId ?? ''),
    queryFn: () => partnerService.getActionItems(hotelId!),
    enabled: !!hotelId,
  });
}

export function useActionItem<T extends ActionItem['type']>(
  hotelId: string | undefined,
  type: T,
) {
  const query = useActionItems(hotelId);
  return query.data?.items.find(
    (item): item is Extract<ActionItem, { type: T }> => item.type === type,
  );
}

export function useTodayStats(
  hotelId: string | undefined,
  arrivalsLimit?: number,
) {
  return useQuery({
    queryKey: partnerKeys.todayStats(hotelId ?? '', arrivalsLimit),
    queryFn: () => partnerService.getTodayStats(hotelId!, arrivalsLimit),
    enabled: !!hotelId,
  });
}

export function useStatsOverview(
  hotelId: string | undefined,
  params: partnerService.StatsRangeParams | undefined,
) {
  return useQuery({
    queryKey: partnerKeys.statsOverview(hotelId ?? '', params ?? {}),
    queryFn: () => partnerService.getStatsOverview(hotelId!, params!),
    enabled: !!hotelId && !!params,
    placeholderData: keepPreviousData,
  });
}

export function useStatsSeries(
  hotelId: string | undefined,
  params: partnerService.StatsSeriesParams | undefined,
) {
  return useQuery({
    queryKey: partnerKeys.statsSeries(hotelId ?? '', params ?? {}),
    queryFn: () => partnerService.getStatsSeries(hotelId!, params!),
    enabled: !!hotelId && !!params,
    placeholderData: keepPreviousData,
  });
}

export function usePromotions(
  hotelId: string | undefined,
  params: partnerService.PromotionListParams,
) {
  return useQuery({
    queryKey: partnerKeys.promotions(hotelId ?? '', params),
    queryFn: () => partnerService.getPromotions(hotelId!, params),
    enabled: !!hotelId,
    placeholderData: keepPreviousData,
  });
}

export function useLoyaltyProgram(hotelId: string | undefined) {
  return useQuery({
    queryKey: partnerKeys.loyaltyProgram(hotelId ?? ''),
    queryFn: () => partnerService.getLoyaltyProgram(hotelId!),
    enabled: !!hotelId,
  });
}

export function useWalletTransactions(
  hotelId: string | undefined,
  params: partnerService.WalletTransactionParams,
) {
  return useQuery({
    queryKey: partnerKeys.walletTransactions(hotelId ?? '', params),
    queryFn: () => partnerService.getWalletTransactions(hotelId!, params),
    enabled: !!hotelId,
    placeholderData: keepPreviousData,
  });
}

/** The most the API returns per page, and the most pages read for the whole ledger (10,000 movements). */
const LEDGER_PAGE_SIZE = 100;
const LEDGER_MAX_PAGES = 100;

/**
 * The hotel wallet's whole ledger, unfiltered, to replay its available and pending balances (`wallet-balances.ts`).
 * `null` past {@link LEDGER_MAX_PAGES} pages: the ledger then shows the total only. Under the wallet's key, so a
 * payout or its cancellation reloads it.
 */
export function useWholeWalletLedger(hotelId: string | undefined) {
  return useQuery({
    queryKey: [...partnerKeys.walletOf(hotelId ?? ''), 'ledger'] as const,
    queryFn: async () => {
      const first = await partnerService.getWalletTransactions(hotelId!, { page: 1, pageSize: LEDGER_PAGE_SIZE });
      const pages = Math.ceil(first.meta.total / LEDGER_PAGE_SIZE);
      if (pages > LEDGER_MAX_PAGES) return null;
      const transactions = [...first.transactions];
      for (let page = 2; page <= pages; page++) {
        const next = await partnerService.getWalletTransactions(hotelId!, { page, pageSize: LEDGER_PAGE_SIZE });
        transactions.push(...next.transactions);
      }
      return transactions;
    },
    enabled: !!hotelId,
    staleTime: 60_000,
  });
}

export function useBeneficiary(hotelId: string | undefined) {
  return useQuery({
    queryKey: partnerKeys.beneficiary(hotelId ?? ''),
    queryFn: () => partnerService.getBeneficiary(hotelId!),
    enabled: !!hotelId,
  });
}

export function usePayouts(
  hotelId: string | undefined,
  params: partnerService.PayoutListParams,
) {
  return useQuery({
    queryKey: partnerKeys.payouts(hotelId ?? '', params),
    queryFn: () => partnerService.getPayouts(hotelId!, params),
    enabled: !!hotelId,
    placeholderData: keepPreviousData,
  });
}

export function useStatsBreakdown(
  hotelId: string | undefined,
  params: partnerService.StatsRangeParams | undefined,
) {
  return useQuery({
    queryKey: partnerKeys.statsBreakdown(hotelId ?? '', params ?? {}),
    queryFn: () => partnerService.getStatsBreakdown(hotelId!, params!),
    enabled: !!hotelId && !!params,
    placeholderData: keepPreviousData,
  });
}

export function usePortfolioStats(
  params: partnerService.StatsRangeParams | undefined,
  enabled: boolean,
) {
  return useQuery({
    queryKey: partnerKeys.portfolio(params ?? {}),
    queryFn: () => partnerService.getPortfolioStats(params!),
    enabled: enabled && !!params,
    placeholderData: keepPreviousData,
  });
}

/** `params` undefined while the picked period is invalid: nothing is sent. */
export function useHotelRevenue(
  hotelId: string | undefined,
  params: partnerService.HotelRevenueParams | undefined,
) {
  return useQuery({
    queryKey: partnerKeys.revenue(hotelId ?? '', params ?? {}),
    queryFn: () => partnerService.getHotelRevenue(hotelId!, params!),
    enabled: !!hotelId && !!params,
    placeholderData: keepPreviousData,
  });
}

export function useRevenueLines(
  hotelId: string | undefined,
  params: partnerService.RevenueLineParams | undefined,
) {
  return useQuery({
    queryKey: partnerKeys.revenueLines(hotelId ?? '', params ?? {}),
    queryFn: () => partnerService.getRevenueLines(hotelId!, params!),
    enabled: !!hotelId && !!params,
    placeholderData: keepPreviousData,
  });
}

export function useOccupancyForecast(
  hotelId: string | undefined,
  days?: number,
) {
  return useQuery({
    queryKey: partnerKeys.occupancyForecast(hotelId ?? '', days),
    queryFn: () => partnerService.getOccupancyForecast(hotelId!, days),
    enabled: !!hotelId,
  });
}

// ── Mutations ───────────────────────────────────────────────

type PartnerMutationOptions<TData, TVars> = {
  /** Queries to refetch once the call settles. Also on error: a stale-data code (…_NOT_FOUND, …_CONFLICT) means the list changed. */
  invalidate: (vars: TVars) => QueryKey[];
  successMessage?: string | ((data: TData, vars: TVars) => string);
  /** Forms show their own (field-level) errors; everything else gets a notice. */
  errorNotice?: boolean;
  onSuccess?: (data: TData, vars: TVars) => void;
};

export function useExportStats(hotelId: string) {
  return usePartnerMutation(
    (params: partnerService.StatsRangeParams) =>
      partnerService.exportStats(hotelId, params),
    {
      invalidate: () => [],
    },
  );
}

export function usePartnerMutation<TData, TVars = void>(
  mutationFn: (vars: TVars) => Promise<TData>,
  {
    invalidate,
    successMessage,
    errorNotice = true,
    onSuccess,
  }: PartnerMutationOptions<TData, TVars>,
) {
  const queryClient = useQueryClient();
  const { showNotice } = usePartnerActions();

  return useMutation({
    mutationFn,
    onSuccess: (data, vars) => {
      if (successMessage) {
        showNotice(
          typeof successMessage === 'function'
            ? successMessage(data, vars)
            : successMessage,
        );
      }
      onSuccess?.(data, vars);
    },
    onError: (error) => {
      if (errorNotice) showNotice(getApiErrorMessage(error), 'error');
    },
    onSettled: (_data, _error, vars) =>
      Promise.all(
        invalidate(vars).map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      ),
  });
}

/** The hotel (its publication is under the same key) and the hotel list, whose badges say whether it is on sale. */
const onSaleQueries = (hotelId: string) => [
  partnerKeys.hotel(hotelId),
  partnerKeys.hotels(),
];

export function usePublishHotel(
  hotelId: string,
  { errorNotice = true }: { errorNotice?: boolean } = {},
) {
  return usePartnerMutation(
    (input: PublishHotelInput) => partnerService.publishHotel(hotelId, input),
    {
      invalidate: () => onSaleQueries(hotelId),
      successMessage: (result) =>
        result.isPublished
          ? 'Khách sạn đã mở bán. Khách có thể tìm thấy và đặt phòng từ bây giờ.'
          : `Đã lên lịch mở bán lúc ${formatDateTime(result.publishAt)}.`,
      errorNotice,
    },
  );
}

export function useCancelHotelSchedule(hotelId: string) {
  return usePartnerMutation(() => partnerService.cancelHotelSchedule(hotelId), {
    invalidate: () => onSaleQueries(hotelId),
    successMessage: 'Đã huỷ lịch mở bán.',
  });
}

export function useUnpublishHotel(hotelId: string) {
  return usePartnerMutation(() => partnerService.unpublishHotel(hotelId), {
    invalidate: () => onSaleQueries(hotelId),
    successMessage: 'Đã tạm ngừng mở bán. Các đơn đã đặt vẫn giữ nguyên.',
  });
}

export function useSetLateCheckoutPolicy(hotelId: string) {
  return usePartnerMutation(
    (input: LateCheckoutPolicyInput) =>
      partnerService.setLateCheckoutPolicy(hotelId, input),
    {
      invalidate: () => [partnerKeys.hotel(hotelId)],
      successMessage: 'Đã lưu chính sách trả phòng muộn.',
      errorNotice: false,
    },
  );
}

export function useRemoveLateCheckoutPolicy(hotelId: string) {
  return usePartnerMutation(
    () => partnerService.removeLateCheckoutPolicy(hotelId),
    {
      invalidate: () => [partnerKeys.hotel(hotelId)],
      successMessage: 'Đã tắt phí trả phòng muộn.',
    },
  );
}
