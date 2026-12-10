'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQueries } from '@tanstack/react-query';
import { ArrowDownLeft, ArrowUpRight, Landmark, Loader2, ReceiptText, Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { BookingSummary, WalletTransaction } from '@stayreco/shared';
import Pagination from '@/components/common/pagination/Pagination';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/StateViews';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { formatDateTime, formatMoney } from '@/features/stays/lib/format';
import { SegmentedFilter } from '@/features/account/SegmentedFilter';
import { useMyWalletTransactions } from '@/features/account/api/rewards-queries';
import { WALLET_TXN_LABELS } from '@/features/account/lib/rewards-labels';
import { bookingKeys, useMyBookings } from '@/features/booking/api/booking-queries';
import i18n from '@/i18n';
import * as bookingService from '@/services/booking.service';

const PAGE_SIZE = 10;
/** The list endpoints stop at 100 a page; one page of each is the history this screen shows. */
const FETCH_SIZE = 100;
/** Bookings whose money ever arrived: the others have no payment to show. */
const PAID_STATUSES = new Set(['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED', 'REFUND_PENDING']);

type Kind = 'payment' | 'refund' | 'topup' | 'other';
type Channel = 'sepay' | 'wallet' | 'sepayToWallet';
type FilterId = 'all' | Exclude<Kind, 'other'>;

interface HistoryRow {
  key: string;
  kind: Kind;
  channel: Channel;
  title: string;
  booking: { id: string; code: string } | null;
  hotelName?: string;
  at: string;
  amount: number;
  balanceAfter: number | null;
}

const FILTERS: FilterId[] = ['all', 'payment', 'refund', 'topup'];

function walletRow(tx: WalletTransaction): HistoryRow {
  const kind: Kind =
    tx.type === 'BOOKING_PAYMENT' ? 'payment' : tx.type === 'REFUND' ? 'refund' : tx.type === 'TOPUP' ? 'topup' : 'other';
  return {
    key: `w-${tx.id}`,
    kind,
    // A top-up is always a bank transfer through SePay that lands in the wallet.
    channel: kind === 'topup' ? 'sepayToWallet' : 'wallet',
    // A top-up with no booking is the customer filling the wallet; one with a booking tops up that booking's shortfall.
    title: tx.type === 'TOPUP' && !tx.booking ? i18n.t('account:wallet.txnTopUp') : WALLET_TXN_LABELS[tx.type],
    booking: tx.booking ? { id: tx.booking.id, code: tx.booking.code } : null,
    at: tx.createdAt,
    amount: tx.amount,
    balanceAfter: tx.balanceAfter,
  };
}

/**
 * Every money movement of the customer in one list: the wallet ledger (`GET /me/wallet/transactions`) plus the
 * bookings paid straight by SePay transfer, which never touch the wallet. No endpoint lists those payments yet, so
 * they come from the bookings (`GET /me/bookings`, each tab) and each paid booking's invoice (`paymentMethod`,
 * `paidAt`). A booking paid from the wallet reads WALLET and is already in the ledger, so it is not counted twice.
 */
function useTransactionHistory() {
  const wallet = useMyWalletTransactions({ page: 1, pageSize: FETCH_SIZE });
  const upcoming = useMyBookings({ tab: 'upcoming', pageSize: FETCH_SIZE });
  const staying = useMyBookings({ tab: 'staying', pageSize: FETCH_SIZE });
  const completed = useMyBookings({ tab: 'completed', pageSize: FETCH_SIZE });
  const cancelled = useMyBookings({ tab: 'cancelled', pageSize: FETCH_SIZE });
  const lists = [upcoming, staying, completed, cancelled];

  const paidBookings = useMemo(() => {
    const byId = new Map<string, BookingSummary>();
    for (const data of [upcoming.data, staying.data, completed.data, cancelled.data]) {
      for (const booking of data?.bookings ?? []) {
        if (PAID_STATUSES.has(booking.paymentStatus)) byId.set(booking.id, booking);
      }
    }
    return [...byId.values()];
  }, [upcoming.data, staying.data, completed.data, cancelled.data]);

  const details = useQueries({
    queries: paidBookings.map((booking) => ({
      queryKey: bookingKeys.detail(booking.id),
      queryFn: () => bookingService.getBooking(booking.id),
      staleTime: 60_000,
    })),
  });

  // Rebuilt each render: a hundred rows at most, and the detail queries give a new array every render anyway.
  const rows = (() => {
    const result: HistoryRow[] = (wallet.data?.transactions ?? []).map(walletRow);
    details.forEach((detail, index) => {
      const booking = detail.data;
      if (!booking || booking.invoice.paymentMethod !== 'SEPAY' || !booking.paidAt) return;
      result.push({
        key: `s-${booking.id}`,
        kind: 'payment',
        channel: 'sepay',
        title: WALLET_TXN_LABELS.BOOKING_PAYMENT,
        booking: { id: booking.id, code: booking.code },
        hotelName: paidBookings[index]?.hotel.name,
        at: booking.paidAt,
        amount: -booking.invoice.total,
        balanceAfter: null,
      });
    });
    return result.sort((a, b) => b.at.localeCompare(a.at));
  })();

  const sources = [wallet, ...lists];
  return {
    rows,
    isLoading: sources.some((q) => q.isLoading) || details.some((d) => d.isLoading),
    isFetching: sources.some((q) => q.isFetching) || details.some((d) => d.isFetching),
    error: sources.find((q) => q.error)?.error ?? null,
    refetch: () => sources.forEach((q) => void q.refetch()),
  };
}

const CHANNEL_STYLE: Record<Channel, string> = {
  sepay: 'border-sky-200 bg-sky-50 text-sky-800',
  wallet: 'border-primary/20 bg-primary/5 text-primary',
  sepayToWallet: 'border-sky-200 bg-sky-50 text-sky-800',
};

function ChannelBadge({ channel }: { channel: Channel }) {
  const { t } = useTranslation('account');
  const Icon = channel === 'wallet' ? Wallet : Landmark;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold',
        CHANNEL_STYLE[channel],
      )}
    >
      <Icon className="size-3" aria-hidden /> {t(`wallet.channels.${channel}`)}
    </span>
  );
}

