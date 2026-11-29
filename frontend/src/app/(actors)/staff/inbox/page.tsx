import { Suspense } from "react";
import { StaffInbox } from "@/features/staff/inbox/StaffInbox";

/** Unified Inbox (SRS 3.8.1): `?c=<id>` opens a conversation. */
export default function StaffInboxPage() {
  return (
    <Suspense>
      <StaffInbox />
    </Suspense>
  );
}
