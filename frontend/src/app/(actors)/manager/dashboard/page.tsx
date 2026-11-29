import type { Metadata } from "next";
import ManagerDashboard from "@/features/manager/dashboard/ManagerDashboard";

export const metadata: Metadata = { title: "Tổng quan điều hành" };

export default function Page() {
  return <ManagerDashboard />;
}
