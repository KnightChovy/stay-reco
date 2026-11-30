'use client';

import { useState } from 'react';
import { Loader2, Wallet } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import type { BookingPayment } from '@stayreco/shared';
import { Button } from '@/components/ui/button';
import { getApiErrorCode, getApiErrorMessage } from '@/lib/api-error';
import { useMyWallet, usePayWithWallet } from '@/features/account/api/rewards-queries';
import { formatMoney } from '@/features/stays/lib/format';
import { CopyField } from './CopyField';
import { BankAccountFields, formatVnd, VietQr } from './TransferParts';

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
  const { t } = useTranslation('booking');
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
            ? t('wallet.insufficient')
            : getApiErrorMessage(mutationError, t('wallet.payFailed')),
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
            <Wallet className="size-5 text-primary" aria-hidden /> {t('wallet.title')}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('wallet.intro')}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <span className="block text-xs text-muted-foreground">{t('wallet.balance')}</span>
          <span className="text-base font-bold text-foreground">{formatMoney(balance)}</span>
        </div>
      </div>

      {confirming ? (
        <div className="space-y-3 rounded-lg border border-border bg-muted/60 p-4">
          <p className="text-sm text-foreground">
            <Trans
              t={t}
              i18nKey="wallet.confirm"
              values={{ total: formatMoney(total), rest: formatMoney(balance - total) }}
              components={{ strong: <strong /> }}
            />
          </p>
          <div className="flex items-center gap-2">
            <Button onClick={pay} disabled={payWithWallet.isPending} className="h-10 gap-1.5 px-5 whitespace-nowrap">
              {payWithWallet.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {t('wallet.confirmButton')}
            </Button>
            <Button
              variant="ghost"
              onClick={() => setConfirming(false)}
              disabled={payWithWallet.isPending}
              className="h-10 px-4"
            >
              {t('wallet.back')}
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="outline" onClick={() => setConfirming(true)} className="h-10 w-full gap-2 sm:w-auto sm:px-5">
          <Wallet className="size-4" aria-hidden /> {t('wallet.payButton', { amount: formatMoney(total) })}
        </Button>
      )}

      {error && (
        <p role="alert" className="text-sm font-semibold text-red-700">
          {error.message}
          {error.shortfall !== null &&
            t('wallet.shortfall', { amount: formatVnd(error.shortfall), content: payment.transferContent })}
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
  const { t } = useTranslation('booking');
  const steps = [
    {
      title: t('topUp.step1Title', { amount: formatVnd(topUp.amount), content: payment.transferContent }),
      detail: t('topUp.step1Detail'),
    },
    {
      title: t('topUp.step2Title', { amount: formatMoney(topUp.amount) }),
      detail: t('topUp.step2Detail', { amount: formatMoney(payment.amount) }),
    },
    {
      title: t('topUp.step3Title', { amount: formatMoney(payment.amount) }),
      detail: t('topUp.step3Detail'),
    },
  ];

  return (
    <section aria-labelledby="topup-title" className="space-y-5 rounded-xl border border-border bg-card p-5 shadow-xs sm:p-6">
      <div>
        <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{t('topUp.way2')}</p>
        <h2 id="topup-title" className="text-lg font-bold text-foreground">
          {t('topUp.title', { balance: formatMoney(topUp.walletBalance), amount: formatVnd(topUp.amount) })}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('topUp.intro')}
        </p>
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        <div className="rounded-lg bg-muted/60 px-3 py-2">
          <span className="block text-xs text-muted-foreground">{t('topUp.total')}</span>
          <span className="block text-sm font-bold text-foreground">{formatMoney(payment.amount)}</span>
        </div>
        <div className="rounded-lg bg-muted/60 px-3 py-2">
          <span className="block text-xs text-muted-foreground">{t('topUp.walletHas')}</span>
          <span className="block text-sm font-bold text-foreground">{formatMoney(topUp.walletBalance)}</span>
        </div>
        <div className="rounded-lg bg-amber-50 px-3 py-2 ring-1 ring-amber-200 ring-inset">
          <span className="block text-xs text-muted-foreground">{t('topUp.needed')}</span>
          <span className="block text-sm font-bold text-foreground">{formatVnd(topUp.amount)}</span>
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
                    title={t('topUp.qrTitle', { code: bookingCode })}
                  />
                  <div className="w-full min-w-0 space-y-2">
                    <CopyField
                      label={t('topUp.amount')}
                      value={formatVnd(topUp.amount)}
                      copyValue={String(topUp.amount)}
                      emphasis
                    />
                    <CopyField label={t('transfer.content')} value={payment.transferContent} mono emphasis />
                    <BankAccountFields payment={payment} />
                  </div>
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>

      <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
        {t('topUp.note')}
      </p>
    </section>
  );
}
