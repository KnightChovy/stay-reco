import type { Metadata } from "next";
import ManagerProfile from "@/features/manager/profile/ManagerProfile";

export const metadata: Metadata = { title: "Hồ sơ cá nhân" };

export default function Page() {
  return <ManagerProfile />;
}
