import { cn } from "@/lib/utils";
import { discountLabel, formatMoney } from "../lib/format";

/** A price with the automatic discount shown like on the hotel cards: old price struck through, "-10%" in red, new price bold red. */
export function DiscountedPrice({ before, discount, className }: { before: number; discount: number; className?: string }) {
  if (discount <= 0) return <span className={cn("font-bold text-primary", className)}>{formatMoney(before)}</span>;
  return (
    <span className="inline-flex flex-col items-end">
      <span className="flex items-center gap-1.5 text-xs">
        <span className="text-muted-foreground line-through">{formatMoney(before)}</span>
        <span className="text-[11px] font-semibold text-red-600">{discountLabel(discount, before)}</span>
      </span>
      <span className={cn("font-bold text-red-600", className)}>{formatMoney(before - discount)}</span>
    </span>
  );
}
