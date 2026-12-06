"use client";

import { useState } from "react";
import { STATS_LIMITS } from "@stayreco/shared";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/features/partner/components/DateTimeInputs";
import { addDays, todayInVietnam } from "../lib/dates";

/**
 * The period of the manager's money screens (revenue, cashflow, commissions): today, the last 7 or 30 days, or a
 * custom range. The custom fields keep the range valid as they change (end never before start, at most
 * `STATS_LIMITS.rangeMaxDays` days), so the API never answers VALIDATION_ERROR and `range` is always set.
 */

export type PeriodFilterPreset = "today" | "7d" | "30d" | "custom";
export type PeriodFilterRange = { from: string; to: string };

const presetLabels: Record<PeriodFilterPreset, string> = {
  today: "Hôm nay",
  "7d": "7 ngày",
  "30d": "30 ngày",
  custom: "Tuỳ chọn",
};

const PRESETS = Object.keys(presetLabels) as PeriodFilterPreset[];
const MAX_SPAN = STATS_LIMITS.rangeMaxDays - 1;

function fixedRange(preset: Exclude<PeriodFilterPreset, "custom">, today: string): PeriodFilterRange {
  switch (preset) {
    case "today":
      return { from: today, to: today };
    case "7d":
      return { from: addDays(today, -6), to: today };
    case "30d":
      return { from: addDays(today, -29), to: today };
  }
}

const minDate = (a: string, b: string) => (a < b ? a : b);
const maxDate = (a: string, b: string) => (a > b ? a : b);

export type PeriodFilterState = ReturnType<typeof usePeriodFilter>;

/**
 * `lastDay`: the latest day the custom range may reach (default today; the commission list also looks ahead at
 * expected commissions). `onChange` runs on every change, e.g. to go back to the first page of a list.
 */
export function usePeriodFilter({
  initial = "30d",
  lastDay,
  onChange,
}: {
  initial?: Exclude<PeriodFilterPreset, "custom">;
  lastDay?: string;
  onChange?: () => void;
} = {}) {
  const today = todayInVietnam();
  const latest = lastDay ?? today;
  const [preset, setPresetState] = useState<PeriodFilterPreset>(initial);
  const [custom, setCustom] = useState<PeriodFilterRange>(() => fixedRange(initial, today));
  const range = preset === "custom" ? custom : fixedRange(preset, today);

  function setPreset(next: PeriodFilterPreset) {
    if (next === preset) return;
    // "Tuỳ chọn" starts from the period on screen, so the owner adjusts it instead of picking both days again.
    if (next === "custom") setCustom(range);
    setPresetState(next);
    onChange?.();
  }

  function setFrom(from: string) {
    const to = minDate(maxDate(custom.to, from), minDate(addDays(from, MAX_SPAN), latest));
    setCustom({ from, to });
    onChange?.();
  }

  function setTo(to: string) {
    const from = maxDate(minDate(custom.from, to), addDays(to, -MAX_SPAN));
    setCustom({ from, to });
    onChange?.();
  }

  return { today, latest, preset, setPreset, range, setFrom, setTo };
}

export function PeriodFilter({ period, label = "Chọn kỳ thống kê" }: { period: PeriodFilterState; label?: string }) {
  const { preset, setPreset, range, latest, setFrom, setTo } = period;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
        {PRESETS.map((value) => (
          <Button
            key={value}
            size="sm"
            variant={preset === value ? "default" : "outline"}
            aria-pressed={preset === value}
            onClick={() => setPreset(value)}
          >
            {presetLabels[value]}
          </Button>
        ))}
      </div>
      {preset === "custom" && (
        <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <DateInput aria-label="Từ ngày" value={range.from} max={latest} onChange={setFrom} className="w-34" />
          <span aria-hidden>–</span>
          <DateInput
            aria-label="Đến ngày"
            value={range.to}
            min={range.from}
            max={minDate(addDays(range.from, MAX_SPAN), latest)}
            onChange={setTo}
            className="w-34"
          />
        </div>
      )}
    </div>
  );
}
