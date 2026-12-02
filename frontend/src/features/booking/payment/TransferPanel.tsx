'use client';

import { Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import type { BookingPayment } from '@stayreco/shared';
import { Trans, useTranslation } from 'react-i18next';
import { formatMoney } from '@/features/stays/lib/format';
import { CopyField } from './CopyField';
import { BankAccountFields, formatVnd, VietQr } from './TransferParts';

/**
 * The bank transfer, the primary way to pay: the VietQR (tap to enlarge for another phone to scan), then every field
 * with its own copy button, the amount and the transfer content highlighted because both must match exactly. When the
 * wallet holds part of the booking it is "Cách 1", next to the top-up of `WalletPayPanel` ("Cách 2", W4).
 */
export function TransferPanel({
  payment,
  bookingCode,
  checking,
  onCheckNow,
}: {
  payment: BookingPayment;
  bookingCode: string;
  checking: boolean;
  onCheckNow: () => void;
}) {
  const { t } = useTranslation('booking');
  const topUp = payment.walletTopUp;

  return (
    <section aria-labelledby="transfer-title" className="space-y-5 rounded-xl border border-border bg-card p-5 shadow-xs sm:p-6">
      <div>
        {topUp && <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{t('transfer.way1')}</p>}
        <h2 id="transfer-title" className="text-lg font-bold text-foreground">
          {topUp ? t('transfer.titleFull', { amount: formatVnd(payment.amount) }) : t('transfer.title')}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('transfer.intro')}
        </p>
      </div>

      <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
        <VietQr
          qrImageUrl={payment.qrImageUrl}
          amount={payment.amount}
          transferContent={payment.transferContent}
          title={t('transfer.qrTitle', { code: bookingCode })}
        />

        <div className="w-full min-w-0 space-y-2">
          <CopyField
            label={t('transfer.amount')}
            value={formatVnd(payment.amount)}
            copyValue={String(payment.amount)}
            emphasis
          />
          <CopyField label={t('transfer.content')} value={payment.transferContent} mono emphasis />
          <BankAccountFields payment={payment} />
        </div>
      </div>

      <p className="flex items-start gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>
          <Trans
            t={t}
            i18nKey="transfer.exactNote"
            values={{ amount: formatVnd(payment.amount), content: payment.transferContent }}
            components={{ strong: <strong /> }}
          />
          {topUp && (
            <>
              {' '}
              <Trans
                t={t}
                i18nKey="transfer.walletNote"
                values={{ balance: formatMoney(topUp.walletBalance), amount: formatVnd(topUp.amount) }}
                components={{ strong: <strong /> }}
              />
            </>
          )}
        </span>
      </p>

      <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="size-4 shrink-0 animate-spin text-primary motion-reduce:animate-none" aria-hidden />
          {t('transfer.waiting')}
        </p>
        <button
          type="button"
          onClick={onCheckNow}
          className="flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-primary hover:bg-muted"
        >
          <RefreshCw className={checking ? 'size-4 animate-spin' : 'size-4'} aria-hidden /> {t('transfer.checkNow')}
        </button>
      </div>
    </section>
  );
}
