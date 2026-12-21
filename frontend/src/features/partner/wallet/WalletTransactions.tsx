'use client';

import { useMemo, useState } from 'react';
import { Info } from 'lucide-react';
import { WalletTxnType } from '@stayreco/shared';
import { TablePagination } from '@/components/common/table/TablePagination';
import {
  NativeSelect,
  NativeSelectOption,
} from '@/components/ui/native-select';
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

export function WalletTransactions({ hotelId }: { hotelId: string }) {
  const [type, setType] = useState<WalletTxnType | ''>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const rangeError =
    from && to && to < from
      ? 'Ngày kết thúc phải sau ngày bắt đầu.'
      : undefined;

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

  // The API gives only the total after each movement: the two balances are replayed from the whole ledger and kept
  // only when they end on the wallet's real balances (wallet-balances.ts).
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

  const transactions = newestFirst(query.data?.transactions ?? [], split);
  const hasSettlement = transactions.some(
    (txn) => txn.type === WalletTxnType.SETTLEMENT,
  );
  const meta = query.data?.meta;
  // Numbered on from the earlier pages, so a row keeps its number when the page changes.
  const firstRowNumber = (page - 1) * (meta?.pageSize ?? PAGE_SIZE) + 1;

  return (
    <PartnerPanel className="overflow-hidden p-0">
      <div className="space-y-4 p-5">
        <div>
          <h2 className="font-bold text-primary">Lịch sử giao dịch ví</h2>
          <p className="text-xs text-muted-foreground">
            {showSplit
              ? 'Mới nhất trước. Hai cột Khả dụng và Đang chờ là số dư của từng ví ngay sau giao dịch; số in đậm là ví mà giao dịch đó làm thay đổi.'
              : 'Mới nhất trước. Số dư sau = Khả dụng + Đang chờ.'}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid w-full gap-1.5 text-xs font-semibold sm:w-60">
            Loại giao dịch
            <NativeSelect
              value={type}
              onChange={(event) =>
                update(setType)(event.target.value as WalletTxnType | '')
              }
              className="w-full"
            >
              <NativeSelectOption value="">Tất cả</NativeSelectOption>
              {hotelTxnTypes.map((value) => (
                <NativeSelectOption key={value} value={value}>
                  {walletTxnTypeLabels[value]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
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
        {hasSettlement && (
          <p className="flex items-start gap-2 rounded-lg bg-info-soft px-3 py-2 text-xs text-info">
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span>
              <strong className="font-semibold">Tiền sẵn sàng để rút</strong>:
              sau khi khách trả phòng và hết thời gian giữ, tiền thực nhận của
              đơn (đã trừ hoa hồng và hoàn tiền) được chuyển để bạn rút. Mỗi lần
              chuyển ghi hai dòng cùng số tiền: một dòng trừ khỏi ví Đang chờ,
              một dòng cộng vào ví Khả dụng. Tổng ví trước và sau không đổi.
            </span>
          </p>
        )}
      </div>

      {query.error ? (
        <div className="p-5">
          <ErrorPanel
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        </div>
      ) : query.isLoading ? (
        <p className="px-5 pb-5 text-sm text-muted-foreground">Đang tải…</p>
      ) : transactions.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-muted-foreground">
          Không có giao dịch nào.
        </p>
      ) : (
        <>
          <div
            className={cn(
              'overflow-x-auto border-t',
              query.isFetching && 'opacity-60 transition-opacity',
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
                    Loại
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
                        Đang chờ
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
          {meta && meta.total > meta.pageSize && (
            <TablePagination
              page={page}
              pageSize={meta.pageSize}
              total={meta.total}
              onPageChange={setPage}
            />
          )}
        </>
      )}
    </PartnerPanel>
  );
}
