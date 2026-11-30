"use client";

import { useState } from "react";
import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { getApiErrorMessage } from "@/lib/api-error";
import { useAlertSettings, useUpdateAlertSettings } from "@/features/staff/api/care-queries";
import { ErrorPanel, FormAlert, LoadingPanel, usePartnerHotel } from "../components";

const THRESHOLDS = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];

/**
 * The owner's side of the alerts (SRS 3.8.5): the rating below which a new review raises an alert, and how many are
 * waiting. Staff with BOOKING or CUSTOMER_CARE take and close them in the staff portal.
 */
export function AlertSettingsForm({ hotelId }: { hotelId: string }) {
  const { canEdit } = usePartnerHotel();
  const settings = useAlertSettings(hotelId);
  const update = useUpdateAlertSettings(hotelId);
  const [value, setValue] = useState<number | null>(null);
  const [error, setError] = useState<string>();
  if (settings.isLoading) return <LoadingPanel />;
  if (!settings.data) return <ErrorPanel error={settings.error} onRetry={() => void settings.refetch()} />;
  const current = value ?? settings.data.ratingThreshold;

  return (
    <div className="max-w-2xl space-y-5 rounded-xl border border-border bg-card p-5">
      <div className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
        <div className="space-y-1 text-sm">
          <p className="font-semibold">Cảnh báo bất thường</p>
          <p className="text-muted-foreground">
            Hệ thống tự kiểm tra sau mỗi đơn đặt, mỗi lần giữ phòng hết hạn, mỗi đánh giá và mỗi lần hoàn tiền khiếu nại. Bạn và
            nhân viên có quyền Đặt phòng hoặc Chăm sóc khách hàng nhận thông báo; nhân viên xử lý trong mục &quot;Thông báo &
            cảnh báo&quot; của cổng nhân viên.
          </p>
          <p>
            Đang chờ xử lý: <strong>{settings.data.open}</strong> mới, <strong>{settings.data.inProgress}</strong> đang xử lý.
          </p>
        </div>
      </div>
      <label className="grid gap-1 text-sm">
        <span className="font-semibold">Cảnh báo khi đánh giá thấp hơn</span>
        <NativeSelect
          value={String(current)}
          disabled={!canEdit}
          onChange={(e) => setValue(Number(e.target.value))}
          className="w-40"
        >
          {THRESHOLDS.map((t) => (
            <NativeSelectOption key={t} value={String(t)}>
              {t.toLocaleString("vi-VN")} ★
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <span className="text-xs text-muted-foreground">
          Các trường hợp khác cố định: một khách đặt từ 3 đơn trong 1 giờ, để 3 đơn hết hạn không thanh toán trong 24 giờ, số dư
          ví âm.
        </span>
      </label>
      <FormAlert message={error} />
      {canEdit && (
        <Button
          className="h-10"
          disabled={value === null || value === settings.data.ratingThreshold || update.isPending}
          onClick={() => {
            setError(undefined);
            update.mutate(current, {
              onSuccess: () => setValue(null),
              onError: (e) => setError(getApiErrorMessage(e, "Không lưu được ngưỡng cảnh báo.")),
            });
          }}
        >
          Lưu ngưỡng
        </Button>
      )}
    </div>
  );
}
