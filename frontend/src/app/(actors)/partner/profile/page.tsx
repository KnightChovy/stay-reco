import type { Metadata } from "next";
import PartnerProfile from "@/features/partner/profile/PartnerProfile";

export const metadata: Metadata = { title: "Hồ sơ cá nhân" };

export default function Page() {
  return <PartnerProfile />;
}
