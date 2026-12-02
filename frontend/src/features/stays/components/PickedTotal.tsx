"use client";

import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useAuthStore } from "@/lib/auth-store";
import { useVoucherOptions, voucherSaving } from "@/features/account/api/rewards-queries";
import { autoDiscount, formatMoney, type AutoCampaign } from "../lib/format";
import { DiscountedPrice } from "./DiscountedPrice";

type Props = {
  hotelId: string;
  items: { roomTypeId: string; rooms: number }[];
  checkIn?: string;
  checkOut?: string;
  total: number;
  label: string;
  campaigns?: readonly AutoCampaign[];
};

/**
 * The total of the rooms picked on the hotel page. A signed-in customer sees it the way the booking page will take it
 * (docs/api/promotions.md): the hotel's promotion off the rooms, then their best voucher - StayReco's or the hotel's -
 * off what is left, every figure from the backend's quote. Anyone else sees the promotion alone.
 */
export function PickedTotal({ hotelId, items, checkIn, checkOut, total, label, campaigns }: Props) {
  const { t } = useTranslation("booking");
  const { t: ts } = useTranslation("stays");
  const isCustomer = useAuthStore((state) => state.user?.role === "customer");
  const itemsKey = JSON.stringify(items);
  const stay = useMemo(
    () => (isCustomer && items.length > 0 && checkIn && checkOut ? { items: JSON.parse(itemsKey) as Props["items"], checkIn, checkOut } : null),
    [isCustomer, itemsKey, checkIn, checkOut],
  );
  const { options } = useVoucherOptions(stay, hotelId);
  const best = options.reduce<(typeof options)[number] | undefined>(
    (top, option) => (voucherSaving(option) > (top ? voucherSaving(top) : 0) ? option : top),
    undefined,
  );
  const quote = best?.quote;

  if (!quote?.voucher) {
    const promotion = autoDiscount(total, campaigns);
    return (
      <>
        <p className="mt-3 flex items-baseline justify-between gap-3 border-t border-border pt-3">
          <span className="text-sm font-semibold">{label}</span>
          <DiscountedPrice before={total} discount={promotion} className="text-2xl" />
        </p>
        <p className="text-xs text-muted-foreground">{promotion > 0 ? ts("price.taxesIncluded") : ts("hotel.taxesDiscountLater")}</p>
      </>
    );
  }

  const final = quote.subtotal - (quote.promotion?.amount ?? 0) - quote.voucher.amount;
  return (
    <div className="mt-3 space-y-1.5 border-t border-border pt-3 text-sm">
      {quote.promotion && (
        <p className="flex items-baseline justify-between gap-3">
          <span className="min-w-0">
            {t("summary.hotelPromotion")}
            <span className="block truncate text-xs text-muted-foreground">{quote.promotion.name}</span>
          </span>
          <span className="shrink-0 font-semibold text-red-600">−{formatMoney(quote.promotion.amount)}</span>
        </p>
      )}
      <p className="flex items-baseline justify-between gap-3">
        <span className="min-w-0">
          {t("invoice.voucher")}
          <span className="block truncate text-xs text-muted-foreground">
            {quote.voucher.code ? t("invoice.discountCode", { name: quote.voucher.name, code: quote.voucher.code }) : quote.voucher.name}
          </span>
        </span>
        <span className="shrink-0 font-semibold text-red-600">−{formatMoney(quote.voucher.amount)}</span>
      </p>
      <p className="flex items-baseline justify-between gap-3 border-t border-dashed border-border pt-2">
        <span className="font-semibold">{label}</span>
        <DiscountedPrice before={quote.subtotal} discount={quote.subtotal - final} className="text-2xl" />
      </p>
      <p className="text-xs text-muted-foreground">{t("summary.taxIncluded")}</p>
    </div>
  );
}
