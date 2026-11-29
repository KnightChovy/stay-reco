import type { Metadata } from "next";
import ManagerCashflow from "@/features/manager/cashflow/ManagerCashflow";

export const metadata: Metadata = { title: "Dòng tiền & đối soát" };

export default function Page() {
  return <ManagerCashflow />;
}
