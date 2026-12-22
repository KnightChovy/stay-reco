'use client';

import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { WalletTxnType, type WalletTransaction } from '@stayreco/shared';
import { TablePagination } from '@/components/common/table/TablePagination';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import {
  useStatsOverview,
  useWalletTransactions,
  useWholeWalletLedger,
} from '../api/partner-queries';
import { DateInput, ErrorPanel, PartnerPanel } from '../components';
import {
  formatDateTime,
  formatMoney,
  settlementSide,
  walletTxnTypeLabels,
} from '../lib/labels';
import { toVietnamTime } from '../lib/dates';
import {
  balancesAfterEachMovement,
  newestFirst,
  type BalancesAfter,
  type WalletSide,
} from './wallet-balances';

const PAGE_SIZE = 20;

/** One wallet's balance after a movement: strong when the movement changed it, muted otherwise. */
function SideBalance({
  balances,
  side,
  loading,
}: {
  balances: BalancesAfter | undefined;
  side: WalletSide;
  loading: boolean;
}) {
  if (!balances) {
    return (
      <td className="whitespace-nowrap px-3 py-2 text-right text-muted-foreground">
        {loading ? '…' : '—'}
      </td>
    );
  }
  const moved = balances.side === side;
  return (
    <td
      className={cn(
        'whitespace-nowrap px-3 py-2 text-right',
        moved ? 'font-semibold text-foreground' : 'text-muted-foreground',
      )}
    >
      {formatMoney(balances[side])}
    </td>
  );
}

const hotelTxnTypes = [
  WalletTxnType.BOOKING_PAYMENT,
  WalletTxnType.COMMISSION,
  WalletTxnType.REFUND,
  WalletTxnType.SETTLEMENT,
  WalletTxnType.PAYOUT,
  WalletTxnType.ADJUSTMENT,
];

/** Booking codes are typed with or without their dashes and spaces ("SR-2610…", "sr2610…"). */
function normalizeSearch(value: string) {
  return value.toLowerCase().replace(/[\s-]/g, '');
}

/** The API has no search: a movement matches on its booking code or its description. */
function matchesSearch(txn: WalletTransaction, term: string) {
  if (!term) return true;
  return [txn.booking?.code, txn.description].some(
    (text) => !!text && normalizeSearch(text).includes(term),
  );
}

/** `from` / `to` are Vietnam dates, both inclusive, as the API reads them. */
function inPeriod(txn: WalletTransaction, from: string, to: string) {
  const date = toVietnamTime(txn.createdAt).date;
  return (!from || date >= from) && (!to || date <= to);
}

