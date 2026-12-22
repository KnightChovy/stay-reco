"use client";

import { useState, type FormEvent } from "react";
import { CalendarCheck, CalendarX2, Save, SlidersHorizontal } from "lucide-react";
import { PRICING_LIMITS, updateAvailabilitySchema, type AvailabilityDay, type RoomType } from "@stayreco/shared";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import {
  getApiErrorCode,
  getApiErrorDetails,
  getApiErrorMessage,
  getApiFieldErrors,
  validateWith,
  type FieldErrors,
} from "@/lib/api-error";
import { cn } from "@/lib/utils";
import * as partnerService from "@/services/partner.service";
import { partnerKeys, useAvailability, usePartnerMutation } from "../api/partner-queries";
import { DateInput, FormAlert, FormField, SubmitButton, toOptionalNumber } from "../components";
import { dateRange } from "../lib/dates";
import { formatDate } from "../lib/labels";

/** open: sell every free room; stop: no new bookings; limit: sell at most `limit` rooms a day. */
export type AvailabilityMode = "open" | "stop" | "limit";
export type AvailabilityDraft = { roomTypeId: string; from: string; to: string; mode: AvailabilityMode };

const modes: { value: AvailabilityMode; icon: typeof CalendarCheck; title: string; description: string }[] = [
  {
    value: "open",
    icon: CalendarCheck,
    title: "Bán tất cả phòng còn trống",
    description: "Khách đặt được mọi phòng chưa có người đặt.",
  },
  {
    value: "stop",
    icon: CalendarX2,
    title: "Ngừng nhận khách",
    description: "Khách không đặt được những ngày này, ví dụ khi sửa chữa hay nghỉ lễ.",
  },
  {
    value: "limit",
    icon: SlidersHorizontal,
    title: "Chỉ bán một số phòng",
    description: "Giữ lại vài phòng, chỉ cho khách đặt tối đa số phòng bạn chọn mỗi ngày.",
  },
];

/** "2026-11-21: at most 3 rooms can be on sale" (one `details` entry per day) → a Vietnamese line. */
function describeShortDay(message: string) {
  const match = message.match(/^(\d{4}-\d{2}-\d{2}): at most (\d+) rooms? can be on sale$/);
  return match ? `${formatDate(match[1])}: chỉ còn ${match[2]} phòng chưa có khách đặt` : message;
}

/** Rooms that can be sold that day: those not booked or held (closed ones can be reopened). */
const sellable = (day: AvailabilityDay) => day.onSale + day.closed;

/**
 * The backend keeps one `onSale` for a whole range, but how many rooms can be sold differs per day (bookings), so a
 * range is sent as runs of consecutive days that need the same number.
 */
function toRuns(days: AvailabilityDay[], target: (day: AvailabilityDay) => number) {
  const runs: { from: string; to: string; onSale: number }[] = [];
  for (const day of days) {
    const onSale = target(day);
    const last = runs.at(-1);
    if (last && last.onSale === onSale) last.to = day.date;
    else runs.push({ from: day.date, to: day.date, onSale });
  }
  return runs;
}

