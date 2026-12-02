import type { Metadata } from "next";
import { Suspense } from "react";
import ManagerTransactions from "@/features/manager/transactions/ManagerTransactions";

export const metadata: Metadata = { title: "Hoa hồng & đối soát" };

export default function Page() {
  // ManagerTransactions reads its tab (`?view=`) and seeds its search box from the header search (`?search=`).
  return (
    <Suspense>
      <ManagerTransactions />
    </Suspense>
  );
}
