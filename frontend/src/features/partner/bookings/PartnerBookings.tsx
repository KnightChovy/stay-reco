"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Eye, Search, X } from "lucide-react";
import {
  BookingStatus,
  HOTEL_BOOKING_SORTS,
  PaymentStatus,
  type BookingSummary,
} from "@stayreco/shared";
import {
  TableCommon,
  TablePagination,
  type CommonTableColumn,
} from "@/components/common/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDebounce } from "@/hooks/use-debounce";
import type { HotelBookingsParams } from "@/services/partner.service";
import {
  useActionItem,
  useHotelBookings,
  useRefundQueueCount,
} from "../api/partner-queries";
import {
  DateInput,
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
import {
  bookingStatusLabels,
  formatDate,
  formatDateTime,
  formatMoney,
  paymentStatusLabels,
  type StatusTone,
} from "../lib/labels";
import { BookingDetailDialog } from "./BookingDetailDialog";
import { DisputeQueue } from "./DisputeQueue";
import { bookingRoomsLabel } from "@/features/booking/lib/booking-labels";

const PAGE_SIZE = 10;

const sortLabels: Record<(typeof HOTEL_BOOKING_SORTS)[number], string> = {
  "check-in-asc": "Ngày nhận phòng gần nhất",
  "check-in-desc": "Ngày nhận phòng xa nhất",
  "created-desc": "Mới đặt nhất",
};

type BookingTab = "all" | "refunds" | "changes";

const bookingStatuses = new Set<string>(Object.values(BookingStatus));

function statusFromUrl(value: string | null) {
  return value && bookingStatuses.has(value) ? value : "";
}

function useOverdueBookingIds(hotelId: string) {
  const item = useActionItem(hotelId, "OVERDUE_CHECKOUTS");
  return useMemo(() => new Set(item?.params.bookingIds), [item]);
}

function currentStatus(
  booking: BookingSummary,
  { overdue, changePending }: { overdue: boolean; changePending: boolean },
): { label: string; tone: StatusTone } {
  if (overdue) return { label: "Quá giờ trả phòng", tone: "danger" };
  if (booking.paymentStatus === "REFUND_PENDING")
    return paymentStatusLabels.REFUND_PENDING;
  if (changePending)
    return { label: "Chờ duyệt đổi thông tin", tone: "warning" };
  if (booking.paymentStatus === "FAILED") return paymentStatusLabels.FAILED;
  return bookingStatusLabels[booking.status];
}

function tabFromUrl(value: string | null): BookingTab {
  return value === "refunds" || value === "changes" ? value : "all";
}

export default function PartnerBookings() {
  const { hotel, hotels, isLoading, error, refetch, isSuspended } =
    usePartnerHotel();

  return (
    <div className="space-y-6">
      <PartnerTitle
        title="Đặt phòng"
        description="Theo dõi booking của khách sạn và xử lý yêu cầu hoàn tiền khi khách huỷ phòng đã thanh toán."
      />
      {isSuspended && <SuspendedBanner />}
      {isLoading ? (
        <LoadingPanel />
      ) : error ? (
        <ErrorPanel error={error} onRetry={refetch} />
      ) : !hotel || hotels.length === 0 ? (
        <NoHotelPanel />
      ) : (
        <BookingsWorkspace key={hotel.id} hotelId={hotel.id} />
      )}
    </div>
  );
}

function BookingsWorkspace({ hotelId }: { hotelId: string }) {
  const searchParams = useSearchParams();
  const [tab, setTab] = useState<BookingTab>(() =>
    tabFromUrl(searchParams.get("tab")),
  );

  const searchParam = searchParams.get("search") ?? "";
  const [search, setSearch] = useState(searchParam);
  const [shownSearchParam, setShownSearchParam] = useState(searchParam);
  if (shownSearchParam !== searchParam) {
    setShownSearchParam(searchParam);
    setSearch(searchParam);
  }
  // `?status=CHECKED_IN&open=<id>` comes from the dashboard's "quá giờ trả phòng" item.
  const [status, setStatus] = useState(() =>
    statusFromUrl(searchParams.get("status")),
  );
  const [paymentStatus, setPaymentStatus] = useState("");
  const [checkInFrom, setCheckInFrom] = useState("");
  const [checkInTo, setCheckInTo] = useState("");
  const [sort, setSort] =
    useState<(typeof HOTEL_BOOKING_SORTS)[number]>("check-in-asc");
  const [page, setPage] = useState(1);
  // `?booking=<id>` is what the dispute notifications link to. A notification opened while already on this page
  // changes only the query, so a new id in the URL opens that booking.
  const openParam = searchParams.get("open") ?? searchParams.get("booking") ?? undefined;
  const [openId, setOpenId] = useState<string | undefined>(openParam);
  const [shownOpenParam, setShownOpenParam] = useState(openParam);
  if (shownOpenParam !== openParam) {
    setShownOpenParam(openParam);
    if (openParam) setOpenId(openParam);
  }
  const { hotel } = usePartnerHotel();
  const debouncedSearch = useDebounce(search.trim());
  const refundQueue = useRefundQueueCount(hotelId);
  const changeRequests = useActionItem(hotelId, "CHANGE_REQUESTS_PENDING");
  const overdueIds = useOverdueBookingIds(hotelId);
  const rangeInvalid = !!checkInFrom && !!checkInTo && checkInTo < checkInFrom;

  const params: HotelBookingsParams = {
    page,
    pageSize: PAGE_SIZE,
    sort,
    search: debouncedSearch || undefined,
    status: status ? [status as BookingStatus] : undefined,
    // The refund queue is the bookings whose invoice is waiting for the partner's decision.
    paymentStatus:
      tab === "refunds"
        ? ["REFUND_PENDING"]
        : tab === "all" && paymentStatus
          ? [paymentStatus as PaymentStatus]
          : undefined,
    // Bookings with a change request waiting for the hotel (api: `changeRequest=PENDING`).
    changeRequest: tab === "changes" ? "PENDING" : undefined,
    checkInFrom: checkInFrom || undefined,
    // An inverted range is shown as a field error instead of being sent (the API would answer VALIDATION_ERROR).
    checkInTo: checkInTo && !rangeInvalid ? checkInTo : undefined,
  };
  const bookingsQuery = useHotelBookings(hotelId, params);
  const meta = bookingsQuery.data?.meta;

  // Every filter change starts again from the first page.
  const update =
    <T,>(setter: (value: T) => void) =>
    (value: T) => {
      setter(value);
      setPage(1);
    };

  // A refund, an overdue check-out or a change request waits for the partner: the row's button says so.
  const needsAction = (booking: BookingSummary) =>
    booking.paymentStatus === "REFUND_PENDING" ||
    overdueIds.has(booking.id) ||
    tab === "changes";

  const columns: CommonTableColumn<BookingSummary>[] = [
    {
      id: "code",
      header: "Booking",
      cell: (booking) => (
        <div>
          <strong className="block text-primary">{booking.code}</strong>
          <span className="text-xs text-muted-foreground">
            Đặt {formatDateTime(booking.createdAt)}
          </span>
        </div>
      ),
    },
    {
      id: "roomType",
      header: "Loại phòng",
      cell: (booking) => bookingRoomsLabel(booking.items),
    },
    {
      id: "stay",
      header: "Lưu trú",
      cell: (booking) => (
        <div>
          <span className="block">
            {formatDate(booking.checkIn)} – {formatDate(booking.checkOut)}
          </span>
          <span className="text-xs text-muted-foreground">
            {booking.nights} đêm · {booking.rooms} phòng · {booking.guests}{" "}
            khách
          </span>
        </div>
      ),
    },
    {
      id: "total",
      header: "Tổng tiền",
      align: "right",
      cell: (booking) => (
        <strong className="text-primary">
          {formatMoney(booking.totalAmount)}
        </strong>
      ),
    },
    {
      id: "status",
      header: "Trạng thái",
      cell: (booking) => {
        const { label, tone } = currentStatus(booking, {
          overdue: overdueIds.has(booking.id),
          changePending: tab === "changes",
        });
        return <StatusBadge tone={tone}>{label}</StatusBadge>;
      },
    },
    {
      id: "actions",
      header: <span className="sr-only">Thao tác</span>,
      align: "right",
      cell: (booking) => (
        <Button
          variant={needsAction(booking) ? "default" : "outline"}
          size="sm"
          onClick={() => setOpenId(booking.id)}
        >
          <Eye />
          {needsAction(booking) ? "Xử lý" : "Xem chi tiết"}
        </Button>
      ),
    },
  ];

  const filtered = !!(
    debouncedSearch ||
    status ||
    paymentStatus ||
    checkInFrom ||
    checkInTo
  );

  function clearFilters() {
    setSearch("");
    setStatus("");
    setPaymentStatus("");
    setCheckInFrom("");
    setCheckInTo("");
    setPage(1);
  }

  return (
    <>
    {/* Only the owner is notified of disputes, and the list is built from those notifications. */}
    <DisputeQueue hotelId={hotelId} enabled={hotel?.myRole === "OWNER"} onOpen={setOpenId} />
    <PartnerPanel className="overflow-hidden p-0">
      <div className="border-b px-5 pt-4">
        <Tabs
          value={tab}
          onValueChange={(value) => update(setTab)(value as BookingTab)}
        >
          <TabsList variant="line">
            <TabsTrigger value="all">Tất cả booking</TabsTrigger>
            <TabsTrigger value="refunds">
              Chờ hoàn tiền
              {refundQueue.count > 0 && (
                <span className="ml-1 rounded-full bg-warning-soft px-1.5 text-[11px] font-bold text-warning">
                  {refundQueue.count}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="changes">
              Yêu cầu đổi thông tin
              {!!changeRequests && (
                <span className="ml-1 rounded-full bg-warning-soft px-1.5 text-[11px] font-bold text-warning">
                  {changeRequests.count}
                </span>
              )}
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      <div className="space-y-3 border-b px-5 py-4">
        {/* The search is the main control, so it gets its own row; the filters narrow it below. */}
        <label className="relative block">
          <span className="sr-only">Tìm kiếm booking</span>
          <Search
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={search}
            onChange={(event) => update(setSearch)(event.target.value)}
            placeholder="Tìm theo mã booking, tên hoặc SĐT khách"
            className="h-10 pl-9"
            maxLength={100}
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <FormField label="Trạng thái">
            <NativeSelect
              value={status}
              onChange={(event) => update(setStatus)(event.target.value)}
              className="w-full"
            >
              <NativeSelectOption value="">Tất cả</NativeSelectOption>
              {Object.values(BookingStatus).map((value) => (
                <NativeSelectOption key={value} value={value}>
                  {bookingStatusLabels[value].label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FormField>
          {tab === "all" ? (
            <FormField label="Thanh toán">
              <NativeSelect
                value={paymentStatus}
                onChange={(event) =>
                  update(setPaymentStatus)(event.target.value)
                }
                className="w-full"
              >
                <NativeSelectOption value="">Tất cả</NativeSelectOption>
                {Object.values(PaymentStatus).map((value) => (
                  <NativeSelectOption key={value} value={value}>
                    {paymentStatusLabels[value].label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </FormField>
          ) : (
            <div className="hidden lg:block" />
          )}
          <FormField label="Nhận phòng từ">
            <DateInput
              value={checkInFrom}
              onChange={update(setCheckInFrom)}
              clearable
            />
          </FormField>
          <FormField
            label="Đến ngày"
            error={
              rangeInvalid
                ? "Ngày kết thúc không được trước ngày bắt đầu."
                : undefined
            }
          >
            <DateInput
              value={checkInTo}
              min={checkInFrom || undefined}
              onChange={update(setCheckInTo)}
              clearable
              invalid={rangeInvalid}
            />
          </FormField>
        </div>
      </div>

      {/* Sorting orders the result, so it sits with the result count instead of among the filters. */}
      <div className="flex flex-col gap-2 border-b px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3 text-sm">
          <span className="text-muted-foreground" aria-live="polite">
            {meta ? (
              <>
                <strong className="text-foreground">{meta.total}</strong>{" "}
                booking
              </>
            ) : (
              "Đang tải..."
            )}
          </span>
          {filtered && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={clearFilters}
            >
              <X />
              Xoá bộ lọc
            </Button>
          )}
        </div>
        <label className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
          Sắp xếp
          <NativeSelect
            value={sort}
            onChange={(event) =>
              setSort(
                event.target.value as (typeof HOTEL_BOOKING_SORTS)[number],
              )
            }
            className="min-w-52"
          >
            {HOTEL_BOOKING_SORTS.map((value) => (
              <NativeSelectOption key={value} value={value}>
                {sortLabels[value]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
      </div>

      {bookingsQuery.error ? (
        <div className="p-5">
          <ErrorPanel
            error={bookingsQuery.error}
            onRetry={() => void bookingsQuery.refetch()}
          />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <TableCommon
            data={bookingsQuery.data?.bookings ?? []}
            columns={columns}
            getRowId={(booking) => booking.id}
            isLoading={bookingsQuery.isLoading}
            emptyMessage={
              tab === "refunds"
                ? "Không có yêu cầu hoàn tiền nào đang chờ."
                : tab === "changes"
                  ? "Không có yêu cầu đổi thông tin nào đang chờ."
                  : filtered
                    ? "Không có booking nào khớp bộ lọc."
                    : "Khách sạn chưa có booking nào."
            }
            className="rounded-none border-0"
            tableClassName="min-w-[860px]"
          />
        </div>
      )}
      {meta && meta.total > 0 && (
        <TablePagination
          page={meta.page}
          pageSize={meta.pageSize}
          total={meta.total}
          onPageChange={setPage}
        />
      )}

      <BookingDetailDialog
        bookingId={openId}
        hotelId={hotelId}
        onOpenChange={(open) => !open && setOpenId(undefined)}
      />
    </PartnerPanel>
    </>
  );
}
