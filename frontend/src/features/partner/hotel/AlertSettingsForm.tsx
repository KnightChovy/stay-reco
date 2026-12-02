"use client";

import { useState, type FormEvent } from "react";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { getApiErrorMessage } from "@/lib/api-error";
import { useAlertSettings, useUpdateAlertSettings } from "@/features/staff/api/care-queries";
import {
  ErrorPanel,
  FormAlert,
  FormField,
  LoadingPanel,
  savedMessage,
  StickySaveBar,
  usePartnerActions,
  usePartnerHotel,
  useUnsavedChanges,
} from "../components";

const THRESHOLDS = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];

type AlertSettings = { ratingThreshold: number; open: number; inProgress: number };

/**
 * The owner's side of the alerts (SRS 3.8.5): the rating below which a new review raises an alert, and how many are
 * waiting. Staff with BOOKING or CUSTOMER_CARE take and close them.
 */
export function AlertSettingsForm({ hotelId }: { hotelId: string }) {
  const settings = useAlertSettings(hotelId);
  if (settings.isLoading) return <LoadingPanel rows={1} />;
  if (!settings.data) return <ErrorPanel error={settings.error} onRetry={() => void settings.refetch()} />;
  return <ThresholdForm hotelId={hotelId} settings={settings.data} />;
}

function ThresholdForm({ hotelId, settings }: { hotelId: string; settings: AlertSettings }) {
  const { canEdit } = usePartnerHotel();
  const { showNotice } = usePartnerActions();
  const update = useUpdateAlertSettings(hotelId);
  const [value, setValue] = useState(settings.ratingThreshold);
  const [error, setError] = useState<string>();
  const changes = canEdit && value !== settings.ratingThreshold ? 1 : 0;
  useUnsavedChanges(changes > 0, save);

  async function save() {
    setError(undefined);
    try {
      await update.mutateAsync(value);
      showNotice(savedMessage("ngưỡng cảnh báo"));
      return true;
    } catch (cause) {
      setError(getApiErrorMessage(cause, "Không lưu được ngưỡng cảnh báo."));
      return false;
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void save();
  }

  const waiting = settings.open + settings.inProgress;

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <p className="text-sm text-foreground">
        {waiting === 0 ? (
          "Hiện không có cảnh báo nào cần xử lý."
        ) : (
          <>
            Đang chờ xử lý: <strong>{settings.open}</strong> mới, <strong>{settings.inProgress}</strong> đang xử lý.
          </>
        )}
      </p>
      <FormField
        label="Cảnh báo khi đánh giá thấp hơn"
        hint="Các trường hợp khác cố định: một khách đặt từ 3 đơn trong 1 giờ, 3 đơn hết hạn không thanh toán trong 24 giờ, số dư ví âm."
      >
        <NativeSelect
          value={String(value)}
          disabled={!canEdit}
          onChange={(event) => setValue(Number(event.target.value))}
          className="w-40"
        >
          {THRESHOLDS.map((threshold) => (
            <NativeSelectOption key={threshold} value={String(threshold)}>
              {threshold.toLocaleString("vi-VN")} ★
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </FormField>
      <FormAlert message={error} />
      <StickySaveBar
        changes={changes}
        pending={update.isPending}
        onDiscard={() => {
          setValue(settings.ratingThreshold);
          setError(undefined);
        }}
        submitLabel="Lưu ngưỡng"
      />
    </form>
  );
}
