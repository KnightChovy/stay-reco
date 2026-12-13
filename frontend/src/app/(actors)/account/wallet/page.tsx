'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Info, Plus, Wallet } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import AppBreadcrumb from '@/components/common/breadcrumb/AppBreadcrumb';
import { ErrorState, LoadingState } from '@/components/common/StateViews';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatDateTime, formatMoney } from '@/features/stays/lib/format';
import { AccountPageHeader, accountContainer } from '@/features/account/AccountShell';
import { PayWithWalletHint, PendingRefundsCard } from '@/features/account/wallet/WalletBookingsPanel';
import { useMyWallet } from '@/features/account/api/rewards-queries';
import { TopUpDialog } from '@/features/account/wallet/TopUpDialog';
import { TransactionHistoryCard } from '@/features/account/wallet/TransactionHistory';
import { useMyBookings } from '@/features/booking/api/booking-queries';

export default function WalletPage() {
  const { t } = useTranslation('account');
  const wallet = useMyWallet();
  const [topUpOpen, setTopUpOpen] = useState(false);
  // Refunds waiting and bookings waiting for payment are both upcoming (PENDING or CONFIRMED); the first 100 are enough.
  const upcoming = useMyBookings({ tab: 'upcoming', pageSize: 100 });
  const upcomingBookings = upcoming.data?.bookings ?? [];
  const waitingRefunds = upcomingBookings.filter((booking) => booking.paymentStatus === 'REFUND_PENDING');
  const balance = wallet.data?.balanceAvailable ?? 0;
  const payable = upcomingBookings.find(
    // A PENDING booking: paid from the wallet at once, or after topping up the shortfall (W4).
    (booking) => booking.status === 'PENDING' && balance > 0,
  );

  return (
    <div className={cn(accountContainer.narrow, 'space-y-6')}>
      <AppBreadcrumb
        items={[
          { label: t('shell.breadcrumbAccount'), href: '/account/profile' },
          { label: t('wallet.title'), active: true },
        ]}
      />

      <AccountPageHeader
        title={t('wallet.title')}
        description={t('wallet.description')}
      />

      {wallet.isLoading ? (
        <LoadingState rows={1} label={t('wallet.loadingBalance')} />
      ) : wallet.error || !wallet.data ? (
        <ErrorState title={t('wallet.loadBalanceError')} error={wallet.error} onRetry={() => void wallet.refetch()} />
      ) : (
        <section
          aria-label={t('wallet.balanceLabel')}
          className="flex w-full flex-col items-start justify-between gap-5 rounded-2xl bg-linear-to-br from-primary to-primary/80 p-6 text-primary-foreground shadow-md sm:p-8 md:flex-row md:items-center"
        >
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-3 py-1 text-xs font-semibold">
              <Wallet className="size-3.5" aria-hidden /> {t('wallet.available')}
            </span>
            <p className="text-3xl font-bold tracking-tight sm:text-4xl">{formatMoney(wallet.data.balanceAvailable)}</p>
            <p className="text-sm text-white/85">
              {t('wallet.balanceSource')}
              {wallet.data.updatedAt && t('wallet.updatedAt', { date: formatDateTime(wallet.data.updatedAt) })}.
            </p>
          </div>
          <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:flex-row">
            <Button variant="secondary" className="h-10 px-5" onClick={() => setTopUpOpen(true)}>
              <Plus className="size-4" aria-hidden /> {t('wallet.topUp.button')}
            </Button>
            {balance > 0 && !payable && (
              <Link href="/search" className={cn(buttonVariants({ variant: 'outline' }), 'h-10 border-white/40 bg-transparent px-5 text-primary-foreground hover:bg-white/10 hover:text-primary-foreground')}>
                {t('wallet.bookAndPay')}
              </Link>
            )}
          </div>
        </section>
      )}

      {payable && <PayWithWalletHint booking={payable} balance={balance} />}
      <PendingRefundsCard bookings={waitingRefunds} />

      <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/50 p-4 text-sm text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <div className="space-y-1">
          <p>
            <Trans t={t} i18nKey="wallet.info.payWithWallet" components={{ strong: <strong className="text-foreground" /> }} />
          </p>
          <p>{t('wallet.info.noWithdraw')}</p>
        </div>
      </div>

      <TopUpDialog open={topUpOpen} onOpenChange={setTopUpOpen} />
      <TransactionHistoryCard />
    </div>
  );
}
