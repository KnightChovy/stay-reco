'use client';

import { useState } from 'react';
import { Loader2, Wallet } from 'lucide-react';
import type { BookingPayment } from '@stayreco/shared';
import { Button } from '@/components/ui/button';
import { getApiErrorCode, getApiErrorMessage } from '@/lib/api-error';
import { useMyWallet, usePayWithWallet } from '@/features/account/api/rewards-queries';
import { formatMoney } from '@/features/stays/lib/format';
import { CopyField } from './CopyField';
import { BankAccountFields, VietQr } from './TransferParts';

/**
 * `details` of 409 WALLET_INSUFFICIENT is `[{ field: "balance", message }, { field: "total", message }]`, the amounts
 * as number strings (docs/api/customer-wallet.md); read it defensively.
 */
function shortfallOf(error: unknown): number | null {
  const details = (error as { response?: { data?: { details?: unknown } } } | undefined)?.response?.data?.details;
  if (!Array.isArray(details)) return null;
  const read = (field: string) => {
    const item = details.find((d): d is { field: string; message: string } => (d as { field?: unknown })?.field === field);
    const value = item ? Number(item.message) : NaN;
    return Number.isFinite(value) ? value : null;
  };
  const balance = read('balance');
  const total = read('total');
  return balance !== null && total !== null ? Math.max(0, total - balance) : null;
}

/**
 * The second way to pay. The wallet always pays the **whole** booking (W1): with enough in it, one click; with part
 * of it (`payment.walletTopUp`, W4), the customer transfers only the shortfall with the same booking code, the
 * transfer lands in the wallet and the wallet then pays the booking by itself. Hidden when the wallet is empty.
 */
