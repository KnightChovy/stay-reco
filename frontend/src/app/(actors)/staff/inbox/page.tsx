import { Suspense } from "react";
import type { Metadata } from "next";
import { StaffInbox } from "@/features/staff/inbox/StaffInbox";

export const metadata: Metadata = { title: "Hộp thư khách" };

/** The inbox reads `?tab=` and `?conversation=`, so it renders inside Suspense. */
export default function StaffInboxPage() {
  return (
    <Suspense>
      <StaffInbox />
    </Suspense>
  );
}
