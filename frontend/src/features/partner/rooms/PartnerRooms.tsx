"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { BedDouble, ImageIcon, Lock, LockOpen, Pencil, Plus, Search, Trash2, Users } from "lucide-react";
import { ROOM_SORTS, RoomStatus, type Room, type RoomType } from "@stayreco/shared";
import { TableCommon, TablePagination, type CommonTableColumn } from "@/components/common/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useDebounce } from "@/hooks/use-debounce";
import * as partnerService from "@/services/partner.service";
import {
  partnerKeys,
  useActionItem,
  useHotel,
  usePartnerMutation,
  useRooms,
  useRoomTypes,
} from "../api/partner-queries";
import {
  ConfirmDialog,
  EmptyPanel,
  ErrorPanel,
  FormField,
  LoadingPanel,
  NoHotelPanel,
  PartnerPanel,
  PartnerTitle,
  StatusBadge,
  SuspendedBanner,
  usePartnerHotel,
} from "../components";
import { getApiErrorCode, getApiErrorDetails, getApiErrorMessage } from "@/lib/api-error";
import { formatMoney, roomStatusLabels } from "../lib/labels";
import { RoomConfigForm } from "../hotel/RoomConfigForm";
import { RoomDialog } from "./RoomDialog";
import { RoomTypeDialog } from "./RoomTypeDialog";
import { RoomTypeImagesDialog } from "./RoomTypeImagesDialog";

const PAGE_SIZE = 10;

const roomStatuses = new Set<string>(Object.values(RoomStatus));

const sortLabels: Record<(typeof ROOM_SORTS)[number], string> = {
  "room-number-asc": "Số phòng tăng dần",
  "room-number-desc": "Số phòng giảm dần",
  "floor-asc": "Tầng thấp → cao",
  "floor-desc": "Tầng cao → thấp",
};

export default function PartnerRooms() {
  const { hotel, hotels, isLoading, error, refetch, isSuspended } = usePartnerHotel();

  return (
    <div className="space-y-6">
      <PartnerTitle
        title="Phòng & loại phòng"
        description="Cấu hình tổng số phòng, khai báo loại phòng và từng phòng vật lý; khoá phòng khi bảo trì để ngừng nhận đặt."
      />
      {isSuspended && <SuspendedBanner />}
      {isLoading ? (
        <LoadingPanel />
      ) : error ? (
        <ErrorPanel error={error} onRetry={refetch} />
      ) : !hotel || hotels.length === 0 ? (
        <NoHotelPanel />
      ) : (
        <RoomsWorkspace key={hotel.id} hotelId={hotel.id} />
      )}
    </div>
  );
}

