'use client';

import { useState } from 'react';
import Image from 'next/image';
import { ExternalLink, Maximize2, Sun } from 'lucide-react';
import type { BookingPayment } from '@stayreco/shared';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useTranslation } from 'react-i18next';
import { CopyField } from './CopyField';

const vndFormat = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 });

/** Payment is always made in VND, whatever currency the header shows: transfer amounts use this, not `formatMoney`. */
export function formatVnd(amount: number) {
  return vndFormat.format(amount);
}

/**
 * A VietQR image the customer taps to enlarge (for another phone to scan), with the amount and the content to copy in
 * the enlarged view. Used for the whole booking and for a wallet top-up, so both QR codes behave the same.
 */
export function VietQr({
  qrImageUrl,
  amount,
  transferContent,
  title,
}: {
  qrImageUrl: string;
  amount: number;
  transferContent: string;
  /** Names the QR in the button label and the dialog title, e.g. "Mã VietQR · SR-261130-0842". */
  title: string;
}) {
  const { t } = useTranslation('booking');
  const [zoomed, setZoomed] = useState(false);

  return (
    <>
      <div className="flex shrink-0 flex-col items-center gap-2">
        <button
          type="button"
          onClick={() => setZoomed(true)}
          className="group relative rounded-xl border border-border bg-white p-2 transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          aria-label={t('transfer.zoomAria', { title })}
        >
          <Image src={qrImageUrl} alt="" width={224} height={224} unoptimized className="size-56 object-contain" />
          <span className="absolute right-2 bottom-2 flex items-center gap-1 rounded-md bg-primary/90 px-1.5 py-1 text-xs font-semibold text-primary-foreground">
            <Maximize2 className="size-3" aria-hidden /> {t('transfer.zoom')}
          </span>
        </button>
        <p className="text-center text-xs text-muted-foreground">{t('transfer.scanHint')}</p>
      </div>

      <Dialog open={zoomed} onOpenChange={setZoomed}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-5 sm:max-w-md">
          <DialogHeader className="text-center sm:text-center">
            <DialogTitle className="text-base">{title}</DialogTitle>
            <DialogDescription>{t('transfer.scanOtherPhone')}</DialogDescription>
          </DialogHeader>
          <div className="mx-auto w-full max-w-[min(100%,22rem)] rounded-2xl border-2 border-primary/15 bg-white p-3">
            <Image
              src={qrImageUrl}
              alt={t('transfer.qrAlt', { title, amount: formatVnd(amount) })}
              width={480}
              height={480}
              unoptimized
              className="aspect-square h-auto w-full object-contain"
            />
          </div>
          <div className="space-y-2">
            <CopyField label={t('transfer.amount')} value={formatVnd(amount)} copyValue={String(amount)} emphasis />
            <CopyField label={t('transfer.content')} value={transferContent} mono emphasis />
          </div>
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <Sun className="mt-px size-3.5 shrink-0 text-amber-500" aria-hidden />
            {t('transfer.brightness')}
          </p>
          {/* The image is served by qr.sepay.vn: a cross-origin `download` is ignored, so it opens for a long-press save. */}
          <a
            href={qrImageUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-border text-sm font-semibold text-foreground hover:bg-muted"
          >
            <ExternalLink className="size-4" aria-hidden /> {t('transfer.openImage')}
          </a>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The platform account the transfer goes to: the number to copy, the bank and the account holder. */
export function BankAccountFields({ payment }: { payment: BookingPayment }) {
  const { t } = useTranslation('booking');
  return (
    <>
      <CopyField label={t('transfer.accountNumber')} value={payment.accountNumber} mono />
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-lg bg-muted/60 px-3 py-2">
          <span className="block text-xs text-muted-foreground">{t('transfer.bank')}</span>
          <span className="block text-sm font-bold text-foreground">{payment.bankName}</span>
        </div>
        <div className="rounded-lg bg-muted/60 px-3 py-2">
          <span className="block text-xs text-muted-foreground">{t('transfer.accountName')}</span>
          <span className="block text-sm font-bold uppercase text-foreground">{payment.accountName}</span>
        </div>
      </div>
    </>
  );
}
