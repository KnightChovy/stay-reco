'use client';

import { Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import type { BookingPayment } from '@stayreco/shared';
import { formatMoney } from '@/features/stays/lib/format';
import { CopyField } from './CopyField';
import { BankAccountFields, VietQr } from './TransferParts';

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
  const topUp = payment.walletTopUp;

  return (
    <section aria-labelledby="transfer-title" className="space-y-5 rounded-xl border border-border bg-card p-5 shadow-xs sm:p-6">
      <div>
        {topUp && <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Cách 1 · Không dùng ví</p>}
        <h2 id="transfer-title" className="text-lg font-bold text-foreground">
          {topUp ? <>Chuyển toàn bộ {formatMoney(payment.amount)} qua VietQR</> : 'Chuyển khoản qua VietQR'}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Mở ứng dụng ngân hàng, quét mã. Số tiền và nội dung đã điền sẵn, đừng sửa.
        </p>
      </div>

      <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
        <VietQr
          qrImageUrl={payment.qrImageUrl}
          amount={payment.amount}
          transferContent={payment.transferContent}
          title={`Mã VietQR · ${bookingCode}`}
        />

        <div className="w-full min-w-0 space-y-2">
          <CopyField
            label="Số tiền"
            value={formatMoney(payment.amount)}
            copyValue={String(payment.amount)}
            emphasis
          />
          <CopyField label="Nội dung chuyển khoản" value={payment.transferContent} mono emphasis />
          <BankAccountFields payment={payment} />
        </div>
      </div>

      <p className="flex items-start gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>
          Chuyển đúng <strong>{formatMoney(payment.amount)}</strong> với nội dung <strong>{payment.transferContent}</strong>.
          Sai số tiền hoặc nội dung thì hệ thống không tự xác nhận được.
          {topUp && (
            <>
              {' '}
              Muốn dùng <strong>{formatMoney(topUp.walletBalance)}</strong> trong ví thì chỉ cần chuyển{' '}
              <strong>{formatMoney(topUp.amount)}</strong> theo cách 2 bên dưới.
            </>
          )}
        </span>
      </p>

      <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="size-4 shrink-0 animate-spin text-primary motion-reduce:animate-none" aria-hidden />
          Đang chờ xác nhận chuyển khoản… trang tự chuyển khi nhận được tiền.
        </p>
        <button
          type="button"
          onClick={onCheckNow}
          className="flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-primary hover:bg-muted"
        >
          <RefreshCw className={checking ? 'size-4 animate-spin' : 'size-4'} aria-hidden /> Kiểm tra ngay
        </button>
      </div>
    </section>
  );
}
