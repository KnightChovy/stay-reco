"use client";

import { PortalProfile } from "@/features/account/PortalProfile";
import { ManagerTitle, useManagerActions } from "../components";

/** `/manager/profile`: the signed-in platform manager's own account. */
export default function ManagerProfile() {
  const { showNotice } = useManagerActions();

  return (
    <div className="space-y-6">
      <ManagerTitle
        title="Hồ sơ cá nhân"
        description="Thông tin tài khoản quản lý nền tảng, ảnh đại diện, mật khẩu và các thiết bị đang đăng nhập."
      />
      <PortalProfile roleLabel="Quản lý nền tảng" onNotice={showNotice} />
    </div>
  );
}
