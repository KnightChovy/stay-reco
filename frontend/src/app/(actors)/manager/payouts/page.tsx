import type { Metadata } from "next";
import { Suspense } from "react";
import ManagerPayouts from "@/features/manager/payouts/ManagerPayouts";

export const metadata: Metadata = { title: "Rút tiền đối tác" };

export default function Page() {
  // ManagerPayouts seeds its search box from the header search (`?search=`, useSearchParams).
  return (
    <Suspense>
      <ManagerPayouts />
    </Suspense>
  );
}