export function WalletTransactions({ hotelId }: { hotelId: string }) {
  const [type, setType] = useState<WalletTxnType | ''>('');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const rangeError =
    from && to && to < from
      ? 'Ngày kết thúc phải sau ngày bắt đầu.'
      : undefined;
  const term = normalizeSearch(search.trim());

  const query = useWalletTransactions(hotelId, {
    type: type ? [type] : undefined,
    from: rangeError ? undefined : from || undefined,
    to: rangeError ? undefined : to || undefined,
    page,
    pageSize: PAGE_SIZE,
  });

  function update<T>(setter: (value: T) => void) {
    return (value: T) => {
      setter(value);
      setPage(1);
    };
  }

  const overview = useStatsOverview(hotelId, {});
  const ledger = useWholeWalletLedger(hotelId);
  const wallet = overview.data?.wallet;
  const split = useMemo(
    () =>
      ledger.data && wallet
        ? balancesAfterEachMovement(ledger.data, wallet)
        : null,
    [ledger.data, wallet],
  );
  const splitLoading = ledger.isLoading || overview.isLoading;
  const showSplit = split !== null || splitLoading;

  const periodFrom = rangeError ? '' : from;
  const periodTo = rangeError ? '' : to;
  const matching = useMemo(
    () =>
      ledger.data?.filter(
        (txn) =>
          inPeriod(txn, periodFrom, periodTo) && matchesSearch(txn, term),
      ) ?? null,
    [ledger.data, periodFrom, periodTo, term],
  );

  const counts = useMemo(() => {
    if (!matching) return null;
    const byType = new Map<WalletTxnType, number>();
    for (const txn of matching)
      byType.set(txn.type, (byType.get(txn.type) ?? 0) + 1);
    return { all: matching.length, byType };
  }, [matching]);
  const searchUnavailable = ledger.data === null;

  // While searching the list is filtered and paged here; otherwise the API pages it.
  const searching = term !== '' && !searchUnavailable;
  const found = searching
    ? (matching ?? []).filter((txn) => !type || txn.type === type)
    : null;
  const list = found
    ? {
        rows: found.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
        total: found.length,
        pageSize: PAGE_SIZE,
        error: ledger.error,
        isLoading: ledger.isLoading,
        isFetching: ledger.isFetching,
        refetch: () => void ledger.refetch(),
      }
    : {
        rows: query.data?.transactions ?? [],
        total: query.data?.meta.total ?? 0,
        pageSize: query.data?.meta.pageSize ?? PAGE_SIZE,
        error: query.error,
        isLoading: query.isLoading,
        isFetching: query.isFetching,
        refetch: () => void query.refetch(),
      };
  const transactions = newestFirst(list.rows, split);
  // Numbered on from the earlier pages, so a row keeps its number when the page changes.
  const firstRowNumber = (page - 1) * list.pageSize + 1;

  return (
    <PartnerPanel className="overflow-hidden p-0">
      <div className="space-y-4 p-5">
        <div>
          <h2 className="font-bold text-primary">Lịch sử giao dịch ví</h2>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid w-full gap-1.5 text-xs font-semibold sm:w-72">
            Tìm giao dịch
            <span className="relative">
              <Search
                size={15}
                aria-hidden
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                value={search}
                onChange={(event) => update(setSearch)(event.target.value)}
                placeholder="Mã đặt phòng hoặc nội dung"
                disabled={searchUnavailable}
                maxLength={100}
                className="w-full pl-8"
              />
            </span>
          </label>
          <label className="grid w-[calc(50%-0.375rem)] gap-1.5 text-xs font-semibold sm:w-44">
            Từ ngày
            <DateInput
              value={from}
              onChange={update(setFrom)}
              clearable
              className="w-full"
            />
          </label>
          <label className="grid w-[calc(50%-0.375rem)] gap-1.5 text-xs font-semibold sm:w-44">
            Đến ngày
            <DateInput
              value={to}
              onChange={update(setTo)}
              min={from || undefined}
              clearable
              className="w-full"
            />
          </label>
        </div>
        {rangeError && (
          <p role="alert" className="text-xs text-danger">
            {rangeError}
          </p>
        )}
        {searchUnavailable && (
          <p className="text-xs text-muted-foreground">
            Ví có quá nhiều giao dịch để tìm và đếm theo tình trạng; hãy lọc
            theo tình trạng và ngày.
          </p>
        )}
        <div
          role="group"
          aria-label="Trạng thái giao dịch"
          className="flex flex-wrap gap-1.5"
        >
          {(['', ...hotelTxnTypes] as const).map((value) => {
            const count = counts
              ? value
                ? (counts.byType.get(value) ?? 0)
                : counts.all
              : undefined;
            const active = type === value;
            return (
              <Button
                key={value || 'all'}
                size="sm"
                variant={active ? 'outline' : 'ghost'}
                aria-pressed={active}
                onClick={() => update(setType)(value)}
                className={cn(!active && 'text-muted-foreground')}
              >
                {value ? walletTxnTypeLabels[value] : 'Tất cả'}
                {count !== undefined && (
                  <span
                    className={cn(
                      'rounded-full px-1.5 text-xs tabular-nums',
                      active
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted text-muted-foreground',
                    )}
                  >
                    {count}
                  </span>
                )}
              </Button>
            );
          })}
        </div>
      </div>

      {list.error ? (
        <div className="p-5">
          <ErrorPanel error={list.error} onRetry={list.refetch} />
        </div>
      ) : list.isLoading ? (
        <p className="px-5 pb-5 text-sm text-muted-foreground">Đang tải…</p>
      ) : transactions.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-muted-foreground">
          {searching
            ? 'Không có giao dịch nào khớp với tìm kiếm.'
            : 'Không có giao dịch nào.'}
        </p>
      ) : (
        <>
          <div
            className={cn(
              'overflow-x-auto border-t',
              list.isFetching && 'opacity-60 transition-opacity',
            )}
          >
            <table className="sr-table-numbered w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th
                    scope="col"
                    className="px-5 py-2 text-right font-semibold"
                  >
                    STT
                  </th>
                  <th scope="col" className="px-3 py-2 font-semibold">
                    Mã đặt phòng
                  </th>
                  <th scope="col" className="px-3 py-2 font-semibold">
                    Trạng thái
                  </th>
                  <th
                    scope="col"
                    className="px-3 py-2 text-right font-semibold"
                  >
                    Số tiền
                  </th>
                  {showSplit ? (
                    <>
                      <th
                        scope="col"
                        className="px-3 py-2 text-right font-semibold"
                      >
                        Khả dụng
                      </th>
                      <th
                        scope="col"
                        className="px-3 py-2 text-right font-semibold"
                      >
                        Chờ quyết toán
                      </th>
                    </>
                  ) : (
                    <th
                      scope="col"
                      className="px-3 py-2 text-right font-semibold"
                    >
                      Số dư sau
                    </th>
                  )}
                  <th
                    scope="col"
                    className="px-5 py-2 text-right font-semibold"
                  >
                    Thời gian
                  </th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {transactions.map((txn, index) => {
                  const side = settlementSide(txn.type, txn.amount);
                  return (
                    <tr key={txn.id} className="border-b last:border-0">
                      <td className="px-5 py-2 text-right text-muted-foreground">
                        {firstRowNumber + index}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs">
                        {txn.booking?.code ?? '—'}
                      </td>
                      <td className="px-3 py-2 text-foreground">
                        {walletTxnTypeLabels[txn.type]}
                        {side && (
                          <span className="block text-xs text-muted-foreground">
                            {side}
                          </span>
                        )}
                      </td>
                      <td
                        className={cn(
                          'whitespace-nowrap px-3 py-2 text-right font-semibold',
                          txn.amount > 0
                            ? 'text-success'
                            : txn.amount < 0
                              ? 'text-danger'
                              : 'text-foreground',
                        )}
                      >
                        {txn.amount > 0 ? '+' : ''}
                        {formatMoney(txn.amount)}
                      </td>
                      {showSplit ? (
                        <>
                          <SideBalance
                            balances={split?.get(txn.id)}
                            side="available"
                            loading={splitLoading}
                          />
                          <SideBalance
                            balances={split?.get(txn.id)}
                            side="pending"
                            loading={splitLoading}
                          />
                        </>
                      ) : (
                        <td className="whitespace-nowrap px-3 py-2 text-right">
                          {formatMoney(txn.balanceAfter)}
                        </td>
                      )}
                      <td className="whitespace-nowrap px-5 py-2 text-right text-muted-foreground">
                        {formatDateTime(txn.createdAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {list.total > list.pageSize && (
            <TablePagination
              page={page}
              pageSize={list.pageSize}
              total={list.total}
              onPageChange={setPage}
            />
          )}
        </>
      )}
    </PartnerPanel>
  );
}
