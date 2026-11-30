'use client';

import { useState } from 'react';
import Image from 'next/image';
import { ExternalLink, Maximize2, Sun } from 'lucide-react';
import type { BookingPayment } from '@stayreco/shared';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatMoney } from '@/features/stays/lib/format';
import { CopyField } from './CopyField';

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
  const [zoomed, setZoomed] = useState(false);

  return (
    <>
      <div className="flex shrink-0 flex-col items-center gap-2">
        <button
          type="button"
          onClick={() => setZoomed(true)}
          className="group relative rounded-xl border border-border bg-white p-2 transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          aria-label={`Phóng to ${title}`}
        >
          <Image src={qrImageUrl} alt="" width={224} height={224} unoptimized className="size-56 object-contain" />
          <span className="absolute right-2 bottom-2 flex items-center gap-1 rounded-md bg-primary/90 px-1.5 py-1 text-xs font-semibold text-primary-foreground">
            <Maximize2 className="size-3" aria-hidden /> Phóng to
          </span>
        </button>
        <p className="text-center text-xs text-muted-foreground">Quét bằng app ngân hàng hoặc ví điện tử</p>
      </div>

      <Dialog open={zoomed} onOpenChange={setZoomed}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-5 sm:max-w-md">
          <DialogHeader className="text-center sm:text-center">
            <DialogTitle className="text-base">{title}</DialogTitle>
            <DialogDescription>Quét bằng ứng dụng ngân hàng trên điện thoại khác.</DialogDescription>
          </DialogHeader>
          <div className="mx-auto w-full max-w-[min(100%,22rem)] rounded-2xl border-2 border-primary/15 bg-white p-3">
            <Image
              src={qrImageUrl}
              alt={`${title}: chuyển ${formatMoney(amount)}`}
              width={480}
              height={480}
              unoptimized
              className="aspect-square h-auto w-full object-contain"
            />
          </div>
          <div className="space-y-2">
            <CopyField label="Số tiền" value={formatMoney(amount)} copyValue={String(amount)} emphasis />
            <CopyField label="Nội dung chuyển khoản" value={transferContent} mono emphasis />
          </div>
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <Sun className="mt-px size-3.5 shrink-0 text-amber-500" aria-hidden />
            Tăng độ sáng màn hình để quét nhanh hơn.
          </p>
          {/* The image is served by qr.sepay.vn: a cross-origin `download` is ignored, so it opens for a long-press save. */}
          <a
            href={qrImageUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-border text-sm font-semibold text-foreground hover:bg-muted"
          >
            <ExternalLink className="size-4" aria-hidden /> Mở ảnh mã QR để lưu
          </a>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The platform account the transfer goes to: the number to copy, the bank and the account holder. */
export function BankAccountFields({ payment }: { payment: BookingPayment }) {
  return (
    <>
      <CopyField label="Số tài khoản" value={payment.accountNumber} mono />
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-lg bg-muted/60 px-3 py-2">
          <span className="block text-xs text-muted-foreground">Ngân hàng</span>
          <span className="block text-sm font-bold text-foreground">{payment.bankName}</span>
        </div>
        <div className="rounded-lg bg-muted/60 px-3 py-2">
          <span className="block text-xs text-muted-foreground">Chủ tài khoản</span>
          <span className="block text-sm font-bold uppercase text-foreground">{payment.accountName}</span>
        </div>
      </div>
    </>
  );
}
