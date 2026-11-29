import type { Metadata } from "next";
import { Suspense } from "react";
import ManagerPartners from "@/features/manager/partners/ManagerPartners";

export const metadata: Metadata = { title: "Đối tác khách sạn" };

export default function Page() {
  // ManagerPartners seeds its search box from the header search (`?search=`, useSearchParams).
  return (
    <Suspense>
      <ManagerPartners />
    </Suspense>
  );
}
