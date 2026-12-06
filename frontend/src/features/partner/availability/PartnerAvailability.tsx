"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { BedDouble, ChevronLeft, ChevronRight, Lock, SlidersHorizontal, Undo2 } from "lucide-react";
import type { AvailabilityDay } from "@stayreco/shared";
import { Button, buttonVariants } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useActionItem, useAvailability, useRoomTypes } from "../api/partner-queries";
import {
  DateInput,
  EmptyPanel,
  ErrorPanel,
  FormField,
  LoadingPanel,
  NoHotelPanel,
  PartnerPanel,
  PartnerTitle,
  SuspendedBanner,
  usePartnerHotel,
} from "../components";
import { addDays, dateRange, todayInVietnam, weekdayOf } from "../lib/dates";
import { formatDate } from "../lib/labels";
import { AvailabilityDialog, type AvailabilityDraft } from "./AvailabilityDialog";

const SPANS = [7, 14, 30, 62] as const;
const weekdayShort = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const weekdayLong = ["Chủ nhật", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7"];

export default function PartnerAvailability() {
  const { hotel, hotels, isLoading, error, refetch, isSuspended } = usePartnerHotel();

  return (
    <div className="space-y-6">
      <PartnerTitle
        title="Lịch phòng trống"
        description="Mỗi ô là số phòng khách còn đặt được trong ngày đó. Phòng được đặt hay huỷ sẽ tự cập nhật; bạn chỉ cần ngừng bán những ngày không muốn nhận khách (sửa chữa, nghỉ lễ...)."
      />
      {isSuspended && <SuspendedBanner />}
      {isLoading ? (
        <LoadingPanel />
      ) : error ? (
        <ErrorPanel error={error} onRetry={refetch} />
      ) : !hotel || hotels.length === 0 ? (
        <NoHotelPanel />
      ) : (
        <AvailabilityWorkspace key={hotel.id} hotelId={hotel.id} />
      )}
    </div>
  );
}

type CellState = "open" | "low" | "soldOut" | "stopped" | "noRooms";

function cellState(day: AvailabilityDay): CellState {
  if (day.totalRooms === 0) return "noRooms";
  if (day.onSale === 0) return day.closed > 0 ? "stopped" : "soldOut";
  return day.onSale / day.totalRooms <= 0.2 ? "low" : "open";
}

const cellTone: Record<CellState, string> = {
  open: "bg-success-soft text-success",
  low: "bg-warning-soft text-warning",
  soldOut: "bg-danger-soft text-danger",
  stopped: "bg-muted text-muted-foreground",
  noRooms: "bg-muted text-muted-foreground",
};

const isCalendarDate = (value: string | null): value is string => !!value && /^\d{4}-\d{2}-\d{2}$/.test(value);

function AvailabilityWorkspace({ hotelId }: { hotelId: string }) {
  const { canEdit } = usePartnerHotel();
  // `?from=` comes from the dashboard's "ngày hết phòng do đóng bán" item: open on its first date, over 30 days so
  // every date of the item (all within the next 30) is on screen.
  const searchParams = useSearchParams();
  const linkedFrom = searchParams.get("from");
  const today = todayInVietnam();
  const [from, setFrom] = useState(() => (isCalendarDate(linkedFrom) ? linkedFrom : today));
  const [span, setSpan] = useState<(typeof SPANS)[number]>(isCalendarDate(linkedFrom) ? 30 : 14);
  const soldOut = useActionItem(hotelId, "NO_AVAILABILITY_DATES");
  const soldOutDates = useMemo(() => new Set(soldOut?.params.dates), [soldOut]);
  const [roomTypeFilter, setRoomTypeFilter] = useState("");
  const [draft, setDraft] = useState<AvailabilityDraft>();
  const to = addDays(from, span - 1);
  const dates = useMemo(() => dateRange(from, to), [from, to]);

  const roomTypesQuery = useRoomTypes(hotelId);
  const availabilityQuery = useAvailability(hotelId, from, to);
  const byKey = useMemo(
    () => new Map((availabilityQuery.data ?? []).map((day) => [`${day.roomTypeId}|${day.date}`, day])),
    [availabilityQuery.data],
  );

  if (roomTypesQuery.isLoading) return <LoadingPanel />;
  if (roomTypesQuery.error) return <ErrorPanel error={roomTypesQuery.error} onRetry={() => void roomTypesQuery.refetch()} />;
  const roomTypes = roomTypesQuery.data ?? [];
  if (roomTypes.length === 0) {
    return (
      <EmptyPanel
        icon={BedDouble}
        title="Chưa có loại phòng"
        description="Lịch phòng trống tính theo từng loại phòng. Hãy tạo loại phòng và phòng ở mục Phòng & loại phòng trước."
        action={
          <Link href="/partner/rooms" className={buttonVariants()}>
            <BedDouble />
            Tạo loại phòng
          </Link>
        }
      />
    );
  }
  const visibleTypes = roomTypes.filter((type) => !roomTypeFilter || type.id === roomTypeFilter);

  return (
    <PartnerPanel className="overflow-hidden p-0">
      <div className="flex flex-wrap items-end gap-3 border-b px-5 py-4">
        <FormField label="Từ ngày">
          <DateInput value={from} onChange={(value) => value && setFrom(value)} className="min-w-40" />
        </FormField>
        <FormField label="Hiển thị">
          <NativeSelect value={span} onChange={(event) => setSpan(Number(event.target.value) as (typeof SPANS)[number])}>
            {SPANS.map((value) => (
              <NativeSelectOption key={value} value={value}>
                {value} ngày
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label="Loại phòng">
          <NativeSelect value={roomTypeFilter} onChange={(event) => setRoomTypeFilter(event.target.value)}>
            <NativeSelectOption value="">Tất cả</NativeSelectOption>
            {roomTypes.map((type) => (
              <NativeSelectOption key={type.id} value={type.id}>
                {type.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </FormField>
        {/* Pages through the calendar one span at a time; past nights cannot be sold, so it stops at today. */}
        <div className="grid gap-1.5" role="group" aria-label="Khoảng ngày đang xem">
          <span className="text-xs font-semibold text-foreground">Đang xem</span>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon"
              aria-label={`Lùi ${span} ngày`}
              title={`Lùi ${span} ngày`}
              disabled={from <= today}
              onClick={() => setFrom(addDays(from, -span) < today ? today : addDays(from, -span))}
            >
              <ChevronLeft />
            </Button>
            <span className="min-w-36 px-1 text-center text-sm font-semibold whitespace-nowrap text-foreground tabular-nums" aria-live="polite">
              {formatDate(from).slice(0, 5)} – {formatDate(to)}
            </span>
            <Button
              variant="outline"
              size="icon"
              aria-label={`Tới ${span} ngày`}
              title={`Tới ${span} ngày`}
              onClick={() => setFrom(addDays(from, span))}
            >
              <ChevronRight />
            </Button>
            {from !== today && (
              <Button variant="ghost" onClick={() => setFrom(today)}>
                <Undo2 />
                Về hôm nay
              </Button>
            )}
          </div>
        </div>
        {canEdit && (
          <Button
            className="ml-auto"
            onClick={() => setDraft({ roomTypeId: roomTypeFilter || roomTypes[0].id, from, to, mode: "stop" })}
          >
            <SlidersHorizontal />
            Mở / ngừng bán phòng
          </Button>
        )}
      </div>

      {availabilityQuery.error ? (
        <div className="p-5">
          <ErrorPanel error={availabilityQuery.error} onRetry={() => void availabilityQuery.refetch()} />
        </div>
      ) : (
        <div className={cn("overflow-x-auto", availabilityQuery.isFetching && "opacity-70")} aria-busy={availabilityQuery.isFetching}>
          <table className="sr-table-grid w-max min-w-full border-separate border-spacing-0 text-xs">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 min-w-44 border-b bg-card px-4 py-2 text-left font-semibold whitespace-nowrap text-muted-foreground">
                  Loại phòng
                </th>
                {dates.map((date) => {
                  const weekday = weekdayOf(date);
                  const isSoldOut = soldOutDates.has(date);
                  const isToday = date === today;
                  return (
                    <th
                      key={date}
                      title={isSoldOut ? "Hết phòng do ngừng bán" : undefined}
                      aria-current={isToday ? "date" : undefined}
                      className={cn(
                        "min-w-18 border-b px-1 py-2 text-center font-semibold",
                        weekday === 0 || weekday === 6 ? "text-brand-accent" : "text-muted-foreground",
                        isToday && "bg-primary/5",
                        isSoldOut && "bg-danger-soft",
                      )}
                    >
                      {isToday ? (
                        <span className="mx-auto mb-0.5 block w-fit rounded-full bg-primary px-2 text-xs leading-5 text-primary-foreground">
                          Hôm nay
                        </span>
                      ) : (
                        <span className="block">{weekdayShort[weekday]}</span>
                      )}
                      <span className="block text-foreground">
                        {date.slice(8, 10)}/{date.slice(5, 7)}
                      </span>
                      {isSoldOut && <span className="sr-only">, hết phòng do ngừng bán</span>}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {visibleTypes.map((type) => (
                <tr key={type.id}>
                  <th scope="row" className="sticky left-0 z-10 min-w-44 border-b bg-card px-4 py-2 text-left whitespace-nowrap">
                    <strong className="block text-sm text-primary">{type.name}</strong>
                    <span className="font-normal text-muted-foreground">Có {type.roomCount} phòng</span>
                  </th>
                  {dates.map((date) => {
                    const day = byKey.get(`${type.id}|${date}`);
                    return (
                      <td key={date} className={cn("border-b p-1", date === today && "bg-primary/5")}>
                        {day ? (
                          <AvailabilityCell
                            day={day}
                            roomTypeName={type.name}
                            canEdit={canEdit}
                            onEdit={() =>
                              setDraft({
                                roomTypeId: type.id,
                                from: date,
                                to: date,
                                // A day the owner stopped is most likely clicked to sell it again.
                                mode: day.closed > 0 ? "open" : "stop",
                              })
                            }
                          />
                        ) : (
                          <span className="grid h-14 place-items-center text-muted-foreground">
                            {availabilityQuery.isLoading ? "…" : "—"}
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t px-5 py-3 text-xs text-muted-foreground">
        <LegendSwatch className="bg-success-soft ring-success/30" label="Còn nhiều phòng" />
        <LegendSwatch className="bg-warning-soft ring-warning/30" label="Sắp hết phòng" />
        <LegendSwatch className="bg-danger-soft ring-danger/30" label="Khách đặt hết" />
        <span className="flex items-center gap-1.5">
          <span className="grid size-4 place-items-center rounded bg-muted ring-1 ring-border">
            <Lock className="size-2.5" aria-hidden="true" />
          </span>
          Bạn đã ngừng bán
        </span>
        {canEdit && <span className="sm:ml-auto">Bấm vào một ô để mở hoặc ngừng bán ngày đó.</span>}
      </div>

      <AvailabilityDialog
        draft={draft}
        onOpenChange={(open) => !open && setDraft(undefined)}
        hotelId={hotelId}
        roomTypes={roomTypes}
      />
    </PartnerPanel>
  );
}

function LegendSwatch({ className, label }: { className: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={cn("size-4 rounded ring-1", className)} aria-hidden="true" />
      {label}
    </span>
  );
}

/** One room type on one day: what a guest can still book, in words; the breakdown on hover. */
function AvailabilityCell({
  day,
  roomTypeName,
  canEdit,
  onEdit,
}: {
  day: AvailabilityDay;
  roomTypeName: string;
  canEdit: boolean;
  onEdit: () => void;
}) {
  const state = cellState(day);
  const taken = day.booked + day.held;
  const weekday = weekdayLong[weekdayOf(day.date)];
  const summary =
    state === "stopped"
      ? "bạn đã ngừng bán"
      : state === "soldOut"
        ? "khách đã đặt hết"
        : state === "noRooms"
          ? "không có phòng nào để bán"
          : `còn ${day.onSale} phòng trống`;

  return (
    <Tooltip>
      <TooltipTrigger
        delay={150}
        render={
          <button
            type="button"
            disabled={!canEdit}
            onClick={onEdit}
            aria-label={`${roomTypeName}, ${weekday} ${formatDate(day.date)}: ${summary}.${canEdit ? " Bấm để thay đổi." : ""}`}
            className={cn(
              "relative grid h-14 w-full place-content-center gap-0.5 rounded-lg text-center transition enabled:hover:-translate-y-px enabled:hover:shadow-md enabled:hover:ring-2 enabled:hover:ring-primary/40 disabled:cursor-default",
              cellTone[state],
            )}
          />
        }
      >
        {state === "open" || state === "low" ? (
          <>
            <span className="text-base leading-none font-bold tabular-nums">{day.onSale}</span>
            <span className="text-xs leading-none">còn trống</span>
            {day.closed > 0 && (
              <Lock className="absolute top-1.5 right-1.5 size-3 opacity-70" aria-hidden="true" />
            )}
          </>
        ) : state === "stopped" ? (
          <>
            <Lock className="mx-auto size-4" aria-hidden="true" />
            <span className="text-xs leading-none font-semibold">Ngừng bán</span>
          </>
        ) : state === "soldOut" ? (
          <span className="text-xs font-bold">Hết phòng</span>
        ) : (
          <span className="text-xs">—</span>
        )}
      </TooltipTrigger>
      <TooltipContent side="top" className="block max-w-60 px-3 py-2.5 text-left">
        <p className="font-semibold">
          {roomTypeName} · {weekday} {formatDate(day.date)}
        </p>
        <ul className="mt-1.5 space-y-0.5 tabular-nums">
          <li>Tổng: {day.totalRooms} phòng</li>
          {day.booked > 0 && <li>Đã có khách đặt: {day.booked}</li>}
          {day.held > 0 && <li>Đang chờ khách thanh toán: {day.held}</li>}
          {day.closed > 0 && <li>Bạn đã ngừng bán: {day.closed}</li>}
          <li className="font-semibold">
            Khách còn đặt được: {day.onSale}
            {taken === 0 && day.closed === 0 && day.onSale > 0 ? " (tất cả)" : ""}
          </li>
        </ul>
        {canEdit && <p className="mt-1.5 opacity-80">Bấm để mở hoặc ngừng bán.</p>}
      </TooltipContent>
    </Tooltip>
  );
}
