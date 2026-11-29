import type { Metadata } from "next";
import { Suspense } from "react";
import ManagerCompliance from "@/features/manager/compliance/ManagerCompliance";

export const metadata: Metadata = { title: "Tuân thủ & chất lượng" };

export default function Page() {
  return (
    <Suspense>
      <ManagerCompliance />
    </Suspense>
  );
}
