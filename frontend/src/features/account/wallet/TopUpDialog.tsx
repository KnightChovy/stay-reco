'use client';

import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import type { WalletTopUp } from '@stayreco/shared';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { getApiErrorMessage } from '@/lib/api-error';
import { rewardsKeys, useMyWallet, useWalletTopUp } from '@/features/account/api/rewards-queries';
import { CopyField } from '@/features/booking/payment/CopyField';
import { VietQr } from '@/features/booking/payment/TransferParts';
import { formatMoney } from '@/features/stays/lib/format';

export const TOP_UP_MIN = 10_000;
export const TOP_UP_MAX = 50_000_000;
/** The balance is asked again this often while the QR is on screen (there is no "I have paid" button). */
const POLL_MS = 4000;

/** `null` when `raw` is a valid amount; otherwise the i18n key of the field error. */
function amountError(raw: string): 'required' | 'range' | null {
  const digits = raw.replace(/[.,\s]/g, '');
  if (!digits) return 'required';
  const value = Number(digits);
  return /^\d+$/.test(digits) && Number.isInteger(value) && value >= TOP_UP_MIN && value <= TOP_UP_MAX ? null : 'range';
}

/**
 * Top up the wallet with any amount (docs/api/customer-wallet.md, "Topping up any amount"): ask the amount, say what the
 * money can be used for, show the QR and the content to copy, then watch `GET /me/wallet` until the balance grows.
 * The polling lives only while the dialog is open on the QR step.
 */
function TopUpContent({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('account');
  const queryClient = useQueryClient();
  const [raw, setRaw] = useState('');
  const [touched, setTouched] = useState(false);
  const [topUp, setTopUp] = useState<WalletTopUp | null>(null);
  const [received, setReceived] = useState<number | null>(null);
  const baseline = useRef<number | null>(null);
  const mutation = useWalletTopUp();
  const waiting = !!topUp && received === null;
  const wallet = useMyWallet(waiting, waiting ? POLL_MS : false);
  const balance = wallet.data?.balanceAvailable;

  useEffect(() => {
    if (!waiting || balance === undefined) return;
    if (baseline.current === null) {
      baseline.current = balance;
    } else if (balance > baseline.current) {
      setReceived(balance - baseline.current);
      void queryClient.invalidateQueries({ queryKey: [...rewardsKeys.all, 'wallet-txns'] });
    }
  }, [waiting, balance, queryClient]);

  const error = amountError(raw);
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (error) return;
    // The balance before the transfer: anything above it is the top-up arriving.
    baseline.current = balance ?? null;
    mutation.mutate(Number(raw.replace(/[.,\s]/g, '')), { onSuccess: setTopUp });
  };

  const notice = (
    <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {t('wallet.topUp.notice')}
    </p>
  );

  return (
    <>
        <DialogHeader>
          <DialogTitle>{t('wallet.topUp.title')}</DialogTitle>
          <DialogDescription>{received !== null ? t('wallet.topUp.doneHint') : topUp ? t('wallet.topUp.qrHint') : t('wallet.topUp.formHint')}</DialogDescription>
        </DialogHeader>

        {received !== null ? (
          <div role="status" className="flex flex-col items-center gap-2 py-4 text-center">
            <CheckCircle2 className="size-12 text-emerald-600" aria-hidden />
            <p className="text-lg font-bold text-foreground">{t('wallet.topUp.success', { amount: formatMoney(received) })}</p>
            <p className="text-sm text-muted-foreground">{t('wallet.topUp.newBalance', { amount: formatMoney(balance ?? 0) })}</p>
          </div>
        ) : topUp ? (
          <div className="space-y-4">
            {notice}
            <div className="flex justify-center">
              <VietQr
                qrImageUrl={topUp.qrImageUrl}
                amount={topUp.amount}
                transferContent={topUp.transferContent}
                title={t('wallet.topUp.qrTitle')}
              />
            </div>
            <div className="space-y-2">
              <CopyField label={t('wallet.topUp.bank')} value={topUp.bankName} />
              <CopyField label={t('wallet.topUp.accountNumber')} value={topUp.accountNumber} mono />
              <CopyField label={t('wallet.topUp.accountName')} value={topUp.accountName} />
              <CopyField label={t('wallet.topUp.content')} value={topUp.transferContent} mono emphasis />
            </div>
            <p className="text-xs font-semibold text-amber-900">{t('wallet.topUp.contentReminder')}</p>
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden /> {t('wallet.topUp.waiting')}
            </p>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4" noValidate>
            {notice}
            <div className="space-y-1.5">
              <label htmlFor="top-up-amount" className="text-sm font-semibold text-foreground">
                {t('wallet.topUp.amountLabel')}
              </label>
              <Input
                id="top-up-amount"
                inputMode="numeric"
                autoComplete="off"
                placeholder="500000"
                value={raw}
                onChange={(e) => setRaw(e.target.value.replace(/[^\d.,\s]/g, ''))}
                aria-invalid={touched && !!error}
                aria-describedby="top-up-amount-help"
              />
              <p
                id="top-up-amount-help"
                role={touched && error ? 'alert' : undefined}
                className={touched && error ? 'text-sm font-medium text-destructive' : 'text-xs text-muted-foreground'}
              >
                {touched && error
                  ? t(`wallet.topUp.errors.${error}`, { min: formatMoney(TOP_UP_MIN), max: formatMoney(TOP_UP_MAX) })
                  : t('wallet.topUp.amountHelp', { min: formatMoney(TOP_UP_MIN), max: formatMoney(TOP_UP_MAX) })}
              </p>
            </div>
            {mutation.error && (
              <p role="alert" className="text-sm font-medium text-destructive">
                {getApiErrorMessage(mutation.error)}
              </p>
            )}
            <DialogFooter>
              <Button type="submit" disabled={mutation.isPending}>
                {mutation.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />} {t('wallet.topUp.continue')}
              </Button>
            </DialogFooter>
          </form>
        )}

        {(topUp || received !== null) && (
          <DialogFooter>
            <Button variant="outline" onClick={() => onClose()}>
              {received !== null ? t('wallet.topUp.close') : t('wallet.topUp.closeWaiting')}
            </Button>
          </DialogFooter>
        )}
    </>
  );
}

/** The content mounts only while open, so closing resets the form and stops the balance polling. */
export function TopUpDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <TopUpContent onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}