function RoomsWorkspace({ hotelId }: { hotelId: string }) {
  const { canEdit } = usePartnerHotel();
  const hotelQuery = useHotel(hotelId);
  const roomTypesQuery = useRoomTypes(hotelId);
  const roomConfig = hotelQuery.data?.roomConfig;
  const roomTypes = roomTypesQuery.data ?? [];
  const roomCount = roomTypes.reduce((sum, type) => sum + type.roomCount, 0);
  const remaining = roomConfig ? Math.max(roomConfig.totalRooms - roomCount, 0) : undefined;

  // `?focus=room-config` comes from the onboarding steps and the old hotel tab: scroll to the form once it is there.
  const focusConfig = useSearchParams().get("focus") === "room-config";
  const hotelLoaded = !!hotelQuery.data;
  const focusPending = useRef(focusConfig);
  useEffect(() => {
    if (!hotelLoaded || !focusPending.current) return;
    focusPending.current = false;
    document.getElementById("room-config")?.scrollIntoView({ block: "start" });
  }, [hotelLoaded]);

  return (
    <>
      <section className="grid gap-4 sm:grid-cols-3">
        <Metric label="Loại phòng" value={roomTypes.length} />
        <Metric label="Phòng đã tạo" value={roomConfig ? `${roomCount}/${roomConfig.totalRooms}` : roomCount} />
        <Metric label="Còn tạo được" value={remaining ?? "—"} />
      </section>
      {/* Not clipped: the form's save bar sticks to the bottom of the viewport. */}
      <PartnerPanel id="room-config" className="scroll-mt-24 overflow-visible! p-5">
        <div className="mb-4 space-y-1">
          <h2 className="font-bold text-primary">Cấu hình phòng</h2>
          <p className="text-sm text-muted-foreground">
            Tổng số phòng vật lý giới hạn số phòng tạo được bên dưới; giá cơ bản là giá gợi ý cho loại phòng mới.
          </p>
        </div>
        {hotelQuery.isLoading ? (
          <LoadingPanel rows={1} />
        ) : hotelQuery.data ? (
          <RoomConfigForm hotel={hotelQuery.data} />
        ) : (
          <ErrorPanel error={hotelQuery.error} onRetry={() => void hotelQuery.refetch()} />
        )}
      </PartnerPanel>
      <RoomTypesSection
        hotelId={hotelId}
        roomTypes={roomTypes}
        isLoading={roomTypesQuery.isLoading}
        error={roomTypesQuery.error}
        onRetry={() => void roomTypesQuery.refetch()}
        canEdit={canEdit}
        defaultBasePrice={roomConfig?.basePrice}
      />
      <RoomsSection
        hotelId={hotelId}
        roomTypes={roomTypes}
        canEdit={canEdit}
        canCreate={!!roomConfig && roomTypes.length > 0 && roomCount < roomConfig.totalRooms}
        remaining={remaining}
        createHint={
          !roomConfig
            ? "Cần cấu hình phòng trước."
            : roomTypes.length === 0
              ? "Cần tạo loại phòng trước."
              : roomCount >= roomConfig.totalRooms
                ? "Đã đạt tổng số phòng trong cấu hình."
                : undefined
        }
      />
    </>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <PartnerPanel className="p-4">
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <strong className="mt-1 block text-xl text-primary">{value}</strong>
    </PartnerPanel>
  );
}

// ── Room types ──────────────────────────────────────────────

