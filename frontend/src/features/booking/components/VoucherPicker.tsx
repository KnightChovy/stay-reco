"use client";

import { Check, Clock, Loader2, Percent, Sparkles, TicketX } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { getApiErrorMessage } from "@/lib/api-error";
import { formatDateTime, formatMoney } from "@/features/stays/lib/format";
import { describeVoucherDiscount } from "@/features/account/lib/rewards-labels";
import { voucherSaving, type VoucherOption } from "@/features/account/api/rewards-queries";

type Props = {
  options: VoucherOption[];
  isLoading: boolean;
  /** The code in use; undefined when the customer chose not to use one. */
  selectedCode: string | undefined;
  /** The code that saves the most, marked "Tốt nhất". */
  bestCode: string | undefined;
  onSelect: (code: string | undefined) => void;
  disabled?: boolean;
};

/**
 * The customer's usable vouchers for this stay, like a marketplace checkout: each shows what it would save (priced by
 * the backend), the best one is marked and pre-selected by the page, and "Không dùng voucher" is always available.
 */
export function VoucherPicker({ options, isLoading, selectedCode, bestCode, onSelect, disabled }: Props) {
  const { t } = useTranslation("booking");
  if (isLoading && options.length === 0) {
    return (
      <div className="flex items-center gap-2 rounded-lg bg-muted p-3 text-xs text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> {t("voucherPicker.loading")}
      </div>
    );
  }

  if (options.length === 0) {
    return (
      <p className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">
        {t("voucherPicker.empty")}
      </p>
    );
  }

  // Sorted by saving only once every code is priced, so cards do not jump around while quotes arrive.
  const sorted = isLoading ? options : [...options].sort((a, b) => voucherSaving(b) - voucherSaving(a));

  return (
    <div className="space-y-2" role="radiogroup" aria-label={t("voucherPicker.aria")}>
      {sorted.map((option) => {
        const { voucher } = option;
        const saving = voucherSaving(option);
        const refused = !!option.error;
        // A code the hotel's own campaign beats would not be spent: selectable, but it saves nothing extra.
        const usable = !refused && !option.isLoading;
        const selected = selectedCode?.toUpperCase() === voucher.code.toUpperCase();
        const best = !!bestCode && bestCode === voucher.code && saving > 0;

        return (
          <button
            key={voucher.id}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled || !usable}
            onClick={() => onSelect(voucher.code)}
            className={cn(
              "flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-all",
              selected
                ? "border-primary bg-primary/5 shadow-xs"
                : "border-border bg-white hover:border-primary/50",
              !usable && "cursor-not-allowed opacity-60 hover:border-border",
            )}
          >
            <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
              <Percent className="size-5" />
            </span>
            <span className="min-w-0 flex-1 space-y-0.5">
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="truncate text-sm font-bold text-foreground">{voucher.promotionName}</span>
                {best && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-amber-500 px-1.5 py-0.5 text-xs font-bold text-white">
                    <Sparkles className="size-3" /> {t("voucherPicker.best")}
                  </span>
                )}
              </span>
              <span className="block text-xs text-muted-foreground">
                {describeVoucherDiscount(voucher)}
                {voucher.minBookingAmount != null && t("voucherPicker.minAmount", { amount: formatMoney(voucher.minBookingAmount) })}
              </span>
              <span className="flex flex-wrap items-center gap-x-2 text-xs">
                <span className="font-mono text-muted-foreground">{voucher.code}</span>
                {voucher.expiresAt && (
                  <span className="flex items-center gap-0.5 text-muted-foreground">
                    <Clock className="size-3" /> {t("voucherPicker.expires", { date: formatDateTime(voucher.expiresAt) })}
                  </span>
                )}
              </span>
              {option.isLoading ? (
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Loader2 className="size-3 animate-spin" /> {t("voucherPicker.pricing")}
                </span>
              ) : refused ? (
                <span className="block text-xs font-semibold text-red-600">
                  {getApiErrorMessage(option.error, t("voucherPicker.refused"))}
                </span>
              ) : saving > 0 ? (
                <span className="block text-xs font-semibold text-emerald-700">{t("voucherPicker.saving", { amount: formatMoney(saving) })}</span>
              ) : (
                <span className="block text-xs text-muted-foreground">
                  {t("voucherPicker.hotelBetter")}
                </span>
              )}
            </span>
            <span
              className={cn(
                "flex size-5 shrink-0 items-center justify-center rounded-full border-2",
                selected ? "border-primary bg-primary text-primary-foreground" : "border-input",
              )}
              aria-hidden
            >
              {selected && <Check className="size-3" />}
            </span>
          </button>
        );
      })}

      <button
        type="button"
        role="radio"
        aria-checked={!selectedCode}
        disabled={disabled}
        onClick={() => onSelect(undefined)}
        className={cn(
          "flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-all",
          !selectedCode ? "border-primary bg-primary/5" : "border-border bg-white hover:border-primary/40",
        )}
      >
        <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          <TicketX className="size-5" />
        </span>
        <span className="flex-1">
          <span className="block text-sm font-semibold text-foreground">{t("voucherPicker.none")}</span>
          <span className="block text-xs text-muted-foreground">{t("voucherPicker.noneHint")}</span>
        </span>
        <span
          className={cn(
            "flex size-5 shrink-0 items-center justify-center rounded-full border-2",
            !selectedCode ? "border-primary bg-primary text-primary-foreground" : "border-input",
          )}
          aria-hidden
        >
          {!selectedCode && <Check className="size-3" />}
        </span>
      </button>
    </div>
  );
}
