import type { Metadata } from "next";
import { Suspense } from "react";
import ManagerTransactions from "@/features/manager/transactions/ManagerTransactions";

export const metadata: Metadata = { title: "Hoa hồng nền tảng" };

export default function Page() {
  // ManagerTransactions seeds its search box from the header search (`?search=`, useSearchParams).
  return (
    <Suspense>
      <ManagerTransactions />
    </Suspense>
  );
}