export function TransactionHistoryCard() {
  const { t } = useTranslation('account');
  const [filter, setFilter] = useState<FilterId>('all');
  const [page, setPage] = useState(1);
  const history = useTransactionHistory();
  const filtered = filter === 'all' ? history.rows : history.rows.filter((row) => row.kind === filter);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const visible = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  return (
    <Card className="space-y-5 rounded-2xl border border-border bg-card p-4 shadow-xs sm:p-6">
      <div className="flex flex-col gap-3 border-b border-border pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-lg font-bold text-foreground">
            <ReceiptText className="size-5 text-primary" aria-hidden /> {t('wallet.historyTitle')}
            {history.isFetching && !history.isLoading && (
              <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label={t('wallet.updating')} role="status" />
            )}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">{t('wallet.historySubtitle')}</p>
        </div>
        <div className="shrink-0">
          <SegmentedFilter
            label={t('wallet.filterLabel')}
            options={FILTERS.map((id) => ({ value: id, label: t(`wallet.filters.${id}`) }))}
            value={filter}
            onChange={(value) => {
              setFilter(value);
              setPage(1);
            }}
          />
        </div>
      </div>

      {history.isLoading ? (
        <LoadingState rows={3} label={t('wallet.loadingTxns')} />
      ) : history.error ? (
        <ErrorState title={t('wallet.loadTxnsError')} error={history.error} onRetry={history.refetch} />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={ReceiptText}
          title={filter === 'all' ? t('wallet.emptyTxns') : t('wallet.emptyTxnsFiltered')}
          description={t('wallet.emptyTxnsHint')}
        />
      ) : (
        <ul className="space-y-3">
          {visible.map((row) => {
            const credit = row.amount >= 0;
            return (
              <li
                key={row.key}
                className="flex items-start justify-between gap-3 rounded-xl border border-border bg-muted/40 p-3 sm:items-center sm:gap-4 sm:p-4"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={cn(
                      'hidden size-10 shrink-0 items-center justify-center rounded-full sm:flex',
                      credit ? 'bg-emerald-100 text-emerald-700' : 'bg-muted text-foreground',
                    )}
                    aria-hidden
                  >
                    {credit ? <ArrowDownLeft className="size-5" /> : <ArrowUpRight className="size-5" />}
                  </span>
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-bold text-foreground">
                      {row.title}
                      {row.booking && (
                        <>
                          {' · '}
                          <Link href={`/account/bookings/${row.booking.id}`} className="text-primary hover:underline">
                            #{row.booking.code}
                          </Link>
                        </>
                      )}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <ChannelBadge channel={row.channel} />
                      <span>{formatDateTime(row.at)}</span>
                      {row.hotelName && <span className="truncate">· {row.hotelName}</span>}
                    </div>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <span className={cn('block text-sm font-bold sm:text-base', credit ? 'text-emerald-700' : 'text-foreground')}>
                    {credit ? '+' : '−'}
                    {formatMoney(Math.abs(row.amount))}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {row.balanceAfter === null
                      ? t('wallet.notThroughWallet')
                      : t('wallet.balanceAfter', { amount: formatMoney(row.balanceAfter) })}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {totalPages > 1 && <Pagination currentPage={current} totalPages={totalPages} onPageChange={setPage} />}
    </Card>
  );
}
