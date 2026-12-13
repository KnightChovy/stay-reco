"use client";

import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarRange } from "lucide-react";
import {
  STAY_LIMIT_KEYS,
  updateBookingLimitsSchema,
  type AdminBookingLimits as Limits,
  type StayLimitKey,
} from "@stayreco/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorPanel, FormAlert, FormField, LoadingPanel } from "@/features/partner/components";
import { staysKeys } from "@/features/stays/api/stays-queries";
import { getApiErrorMessage, getApiFieldErrors, validateWith, type FieldErrors } from "@/lib/api-error";
import { updateBookingLimits } from "@/services/admin.service";
import { PageTitle, Panel } from "../admin-primitives";
import { useAdminBookingLimits, useAdminMutation } from "../api/admin-queries";
import { formatDateTime } from "../lib/labels";

const fields: Record<StayLimitKey, { label: string; unit: string }> = {
  maxNights: { label: "Số đêm tối đa", unit: "đêm" },
  maxRooms: { label: "Số phòng tối đa một đơn", unit: "phòng" },
  maxItems: { label: "Số loại phòng tối đa một đơn", unit: "loại phòng" },
  maxGuests: { label: "Số khách tối đa", unit: "khách" },
};

type Draft = Record<StayLimitKey, string>;
const draftOf = (limits: Limits): Draft =>
  Object.fromEntries(STAY_LIMIT_KEYS.map((key) => [key, String(limits[key])])) as Draft;

/** `GET`/`PUT /admin/booking-limits`: the most nights, rooms, room types and guests one booking may have. */
export default function AdminBookingLimits() {
  const limits = useAdminBookingLimits();
  // Kept here: the form starts again once saved, and the notice must outlive it.
  const [notice, setNotice] = useState<string | null>(null);
  return (
    <div className="space-y-6">
      <PageTitle
        eyebrow="Đặt phòng • Giới hạn"
        title="Giới hạn đặt phòng"
        description="Số đêm, số phòng, số loại phòng và số khách tối đa của một đơn. Áp dụng trên mọi máy chủ trong vòng 15 giây, cho lượt tìm kiếm và đơn mới; đơn đã đặt giữ nguyên."
      />
      {limits.error ? (
        <ErrorPanel error={limits.error} onRetry={() => void limits.refetch()} />
      ) : !limits.data ? (
        <LoadingPanel />
      ) : (
        // A new `updatedAt` (saved here or by another admin) starts the form again from the stored limits.
        <LimitsForm key={limits.data.updatedAt ?? "defaults"} limits={limits.data} notice={notice} onNotice={setNotice} />
      )}
    </div>
  );
}

function LimitsForm({
  limits,
  notice,
  onNotice: setNotice,
}: {
  limits: Limits;
  notice: string | null;
  onNotice: (notice: string | null) => void;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Draft>(() => draftOf(limits));
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const save = useAdminMutation(updateBookingLimits);
  const dirty = JSON.stringify(draft) !== JSON.stringify(draftOf(limits));

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!dirty || save.isPending) return;
    setNotice(null);
    const values = Object.fromEntries(STAY_LIMIT_KEYS.map((key) => [key, Number(draft[key])]));
    const parsed = validateWith(updateBookingLimitsSchema, values);
    if (parsed.errors) {
      setFieldErrors(parsed.errors);
      return;
    }
    save.mutate(parsed.data, {
      onSuccess: () => {
        setFieldErrors({});
        setNotice("Đã lưu giới hạn đặt phòng. Các máy chủ áp dụng trong vòng 15 giây.");
        // This browser's pickers read the public limits: let them follow at once.
        void queryClient.invalidateQueries({ queryKey: staysKeys.bookingLimits });
      },
      onError: (error) => setFieldErrors(getApiFieldErrors(error)),
    });
  };

  return (
    <Panel className="gap-5 p-6">
      <div className="flex flex-wrap items-start gap-3">
        <CalendarRange className="mt-1 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold">Giới hạn của một đơn đặt phòng</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {limits.updatedAt ? `Sửa lần cuối lúc ${formatDateTime(limits.updatedAt)}` : "Đang dùng giá trị mặc định"}
          </p>
        </div>
      </div>
      <form className="grid gap-5" onSubmit={handleSubmit} noValidate>
        <div className="grid gap-4 md:grid-cols-2">
          {STAY_LIMIT_KEYS.map((key) => (
            <FormField
              key={key}
              label={fields[key].label}
              required
              error={fieldErrors[key]}
              hint={`Từ 1 đến ${limits.ceilings[key]} ${fields[key].unit}. Mặc định ${limits.defaults[key]}.`}
            >
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={limits.ceilings[key]}
                step={1}
                value={draft[key]}
                aria-invalid={!!fieldErrors[key]}
                onChange={(e) => {
                  setDraft((d) => ({ ...d, [key]: e.target.value }));
                  setFieldErrors((prev) => {
                    const next = { ...prev };
                    delete next[key];
                    return next;
                  });
                }}
                className="h-10 max-w-xs"
              />
            </FormField>
          ))}
        </div>
        <p className="text-sm text-muted-foreground">
          Mỗi loại phòng cần ít nhất một phòng và mỗi phòng ít nhất một khách, nên số loại phòng không vượt số phòng và
          số phòng không vượt số khách.
        </p>
        <FormAlert message={save.error ? getApiErrorMessage(save.error) : undefined} />
        {notice && <output className="text-sm text-success">{notice}</output>}
        <div>
          <Button type="submit" disabled={!dirty || save.isPending}>
            {save.isPending ? "Đang lưu…" : "Lưu giới hạn"}
          </Button>
        </div>
      </form>
    </Panel>
  );
}
