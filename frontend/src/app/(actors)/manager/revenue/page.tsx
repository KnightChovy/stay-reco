import type { Metadata } from "next";
import { Suspense } from "react";
import ManagerRevenue from "@/features/manager/revenue/ManagerRevenue";

export const metadata: Metadata = { title: "Doanh thu nền tảng" };

export default function Page() {
  // ManagerRevenue seeds the hotel table's search from the header search (`?search=`, useSearchParams).
  return (
    <Suspense>
      <ManagerRevenue />
    </Suspense>
  );
}
