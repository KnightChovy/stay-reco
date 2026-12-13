import type { ReactNode } from "react";
import { NoticeProvider } from "@/components/common/NoticeProvider";
import { StaffHotelProvider } from "@/features/staff/components/StaffHotelProvider";
import { StaffShell } from "@/features/staff/staff-shell";

export default function StaffLayout({ children }: { children: ReactNode }) {
  return (
    <NoticeProvider>
      <StaffHotelProvider>
        <StaffShell>{children}</StaffShell>
      </StaffHotelProvider>
    </NoticeProvider>
  );
}
