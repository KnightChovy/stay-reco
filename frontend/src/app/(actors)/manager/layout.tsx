import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ManagerActionProvider } from "@/features/manager/components";
import { ManagerShell } from "@/features/manager/shell/ManagerShell";
// MGR-12: each manager page names itself in the browser tab ("Doanh thu nền tảng · StayReco Quản lý").
export const metadata: Metadata = {
  title: { template: "%s · StayReco Quản lý", default: "StayReco Quản lý" },
};

export default function ManagerLayout({ children }: { children: ReactNode }) {
  return (
    <div className="manager-role">
      <ManagerActionProvider>
        <ManagerShell>{children}</ManagerShell>
      </ManagerActionProvider>
    </div>
  );
}