export function AvailabilityDialog({
  draft,
  onOpenChange,
  hotelId,
  roomTypes,
}: {
  /** Opens the dialog pre-filled with this range; closed when undefined. */
  draft: AvailabilityDraft | undefined;
  onOpenChange: (open: boolean) => void;
  hotelId: string;
  roomTypes: RoomType[];
}) {
  return (
    <Dialog open={!!draft} onOpenChange={onOpenChange}>
      <DialogContent fixedHeader className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Mở / ngừng bán phòng</DialogTitle>
          <DialogDescription>
            Chọn ngày và cách bán. Khách đã đặt phòng không bị ảnh hưởng.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {draft && (
            <AvailabilityForm
              key={`${draft.roomTypeId}-${draft.from}-${draft.to}`}
              draft={draft}
              hotelId={hotelId}
              roomTypes={roomTypes}
              onSaved={() => onOpenChange(false)}
            />
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

function AvailabilityForm({
  draft,
  hotelId,
  roomTypes,
  onSaved,
}: {
  draft: AvailabilityDraft;
  hotelId: string;
  roomTypes: RoomType[];
  onSaved: () => void;
}) {
  const [roomTypeId, setRoomTypeId] = useState(draft.roomTypeId);
  const [from, setFrom] = useState(draft.from);
  const [to, setTo] = useState(draft.to);
  const [mode, setMode] = useState<AvailabilityMode>(draft.mode);
  const [limit, setLimit] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string>();
  const [shortDays, setShortDays] = useState<string[]>([]);

  const roomType = roomTypes.find((type) => type.id === roomTypeId);
  const rangeOk =
    !!from && !!to && from <= to && dateRange(from, to).length <= PRICING_LIMITS.availabilityMaxDays;
  // What each day of the range holds now, to work out the numbers to send and to say what will happen.
  const availability = useAvailability(rangeOk ? hotelId : undefined, from, to);
  const days = rangeOk
    ? (availability.data ?? []).filter((day) => day.roomTypeId === roomTypeId && day.date >= from && day.date <= to)
    : [];
  const daysReady = rangeOk && !availability.isFetching && days.length === dateRange(from, to).length;
  const maxSellable = days.length ? Math.max(...days.map(sellable)) : roomType?.roomCount ?? 0;
  const minSellable = days.length ? Math.min(...days.map(sellable)) : 0;
  const nights = rangeOk ? dateRange(from, to).length : 0;

  const mutation = usePartnerMutation(
    async (runs: { from: string; to: string; onSale: number }[]) => {
      for (const run of runs) await partnerService.updateAvailability(hotelId, { roomTypeId, ...run });
      return runs;
    },
    {
      invalidate: () => [partnerKeys.availabilityOf(hotelId)],
      successMessage:
        mode === "stop"
          ? "Đã ngừng bán những ngày đã chọn."
          : mode === "open"
            ? "Đã mở bán tất cả phòng còn trống."
            : `Đã giới hạn tối đa ${limit} phòng mỗi ngày.`,
      errorNotice: false,
      onSuccess: onSaved,
    },
  );

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(undefined);
    setShortDays([]);
    const limitValue = toOptionalNumber(limit);
    // The shared schema checks the room type and the dates; the number is checked below, per mode.
    const result = validateWith(updateAvailabilitySchema, { roomTypeId, from, to, onSale: 0 });
    const fieldErrors: FieldErrors = { ...(result.errors ?? {}) };
    if (mode === "limit" && (limitValue === undefined || !Number.isInteger(limitValue) || limitValue < 1)) {
      fieldErrors.onSale = "Nhập số phòng, từ 1 trở lên.";
    }
    if (Object.keys(fieldErrors).length) {
      setErrors(fieldErrors);
      return;
    }
    setErrors({});
    if (!daysReady) return;
    const runs =
      mode === "stop"
        ? [{ from, to, onSale: 0 }]
        : toRuns(days, (day) => (mode === "open" ? sellable(day) : Math.min(limitValue ?? 0, sellable(day))));
    mutation.mutate(runs, {
      onError: (error) => {
        setFormError(getApiErrorMessage(error));
        if (getApiErrorCode(error) === "AVAILABILITY_BELOW_BOOKED") {
          setShortDays(getApiErrorDetails(error).map((detail) => describeShortDay(detail.message)));
        } else {
          setErrors(getApiFieldErrors(error));
        }
      },
    });
  }

  const range = from === to ? formatDate(from) : `${formatDate(from)} – ${formatDate(to)}`;
  const limitValue = toOptionalNumber(limit);
  const perDay = nights > 1 ? " mỗi ngày" : "";
  const outcome =
    mode === "stop"
      ? "khách sẽ không đặt được phòng."
      : mode === "open"
        ? minSellable === maxSellable
          ? `khách đặt được ${maxSellable} phòng${perDay}.`
          : `khách đặt được từ ${minSellable} đến ${maxSellable} phòng${perDay} (tuỳ ngày đã có khách đặt).`
        : limitValue && limitValue > 0
          ? `khách đặt được tối đa ${Math.min(limitValue, maxSellable)} phòng${perDay}${
              limitValue > minSellable ? "; ngày nào còn ít phòng hơn thì bán hết số còn lại" : ""
            }.`
          : null;

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <FormField
        label="Loại phòng"
        required
        error={errors.roomTypeId}
        hint={roomType ? `Loại phòng này có ${roomType.roomCount} phòng.` : undefined}
      >
        <NativeSelect value={roomTypeId} onChange={(event) => setRoomTypeId(event.target.value)} className="w-full">
          {roomTypes.map((type) => (
            <NativeSelectOption key={type.id} value={type.id}>
              {type.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Từ ngày" required error={errors.from}>
          <DateInput value={from} onChange={setFrom} invalid={!!errors.from} />
        </FormField>
        <FormField
          label="Đến ngày"
          required
          error={errors.to}
          hint={`Tính cả ngày này, tối đa ${PRICING_LIMITS.availabilityMaxDays} ngày.`}
        >
          <DateInput value={to} min={from || undefined} onChange={setTo} invalid={!!errors.to} />
        </FormField>
      </div>

      <fieldset>
        <legend className="mb-2 text-xs font-semibold">Bạn muốn làm gì?</legend>
        <div className="grid gap-2">
          {modes.map(({ value, icon: Icon, title, description }) => (
            <label
              key={value}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors",
                mode === value ? "border-primary/60 bg-primary/5 ring-1 ring-primary/30" : "hover:bg-muted",
              )}
            >
              <input
                type="radio"
                name="availability-mode"
                value={value}
                checked={mode === value}
                onChange={() => setMode(value)}
                className="sr-only"
              />
              <Icon
                className={cn("mt-0.5 size-5 shrink-0", mode === value ? "text-primary" : "text-muted-foreground")}
                aria-hidden="true"
              />
              <span className="min-w-0">
                <strong className="block text-sm text-foreground">{title}</strong>
                <span className="text-xs text-muted-foreground">{description}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {mode === "limit" && (
        <FormField
          label="Số phòng tối đa mỗi ngày"
          required
          error={errors.onSale}
          hint={maxSellable > 0 ? `Từ 1 đến ${maxSellable} phòng.` : undefined}
        >
          <Input value={limit} onChange={(event) => setLimit(event.target.value)} inputMode="numeric" />
        </FormField>
      )}

      {rangeOk && outcome && (
        <p className="rounded-xl bg-muted px-4 py-3 text-sm">
          {availability.isFetching && !days.length ? (
            <span className="text-muted-foreground">Đang xem số phòng của những ngày này...</span>
          ) : (
            <>
              <strong>
                {roomType?.name}, {range}
              </strong>{" "}
              ({nights} ngày): {outcome}
            </>
          )}
        </p>
      )}

      <FormAlert message={formError} />
      {shortDays.length > 0 && (
        <ul className="max-h-40 list-disc space-y-1 overflow-y-auto pl-6 text-xs text-danger">
          {shortDays.map((day) => (
            <li key={day}>{day}</li>
          ))}
        </ul>
      )}
      <div className="flex justify-end">
        {/* `SubmitButton` lets an explicit `disabled` win over `pending`, so both go in. */}
        <SubmitButton pending={mutation.isPending} disabled={mutation.isPending || (mode !== "stop" && !daysReady)}>
          <Save />
          Lưu
        </SubmitButton>
      </div>
    </form>
  );
}
