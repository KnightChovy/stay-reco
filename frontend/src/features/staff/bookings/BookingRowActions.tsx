"use client";

import Link from "next/link";
import { BedDouble, Copy, ExternalLink, LogOut, Receipt } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { BookingSummary } from "@stayreco/shared";
import { ActionMenu, type ActionMenuItem } from "@/components/common/ActionBar";
import { buttonVariants } from "@/components/ui/button";
import i18n from "@/i18n";
import { cn } from "@/lib/utils";

/** The one thing the front desk most likely does next with a booking (a calendar date `today`, "YYYY-MM-DD"). */
export function primaryStaffAction(booking: BookingSummary, today: string) {
  if (booking.status === "CONFIRMED" && booking.paymentStatus === "PAID" && booking.checkIn <= today && booking.checkOut > today) {
    return { label: i18n.t("staffOps:bookingActions.checkIn"), isDetail: false, href: `/staff/check-in?code=${encodeURIComponent(booking.code)}`, icon: BedDouble };
  }
  if (booking.status === "CHECKED_IN") {
    return { label: i18n.t("staffOps:bookingActions.checkOut"), isDetail: false, href: `/staff/check-out?code=${encodeURIComponent(booking.code)}`, icon: LogOut };
  }
  if (booking.paymentStatus === "REFUND_PENDING") {
    return { label: i18n.t("staffOps:bookingActions.refund"), isDetail: false, href: "/staff/refunds", icon: Receipt };
  }
  return { label: i18n.t("staffOps:bookingActions.detail"), isDetail: true, href: `/staff/bookings/${booking.id}`, icon: ExternalLink };
}

/** One primary link and a "⋯" menu with the rest. */
export function BookingRowActions({
  booking,
  today,
  onCopy,
  className,
}: {
  booking: BookingSummary;
  today: string;
  onCopy: (code: string) => void;
  className?: string;
}) {
  const { t } = useTranslation("staffOps");
  const primary = primaryStaffAction(booking, today);
  const detailHref = `/staff/bookings/${booking.id}`;
  const items: ActionMenuItem[] = [
    ...(primary.href !== detailHref ? [{ label: t("bookingActions.viewDetail"), icon: ExternalLink, href: detailHref }] : []),
    { label: t("bookingActions.copyCode"), icon: Copy, onSelect: () => onCopy(booking.code) },
  ];
  return (
    <div className={cn("flex items-center gap-1", className)}>
      <Link
        href={primary.href}
        className={cn(
          buttonVariants({ variant: primary.isDetail ? "outline" : "default" }),
          "h-10 gap-1.5 whitespace-nowrap px-3 text-xs font-semibold",
        )}
      >
        <primary.icon className="size-4" aria-hidden /> {primary.label}
      </Link>
      <ActionMenu variant="icon" label={t("bookingActions.more", { code: booking.code })} items={items} />
    </div>
  );
}
