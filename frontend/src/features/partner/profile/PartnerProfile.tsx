"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, ChevronRight, Plus, Star } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PortalProfile } from "@/features/account/PortalProfile";
import { PartnerTitle, StatusBadge, useConfirmDiscard, usePartnerActions, usePartnerHotel } from "../components";
import { hotelStatusLabels } from "../lib/labels";

/** `/partner/profile`: the signed-in partner's own account, with the hotels they own or work at beside it. */
export default function PartnerProfile() {
  const { showNotice } = usePartnerActions();

  return (
    <div className="space-y-6">
      <PartnerTitle
        title="Hồ sơ cá nhân"
        description="Thông tin tài khoản chủ cơ sở, ảnh đại diện, mật khẩu và các thiết bị đang đăng nhập."
      />
      <PortalProfile roleLabel="Chủ cơ sở" onNotice={showNotice} aside={<MyHotelsCard />} />
    </div>
  );
}

function MyHotelsCard() {
  const router = useRouter();
  const { hotels, hotel: selected, isLoading, selectHotel } = usePartnerHotel();
  const confirmDiscard = useConfirmDiscard();

  const open = (id: string) => {
    void confirmDiscard().then((proceed) => {
      if (!proceed) return;
      selectHotel(id);
      router.push("/partner/hotel");
    });
  };

  return (
    <Card className="gap-0 rounded-2xl p-0 shadow-card">
      <div className="flex items-center justify-between gap-2 border-b border-border px-5 py-4">
        <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
          <Building2 className="size-4 text-primary" aria-hidden />
          Khách sạn của bạn
        </h2>
        {hotels.length > 0 && <span className="text-xs text-muted-foreground">{hotels.length} cơ sở</span>}
      </div>

      {isLoading ? (
        <div className="space-y-3 p-5">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : hotels.length === 0 ? (
        <div className="space-y-3 p-5 text-sm text-muted-foreground">
          <p>Bạn chưa có khách sạn nào trên StayReco.</p>
          <Link href="/partner/verification" className="inline-flex min-h-10 items-center gap-1.5 font-semibold text-primary hover:underline">
            <Plus className="size-4" aria-hidden />
            Thêm khách sạn đầu tiên
          </Link>
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {hotels.map((item) => {
            const status = hotelStatusLabels[item.status];
            const isSelected = item.id === selected?.id;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => open(item.id)}
                  aria-label={`Mở ${item.name}`}
                  className="flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none"
                >
                  {item.coverImageUrl ? (
                    <Image
                      src={item.coverImageUrl}
                      alt=""
                      width={44}
                      height={44}
                      className="size-11 shrink-0 rounded-lg object-cover"
                    />
                  ) : (
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Building2 className="size-5" aria-hidden />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-semibold text-foreground">{item.name}</span>
                      {isSelected && <span className="shrink-0 text-xs font-semibold text-primary">· Đang chọn</span>}
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <span>{item.city}</span>
                      {item.starRating ? (
                        <span className="inline-flex items-center gap-0.5">
                          {item.starRating}
                          <Star className="size-3 fill-current text-amber-500" aria-label="sao" />
                        </span>
                      ) : null}
                      <span>{item.myRole === "OWNER" ? "Chủ sở hữu" : "Nhân viên"}</span>
                    </span>
                  </span>
                  <StatusBadge tone={status.tone} className="shrink-0">
                    {status.label}
                  </StatusBadge>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
