"use client";

import { Suspense } from "react";
import { InboxScreen } from "@/features/inbox/InboxScreen";
import { useStaffHotel } from "@/features/staff/components/StaffHotelProvider";
import { hotelInbox } from "@/services/care.service";

/** The hotel's Unified Inbox (SRS 3.8.1): chats about bookings at the hotel. `?c=<id>` opens one. */
export default function StaffInboxPage() {
  const { hotel } = useStaffHotel();
  return (
    <Suspense>
      <InboxScreen base={hotel ? hotelInbox(hotel.summary.id) : undefined} kind="HOTEL" path="/staff/inbox" />
    </Suspense>
  );
}