function RoomTypesSection({
  hotelId,
  roomTypes,
  isLoading,
  error,
  onRetry,
  canEdit,
  defaultBasePrice,
}: {
  hotelId: string;
  roomTypes: RoomType[];
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  canEdit: boolean;
  defaultBasePrice?: number;
}) {
  const [editing, setEditing] = useState<{ open: boolean; roomType?: RoomType }>({ open: false });
  const [imagesFor, setImagesFor] = useState<string>();
  const [deleting, setDeleting] = useState<RoomType>();
  const remove = usePartnerMutation((id: string) => partnerService.deleteRoomType(id), {
    invalidate: () => [partnerKeys.roomTypes(hotelId)],
    successMessage: "Đã xoá loại phòng.",
    onSuccess: () => setDeleting(undefined),
  });

  return (
    <PartnerPanel className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
        <h2 className="font-bold text-primary">Loại phòng</h2>
        {canEdit && (
          <Button size="sm" onClick={() => setEditing({ open: true })}>
            <Plus />
            Thêm loại phòng
          </Button>
        )}
      </div>
      <div className="p-5">
        {isLoading ? (
          <LoadingPanel rows={2} />
        ) : error ? (
          <ErrorPanel error={error} onRetry={onRetry} />
        ) : roomTypes.length === 0 ? (
          <EmptyPanel
            icon={BedDouble}
            title="Chưa có loại phòng"
            description="Tạo loại phòng (ví dụ Deluxe, Suite) với sức chứa, giường và giá cơ bản trước khi thêm từng phòng."
          />
        ) : (
          <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {roomTypes.map((type) => {
              const cover = [...type.images].sort((a, b) => a.sortOrder - b.sortOrder)[0];
              return (
                <li key={type.id} className="flex flex-col overflow-hidden rounded-xl border bg-card">
                  <div className="relative aspect-video bg-muted">
                    {cover ? (
                      <Image src={cover.url} alt={type.name} fill sizes="(min-width: 1280px) 30vw, 50vw" className="object-cover" />
                    ) : (
                      <span className="grid h-full place-items-center text-muted-foreground">
                        <ImageIcon size={28} />
                      </span>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col gap-2 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <strong className="text-primary">{type.name}</strong>
                      <span className="shrink-0 text-sm font-bold text-primary">{formatMoney(type.basePrice)}</span>
                    </div>
                    <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Users size={13} />
                        {type.maxOccupancy} khách
                      </span>
                      <span>{type.areaSqm} m²</span>
                      <span>{type.roomCount} phòng</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {type.beds.map((bed) => `${bed.quantity} × ${bed.name}`).join(", ")}
                    </p>
                    <div className="mt-auto flex flex-wrap gap-2 pt-2">
                      <Button variant="outline" size="sm" onClick={() => setImagesFor(type.id)}>
                        <ImageIcon />
                        Ảnh ({type.images.length})
                      </Button>
                      {canEdit && (
                        <>
                          <Button variant="outline" size="sm" onClick={() => setEditing({ open: true, roomType: type })}>
                            <Pencil />
                            Sửa
                          </Button>
                          <Button variant="ghost" size="sm" className="text-danger" onClick={() => setDeleting(type)}>
                            <Trash2 />
                            Xoá
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <RoomTypeDialog
        open={editing.open}
        onOpenChange={(open) => setEditing((prev) => ({ ...prev, open }))}
        hotelId={hotelId}
        roomType={editing.roomType}
        defaultBasePrice={defaultBasePrice}
      />
      <RoomTypeImagesDialog
        roomType={roomTypes.find((type) => type.id === imagesFor)}
        canEdit={canEdit}
        onOpenChange={(open) => !open && setImagesFor(undefined)}
      />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(undefined)}
        title={`Xoá loại phòng ${deleting?.name ?? ""}?`}
        description="Chỉ xoá được loại phòng không còn phòng hoặc booking nào."
        confirmLabel="Xoá loại phòng"
        destructive
        pending={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
      />
    </PartnerPanel>
  );
}

// ── Rooms ───────────────────────────────────────────────────

function RoomsSection({
  hotelId,
  roomTypes,
  canEdit,
  canCreate,
  remaining,
  createHint,
}: {
  hotelId: string;
  roomTypes: RoomType[];
  canEdit: boolean;
  canCreate: boolean;
  remaining?: number;
  createHint?: string;
}) {
  // `?status=MAINTENANCE` comes from the dashboard's "phòng bị khoá lâu" item: filter and scroll to the list.
  const searchParams = useSearchParams();
  const statusParam = searchParams.get("status");
  const linkedStatus = statusParam && roomStatuses.has(statusParam) ? statusParam : "";
  const [search, setSearch] = useState("");
  const [roomTypeId, setRoomTypeId] = useState("");
  const [status, setStatus] = useState(linkedStatus);
  const longLocked = useActionItem(hotelId, "ROOMS_LOCKED_LONG");
  const longLockedIds = useMemo(() => new Set(longLocked?.params.roomIds), [longLocked]);
  const scrollPending = useRef(!!linkedStatus);
  const [sort, setSort] = useState<(typeof ROOM_SORTS)[number]>("room-number-asc");
  const [page, setPage] = useState(1);
  const debouncedSearch = useDebounce(search.trim());
  const params: partnerService.RoomListParams = {
    page,
    pageSize: PAGE_SIZE,
    sort,
    search: debouncedSearch || undefined,
    roomTypeId: roomTypeId || undefined,
    status: (status || undefined) as RoomStatus | undefined,
  };
  const roomsQuery = useRooms(hotelId, params);
  const roomsLoaded = roomsQuery.isSuccess;

  // Once, after the rooms arrive (the room types above have their height by then): the list sits below the types.
  useEffect(() => {
    if (!roomsLoaded || !scrollPending.current) return;
    scrollPending.current = false;
    document.getElementById("rooms-list")?.scrollIntoView({ block: "start" });
  }, [roomsLoaded]);

  const [editing, setEditing] = useState<{ open: boolean; room?: Room }>({ open: false });
  const [locking, setLocking] = useState<Room>();
  const [lockReason, setLockReason] = useState("");
  const [unlocking, setUnlocking] = useState<Room>();

  const invalidate = () => [partnerKeys.roomsOf(hotelId)];
  const lock = usePartnerMutation(
    ({ id, reason, force }: { id: string; reason?: string; force?: boolean }) =>
      partnerService.lockRoom(id, { reason, ...(force ? { force: true } : {}) }),
    {
      // Guests are moved to a free room by the backend; the lock also changes bookings and the dashboard alerts.
      invalidate: () => [...invalidate(), partnerKeys.bookingsOf(hotelId), partnerKeys.actionItems(hotelId)],
      successMessage: (room) => `Đã khoá phòng ${room.roomNumber}.`,
      onSuccess: () => setLocking(undefined),
      // The dialog shows the error itself: ROOM_LOCK_SHORTAGE needs the list of nights and a "Vẫn khoá" choice.
      errorNotice: false,
    },
  );
  // The confirm button closes the dialog by itself; keep it open until the lock succeeds so errors and the shortage list show.
  const keepLockOpen = useRef(false);
  const lockShortage = getApiErrorCode(lock.error) === "ROOM_LOCK_SHORTAGE";
  const shortageLines = lockShortage
    ? getApiErrorDetails(lock.error).map((detail) => {
        // "<date>: <booking code> has no other room", one line per night.
        const match = detail.message.match(/^(.+?): (.+) has no other room$/);
        return match ? { date: match[1], code: match[2] } : { text: detail.message };
      })
    : [];
  const unlock = usePartnerMutation((id: string) => partnerService.unlockRoom(id), {
    invalidate,
    successMessage: (room) => `Đã mở khoá phòng ${room.roomNumber}.`,
    onSuccess: () => setUnlocking(undefined),
  });

  const typeName = (id: string) => roomTypes.find((type) => type.id === id)?.name ?? "—";
  const columns: CommonTableColumn<Room>[] = [
    { id: "number", header: "Số phòng", cell: (room) => <strong className="text-primary">{room.roomNumber}</strong> },
    { id: "type", header: "Loại phòng", cell: (room) => typeName(room.roomTypeId) },
    { id: "floor", header: "Tầng", cell: (room) => room.floor ?? "—" },
    {
      id: "status",
      header: "Trạng thái",
      cell: (room) => (
        <div className="flex flex-col gap-1">
          <StatusBadge tone={roomStatusLabels[room.status].tone}>{roomStatusLabels[room.status].label}</StatusBadge>
          {longLocked && longLockedIds.has(room.id) && (
            <StatusBadge tone="danger">Khoá hơn {longLocked.params.days} ngày</StatusBadge>
          )}
        </div>
      ),
    },
    {
      id: "notes",
      header: "Ghi chú",
      className: "max-w-60 truncate text-muted-foreground",
      cell: (room) => room.notes ?? "",
    },
    {
      id: "actions",
      header: <span className="sr-only">Thao tác</span>,
      align: "right",
      cell: (room) =>
        canEdit && (
          <div className="flex justify-end gap-1">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Sửa phòng ${room.roomNumber}`}
              onClick={() => setEditing({ open: true, room })}
            >
              <Pencil />
            </Button>
            {room.status === "MAINTENANCE" ? (
              <Button variant="outline" size="sm" onClick={() => setUnlocking(room)}>
                <LockOpen />
                Mở khoá
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                disabled={room.status === "OCCUPIED"}
                title={room.status === "OCCUPIED" ? "Phòng đang có khách" : undefined}
                onClick={() => {
                  setLockReason("");
                  lock.reset();
                  setLocking(room);
                }}
              >
                <Lock />
                Khoá
              </Button>
            )}
          </div>
        ),
    },
  ];

  const meta = roomsQuery.data?.meta;

  return (
    <PartnerPanel className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
        <h2 id="rooms-list" className="scroll-mt-24 font-bold text-primary">
          Danh sách phòng
        </h2>
        {canEdit && (
          <div className="flex items-center gap-2">
            {createHint && <span className="text-xs text-muted-foreground">{createHint}</span>}
            <Button size="sm" disabled={!canCreate} onClick={() => setEditing({ open: true })}>
              <Plus />
              Thêm phòng
            </Button>
          </div>
        )}
      </div>
      <div className="grid gap-3 border-b px-5 py-4 sm:grid-cols-2 lg:grid-cols-4">
        <FormField label="Tìm số phòng">
          <span className="relative">
            <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder="Ví dụ 301"
              className="pl-8"
              maxLength={100}
            />
          </span>
        </FormField>
        <FormField label="Loại phòng">
          <NativeSelect
            value={roomTypeId}
            onChange={(event) => {
              setRoomTypeId(event.target.value);
              setPage(1);
            }}
            className="w-full"
          >
            <NativeSelectOption value="">Tất cả</NativeSelectOption>
            {roomTypes.map((type) => (
              <NativeSelectOption key={type.id} value={type.id}>
                {type.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label="Trạng thái">
          <NativeSelect
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
            className="w-full"
          >
            <NativeSelectOption value="">Tất cả</NativeSelectOption>
            {Object.values(RoomStatus).map((value) => (
              <NativeSelectOption key={value} value={value}>
                {roomStatusLabels[value].label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label="Sắp xếp">
          <NativeSelect
            value={sort}
            onChange={(event) => setSort(event.target.value as (typeof ROOM_SORTS)[number])}
            className="w-full"
          >
            {ROOM_SORTS.map((value) => (
              <NativeSelectOption key={value} value={value}>
                {sortLabels[value]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </FormField>
      </div>

      {roomsQuery.error ? (
        <div className="p-5">
          <ErrorPanel error={roomsQuery.error} onRetry={() => void roomsQuery.refetch()} />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <TableCommon
            data={roomsQuery.data?.rooms ?? []}
            columns={columns}
            getRowId={(room) => room.id}
            isLoading={roomsQuery.isLoading}
            emptyMessage={
              debouncedSearch || roomTypeId || status ? "Không có phòng nào khớp bộ lọc." : "Chưa có phòng nào."
            }
            className="rounded-none border-0"
            tableClassName="min-w-[720px]"
          />
        </div>
      )}
      {meta && meta.total > 0 && (
        <TablePagination page={meta.page} pageSize={meta.pageSize} total={meta.total} onPageChange={setPage} />
      )}

      <RoomDialog
        open={editing.open}
        onOpenChange={(open) => setEditing((prev) => ({ ...prev, open }))}
        hotelId={hotelId}
        roomTypes={roomTypes}
        room={editing.room}
        remaining={remaining}
      />
      <ConfirmDialog
        open={!!locking}
        onOpenChange={(open) => {
          if (open) return;
          if (keepLockOpen.current) keepLockOpen.current = false;
          else setLocking(undefined);
        }}
        title={`Khoá phòng ${locking?.roomNumber ?? ""}?`}
        description="Phòng chuyển sang bảo trì và không nhận đặt cho đến khi mở khoá. Thao tác được ghi vào nhật ký."
        confirmLabel={lockShortage ? "Vẫn khoá" : "Khoá phòng"}
        destructive
        pending={lock.isPending}
        onConfirm={() => {
          if (!locking) return;
          keepLockOpen.current = true;
          lock.mutate({ id: locking.id, reason: lockReason.trim() || undefined, force: lockShortage });
        }}
      >
        <FormField label="Lý do (không bắt buộc)">
          <Textarea
            value={lockReason}
            onChange={(event) => setLockReason(event.target.value)}
            maxLength={500}
            rows={2}
            placeholder="Ví dụ: sửa điều hoà"
          />
        </FormField>
        {lockShortage ? (
          <div className="mt-3 space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="alert">
            <p className="font-semibold">Không còn phòng trống cùng loại để dời khách.</p>
            <p>Các khách này sẽ chưa có phòng nếu bạn vẫn khoá:</p>
            {shortageLines.length > 0 && (
              <ul className="max-h-40 space-y-1 overflow-y-auto">
                {shortageLines.map((line, index) => (
                  <li key={index} className="flex justify-between gap-3 rounded bg-white/70 px-2 py-1">
                    {"text" in line ? (
                      line.text
                    ) : (
                      <>
                        <span>{line.date}</span>
                        <span className="font-mono font-semibold">{line.code}</span>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          lock.error && (
            <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
              {getApiErrorMessage(lock.error)}
            </p>
          )
        )}
      </ConfirmDialog>
      <ConfirmDialog
        open={!!unlocking}
        onOpenChange={(open) => !open && setUnlocking(undefined)}
        title={`Mở khoá phòng ${unlocking?.roomNumber ?? ""}?`}
        description="Phòng trở lại trạng thái sẵn sàng và có thể nhận đặt."
        confirmLabel="Mở khoá"
        pending={unlock.isPending}
        onConfirm={() => unlocking && unlock.mutate(unlocking.id)}
      />
    </PartnerPanel>
  );
}