export function WalletPayPanel({
  bookingId,
  bookingCode,
  payment,
}: {
  bookingId: string;
  bookingCode: string;
  payment: BookingPayment;
}) {
  const walletQuery = useMyWallet();
  const payWithWallet = usePayWithWallet();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<{ message: string; shortfall: number | null } | null>(null);
  const total = payment.amount;
  const topUp = payment.walletTopUp;
  // The booking is polled while it waits, so its `walletTopUp` follows a top-up that has just landed.
  const balance = topUp?.walletBalance ?? walletQuery.data?.balanceAvailable ?? 0;

  if (!topUp && (walletQuery.isLoading || walletQuery.error || balance <= 0)) return null;

  if (topUp) return <TopUpPanel payment={payment} topUp={topUp} bookingCode={bookingCode} />;

  const pay = () => {
    setError(null);
    payWithWallet.mutate(bookingId, {
      // On success the booking query reads CONFIRMED and the page moves to the confirmation.
      onError: (mutationError) => {
        setConfirming(false);
        const insufficient = getApiErrorCode(mutationError) === 'WALLET_INSUFFICIENT';
        setError({
          message: insufficient
            ? 'Số dư ví không đủ trả toàn bộ đơn.'
            : getApiErrorMessage(mutationError, 'Không thanh toán được bằng ví. Vui lòng chuyển khoản.'),
          shortfall: insufficient ? shortfallOf(mutationError) : null,
        });
        void walletQuery.refetch();
      },
    });
  };

  return (
    <section aria-labelledby="wallet-title" className="space-y-3 rounded-xl border border-border bg-card p-5 shadow-xs">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="wallet-title" className="flex items-center gap-2 text-base font-bold text-foreground">
            <Wallet className="size-5 text-primary" aria-hidden /> Hoặc trả bằng ví StayReco
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Trừ trọn đơn từ ví, xác nhận ngay, không cần chuyển khoản.
          </p>
        </div>
        <div className="shrink-0 text-right">
          <span className="block text-xs text-muted-foreground">Số dư ví</span>
          <span className="text-base font-bold text-foreground">{formatMoney(balance)}</span>
        </div>
      </div>

      {confirming ? (
        <div className="space-y-3 rounded-lg border border-border bg-muted/60 p-4">
          <p className="text-sm text-foreground">
            Trừ <strong>{formatMoney(total)}</strong> từ ví? Số dư còn lại <strong>{formatMoney(balance - total)}</strong>.
          </p>
          <div className="flex items-center gap-2">
            <Button onClick={pay} disabled={payWithWallet.isPending} className="h-10 gap-1.5 px-5 whitespace-nowrap">
              {payWithWallet.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Xác nhận trừ ví
            </Button>
            <Button
              variant="ghost"
              onClick={() => setConfirming(false)}
              disabled={payWithWallet.isPending}
              className="h-10 px-4"
            >
              Quay lại
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="outline" onClick={() => setConfirming(true)} className="h-10 w-full gap-2 sm:w-auto sm:px-5">
          <Wallet className="size-4" aria-hidden /> Trả {formatMoney(total)} bằng ví
        </Button>
      )}

      {error && (
        <p role="alert" className="text-sm font-semibold text-red-700">
          {error.message}
          {error.shortfall !== null &&
            ` Còn thiếu ${formatMoney(error.shortfall)}: chuyển khoản số còn thiếu với nội dung ${payment.transferContent}, ví sẽ tự trả trọn đơn.`}
        </p>
      )}
    </section>
  );
}

/**
 * W4: the wallet holds part of the booking. Laid out like `TransferPanel` ("Cách 1"), with numbered steps in the style
 * of `BookingProgress`, so the customer sees the shortfall goes into the wallet first and the wallet then pays.
 */
function TopUpPanel({
  payment,
  topUp,
  bookingCode,
}: {
  payment: BookingPayment;
  topUp: NonNullable<BookingPayment['walletTopUp']>;
  bookingCode: string;
}) {
  const steps = [
    {
      title: `Chuyển ${formatMoney(topUp.amount)} với nội dung ${payment.transferContent}`,
      detail: 'Quét mã hoặc chép từng dòng bên dưới. Cùng tài khoản với cách 1.',
    },
    {
      title: `StayReco cộng ${formatMoney(topUp.amount)} vào ví của bạn`,
      detail: `Ví lên đủ ${formatMoney(payment.amount)}.`,
    },
    {
      title: `Ví tự trả trọn đơn ${formatMoney(payment.amount)}`,
      detail: 'Đơn được xác nhận, trang này tự chuyển sang voucher.',
    },
  ];

  return (
    <section aria-labelledby="topup-title" className="space-y-5 rounded-xl border border-border bg-card p-5 shadow-xs sm:p-6">
      <div>
        <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Cách 2 · Dùng ví StayReco</p>
        <h2 id="topup-title" className="text-lg font-bold text-foreground">
          Dùng {formatMoney(topUp.walletBalance)} trong ví, nạp thêm {formatMoney(topUp.amount)}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Ví chỉ trả trọn đơn một lần, nên phần còn thiếu được nạp vào ví trước rồi ví tự trả toàn bộ.
        </p>
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        <div className="rounded-lg bg-muted/60 px-3 py-2">
          <span className="block text-xs text-muted-foreground">Tổng đơn</span>
          <span className="block text-sm font-bold text-foreground">{formatMoney(payment.amount)}</span>
        </div>
        <div className="rounded-lg bg-muted/60 px-3 py-2">
          <span className="block text-xs text-muted-foreground">Ví đang có</span>
          <span className="block text-sm font-bold text-foreground">{formatMoney(topUp.walletBalance)}</span>
        </div>
        <div className="rounded-lg bg-amber-50 px-3 py-2 ring-1 ring-amber-200 ring-inset">
          <span className="block text-xs text-muted-foreground">Cần nạp thêm</span>
          <span className="block text-sm font-bold text-foreground">{formatMoney(topUp.amount)}</span>
        </div>
      </div>

      <ol className="space-y-4">
        {steps.map((step, index) => (
          <li key={step.title} className="flex gap-3">
            <span
              className={`flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${index === 0 ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}
              aria-hidden
            >
              {index + 1}
            </span>
            <div className="min-w-0 flex-1 pt-1">
              <p className="text-sm font-semibold text-foreground">{step.title}</p>
              <p className="text-xs text-muted-foreground">{step.detail}</p>
              {index === 0 && (
                <div className="mt-3 flex flex-col items-center gap-5 sm:flex-row sm:items-start">
                  <VietQr
                    qrImageUrl={topUp.qrImageUrl}
                    amount={topUp.amount}
                    transferContent={payment.transferContent}
                    title={`Mã VietQR nạp ví · ${bookingCode}`}
                  />
                  <div className="w-full min-w-0 space-y-2">
                    <CopyField
                      label="Số tiền nạp"
                      value={formatMoney(topUp.amount)}
                      copyValue={String(topUp.amount)}
                      emphasis
                    />
                    <CopyField label="Nội dung chuyển khoản" value={payment.transferContent} mono emphasis />
                    <BankAccountFields payment={payment} />
                  </div>
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>

      <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
        Chuyển ít hơn số cần nạp thì tiền vẫn vào ví, bạn chuyển tiếp phần còn lại. Nếu hết thời gian giữ phòng trước khi
        đủ, số đã nạp vẫn nằm trong ví để trả đơn khác.
      </p>
    </section>
  );
}
