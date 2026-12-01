"use client";

import { useState } from "react";
import {
  STATS_LIMITS,
  statsBucketCount,
  statsRangeQuerySchema,
  type StatsGranularity,
} from "@stayreco/shared";
import { Button } from "@/components/ui/button";
import type { StatsRangeParams } from "@/services/partner.service";
import { addDays, todayInVietnam } from "../lib/dates";
import { DateInput } from "./DateTimeInputs";
import { PartnerPanel } from "./PartnerPanel";

/**
 * The period of the owner's money screens (dashboard, revenue statement): a preset or a custom range, checked before
 * it is sent so an invalid range is a message next to the inputs instead of a VALIDATION_ERROR.
 */

export type PeriodPreset = "today" | "7d" | "30d" | "month" | "lastMonth" | "custom";
export type PeriodRange = Required<StatsRangeParams>;

export const periodPresetLabels: Record<PeriodPreset, string> = {
  today: "Hôm nay",
  "7d": "7 ngày",
  "30d": "30 ngày",
  month: "Tháng này",
  lastMonth: "Tháng trước",
  custom: "Tuỳ chọn",
};

export function presetRange(preset: Exclude<PeriodPreset, "custom">, today: string): PeriodRange {
  const firstOfMonth = `${today.slice(0, 7)}-01`;
  switch (preset) {
    case "today":
      return { from: today, to: today };
    case "7d":
      return { from: addDays(today, -6), to: today };
    case "30d":
      return { from: addDays(today, -29), to: today };
    case "month":
      return { from: firstOfMonth, to: today };
    case "lastMonth": {
      const lastDay = addDays(firstOfMonth, -1);
      return { from: `${lastDay.slice(0, 7)}-01`, to: lastDay };
    }
  }
}

function customRangeError(from: string, to: string) {
  if (!from || !to) return "Chọn ngày bắt đầu và ngày kết thúc.";
  if (to < from) return "Ngày kết thúc phải sau ngày bắt đầu.";
  if (!statsRangeQuerySchema.safeParse({ from, to }).success) {
    return `Chọn khoảng tối đa ${STATS_LIMITS.rangeMaxDays} ngày.`;
  }
  return undefined;
}

/** Whether a series of this granularity stays within the API's bucket limit for the range. */
export function fitsSeries(range: PeriodRange, granularity: StatsGranularity) {
  return statsBucketCount(range.from, range.to, granularity) <= STATS_LIMITS.seriesMaxBuckets[granularity];
}

/** `range` is undefined while the custom range is invalid (then `rangeError` says why). */
export function usePeriod(initial: Exclude<PeriodPreset, "custom">) {
  const today = todayInVietnam();
  const [preset, setPreset] = useState<PeriodPreset>(initial);
  const [custom, setCustom] = useState<StatsRangeParams>(() => presetRange(initial, today));
  const rangeError = preset === "custom" ? customRangeError(custom.from ?? "", custom.to ?? "") : undefined;
  const range: PeriodRange | undefined =
    preset === "custom" ? (rangeError ? undefined : (custom as PeriodRange)) : presetRange(preset, today);
  return { today, preset, setPreset, custom, setCustom, range, rangeError };
}

export function PeriodPresetButtons({
  presets,
  value,
  onChange,
}: {
  presets: PeriodPreset[];
  value: PeriodPreset;
  onChange: (preset: PeriodPreset) => void;
}) {
  return (
    <div role="group" aria-label="Chọn kỳ" className="flex flex-wrap gap-1.5">
      {presets.map((preset) => (
        <Button
          key={preset}
          size="sm"
          variant={value === preset ? "default" : "outline"}
          aria-pressed={value === preset}
          onClick={() => onChange(preset)}
        >
          {periodPresetLabels[preset]}
        </Button>
      ))}
    </div>
  );
}

/** Shown under the presets while "Tuỳ chọn" is picked. Dates up to today: the money screens report the past. */
export function CustomRangeFields({
  value,
  onChange,
  today,
  error,
}: {
  value: StatsRangeParams;
  onChange: (value: StatsRangeParams) => void;
  today: string;
  error?: string;
}) {
  return (
    <PartnerPanel className="flex flex-wrap items-end gap-3 p-4">
      <label className="grid gap-1.5 text-xs font-semibold">
        Từ ngày
        <DateInput
          value={value.from ?? ""}
          max={today}
          onChange={(from) => onChange({ ...value, from })}
          className="min-w-40"
        />
      </label>
      <label className="grid gap-1.5 text-xs font-semibold">
        Đến ngày
        <DateInput
          value={value.to ?? ""}
          min={value.from || undefined}
          max={today}
          onChange={(to) => onChange({ ...value, to })}
          className="min-w-40"
        />
      </label>
      {error && (
        <p role="alert" className="pb-2 text-xs text-danger">
          {error}
        </p>
      )}
    </PartnerPanel>
  );
}
