import type { Metadata } from "next";
import { Suspense } from "react";
import ManagerVerifications from "@/features/manager/verifications/ManagerVerifications";

export const metadata: Metadata = { title: "Xác minh đối tác" };

export default function Page() {
  // ManagerVerifications reads the header search (`?search=`) from useSearchParams.
  return (
    <Suspense>
      <ManagerVerifications />
    </Suspense>
  );
}
