import { Suspense } from "react";
import { InboxScreen } from "@/features/inbox/InboxScreen";
import { PLATFORM_INBOX } from "@/services/care.service";

/** StayReco's support inbox: the assistant chats customers handed to the platform. `?c=<id>` opens one. */
export default function ManagerInboxPage() {
  return (
    <Suspense>
      <InboxScreen base={PLATFORM_INBOX} kind="PLATFORM" path="/manager/inbox" />
    </Suspense>
  );
}
