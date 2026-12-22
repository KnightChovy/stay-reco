'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  CalendarClock,
  Check,
  CircleAlert,
  CirclePause,
  Store,
  X,
} from 'lucide-react';
import {
  HOTEL_PUBLISH_RULES,
  type Hotel,
  type HotelPublication,
} from '@stayreco/shared';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { getApiErrorMessage, getApiFieldErrors } from '@/lib/api-error';
import { cn } from '@/lib/utils';
import {
  partnerKeys,
  useCancelHotelSchedule,
  useHotelPublication,
  usePublishHotel,
  useUnpublishHotel,
} from '../api/partner-queries';
import {
  ConfirmDialog,
  DateInput,
  ErrorPanel,
  FormAlert,
  HourMinuteSelect,
  LoadingPanel,
  PartnerPanel,
  SubmitButton,
  usePartnerHotel,
} from '../components';
import {
  addDays,
  fromVietnamTime,
  timeInVietnam,
  todayInVietnam,
  toVietnamTime,
} from '../lib/dates';
import { formatDateTime } from '../lib/labels';

/** Where the last stage of `ListingJourney` links to. */
export const PUBLICATION_ANCHOR = 'mo-ban';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Going on sale (docs/api/partner.md): an approved hotel reaches customers only once its owner opens it, now or at a
 * scheduled time. Nothing for a hotel not approved yet, nor for a suspended partner (the API answers 403).
 */
export function PublicationPanel({ hotel }: { hotel: Hotel }) {
  const { canEdit } = usePartnerHotel();
  const queryClient = useQueryClient();
  const enabled = canEdit && hotel.status === 'ACTIVE';
  const query = useHotelPublication(enabled ? hotel.id : undefined);
  const publication = query.data;

  const moved =
    !!publication &&
    (publication.isPublished !== hotel.isPublished ||
      publication.publishAt !== hotel.publishAt);
  useEffect(() => {
    if (!moved) return;
    void queryClient.invalidateQueries({
      queryKey: partnerKeys.hotel(hotel.id),
      exact: true,
    });
    void queryClient.invalidateQueries({ queryKey: partnerKeys.hotels() });
  }, [moved, hotel.id, queryClient]);

  if (!enabled) return null;
  if (query.isLoading) return <LoadingPanel rows={1} />;
  if (!publication)
    return (
      <ErrorPanel error={query.error} onRetry={() => void query.refetch()} />
    );

  if (publication.status !== 'ACTIVE') return null;

  return (
    <PartnerPanel id={PUBLICATION_ANCHOR} className="scroll-mt-24 p-5">
      {publication.isPublished ? (
        <OnSale hotel={hotel} publication={publication} />
      ) : (
        <OffSale hotel={hotel} publication={publication} />
      )}
    </PartnerPanel>
  );
}

function PanelHeader({
  icon: Icon,
  tone,
  title,
  description,
  children,
}: {
  icon: typeof Store;
  tone: 'success' | 'info' | 'warning';
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span
          className={cn(
            'grid size-10 shrink-0 place-items-center rounded-xl',
            tone === 'success' && 'bg-success-soft text-success',
            tone === 'info' && 'bg-info-soft text-info',
            tone === 'warning' && 'bg-warning-soft text-warning',
          )}
        >
          <Icon size={20} />
        </span>
        <div className="min-w-0" role="status">
          <h2 className="font-bold text-primary">{title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 empty:hidden lg:justify-end">{children}</div>
    </div>
  );
}

function OnSale({
  hotel,
  publication,
}: {
  hotel: Hotel;
  publication: HotelPublication;
}) {
  const [confirming, setConfirming] = useState(false);
  const unpublish = useUnpublishHotel(hotel.id);

  return (
    <>
      <PanelHeader
        icon={Store}
        tone="success"
        title={
          publication.publishedAt
            ? `Đang mở bán từ ${formatDateTime(publication.publishedAt)}`
            : 'Đang mở bán'
        }
        description="Khách tìm thấy và đặt được phòng của khách sạn trên StayReco."
      >
        <Button
          variant="outline"
          onClick={() => setConfirming(true)}
          disabled={unpublish.isPending}
        >
          <CirclePause />
          Tạm ngừng mở bán
        </Button>
      </PanelHeader>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Tạm ngừng mở bán ${hotel.name}?`}
        description="Khách không tìm thấy và không đặt mới được. Các đơn đã đặt vẫn giữ nguyên và được phục vụ như bình thường. Bạn có thể mở bán lại bất cứ lúc nào."
        confirmLabel="Tạm ngừng mở bán"
        destructive
        pending={unpublish.isPending}
        onConfirm={() =>
          unpublish.mutate(undefined, { onSettled: () => setConfirming(false) })
        }
      />
    </>
  );
}

function OffSale({
  hotel,
  publication,
}: {
  hotel: Hotel;
  publication: HotelPublication;
}) {
  const [dialog, setDialog] = useState<'publish' | 'schedule' | 'cancel'>();
  const publishNow = usePublishHotel(hotel.id);
  const cancelSchedule = useCancelHotelSchedule(hotel.id);
  const { publishAt, publishedAt } = publication;
  const ready = publication.missing.length === 0;
  const busy = publishNow.isPending || cancelSchedule.isPending;
  const close = (open: boolean) => !open && setDialog(undefined);

  return (
    <>
      <PanelHeader
        icon={publishAt ? CalendarClock : ready ? Store : CircleAlert}
        tone={publishAt && ready ? 'info' : 'warning'}
        title={
          publishAt
            ? `Sẽ mở bán lúc ${formatDateTime(publishAt)}`
            : publishedAt
              ? 'Đang tạm ngừng mở bán'
              : 'Khách sạn chưa mở bán'
        }
        description={
          publishAt
            ? ready
              ? 'Đến giờ, khách sạn tự động hiển thị với khách và bạn nhận được thông báo.'
              : 'Khách sạn đang thiếu điều kiện bên dưới. Nếu không bổ sung trước giờ hẹn, khách sạn sẽ không mở bán được.'
            : ready
              ? 'Khách sạn đã đủ điều kiện. Mở bán ngay hoặc chọn ngày giờ để khách tìm thấy và đặt phòng.'
              : 'Hồ sơ đã được duyệt. Bổ sung các mục còn thiếu bên dưới để mở bán.'
        }
      >
        {publishAt && (
          <Button
            variant="ghost"
            onClick={() => setDialog('cancel')}
            disabled={busy}
          >
            <X />
            Huỷ lịch
          </Button>
        )}
        {ready && (
          <>
            <Button
              variant="outline"
              onClick={() => setDialog('schedule')}
              disabled={busy}
            >
              <CalendarClock />
              {publishAt ? 'Đổi giờ' : 'Lên lịch mở bán'}
            </Button>
            <Button onClick={() => setDialog('publish')} disabled={busy}>
              <Store />
              Mở bán ngay
            </Button>
          </>
        )}
      </PanelHeader>

      {!ready && <Requirements publication={publication} />}

      <ConfirmDialog
        open={dialog === 'publish'}
        onOpenChange={close}
        title={`Mở bán ${hotel.name} ngay?`}
        description="Khách tìm thấy khách sạn và đặt được phòng ngay sau khi bạn xác nhận. Hãy chắc rằng giá và số phòng trống đã đúng."
        confirmLabel="Mở bán ngay"
        pending={publishNow.isPending}
        onConfirm={() =>
          publishNow.mutate(
            { publishNow: true },
            { onSettled: () => setDialog(undefined) },
          )
        }
      />
      <ConfirmDialog
        open={dialog === 'cancel'}
        onOpenChange={close}
        title="Huỷ lịch mở bán?"
        description={`Khách sạn sẽ không tự mở bán lúc ${formatDateTime(publishAt)}. Bạn có thể mở bán hoặc lên lịch lại sau.`}
        confirmLabel="Huỷ lịch mở bán"
        destructive
        pending={cancelSchedule.isPending}
        onConfirm={() =>
          cancelSchedule.mutate(undefined, {
            onSettled: () => setDialog(undefined),
          })
        }
      />
      <Dialog open={dialog === 'schedule'} onOpenChange={close}>
        <DialogContent fixedHeader className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {publishAt ? 'Đổi giờ mở bán' : 'Lên lịch mở bán'}
            </DialogTitle>
            <DialogDescription>
              Giờ Việt Nam, trong tương lai và tối đa{' '}
              {HOTEL_PUBLISH_RULES.maxDaysAhead} ngày tới.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <ScheduleForm
              hotelId={hotel.id}
              publishAt={publishAt}
              onDone={() => setDialog(undefined)}
            />
          </DialogBody>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** What going on sale needs, met or not. `missing[].message` is English for developers, so it is worded here. */
function Requirements({ publication }: { publication: HotelPublication }) {
  const isMissing = (field: string) =>
    publication.missing.some((item) => item.field === field);
  const items = [
    {
      field: 'photos',
      label: `Ít nhất ${HOTEL_PUBLISH_RULES.minPhotos} ảnh khách sạn (hiện có ${publication.photos})`,
      href: '/partner/hotel?tab=images',
      action: 'Thêm ảnh',
    },
    {
      field: 'roomTypes',
      label: 'Ít nhất một loại phòng có giá và có phòng',
      href: '/partner/rooms',
      action: 'Thiết lập phòng',
    },
  ];

  return (
    <ul className="divide-y rounded-xl border px-4">
      {items.map((item) => {
        const missing = isMissing(item.field);
        return (
          <li
            key={item.field}
            className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm"
          >
            <span
              className={cn(
                'grid size-6 shrink-0 place-items-center rounded-full',
                missing
                  ? 'bg-warning-soft text-warning'
                  : 'bg-success-soft text-success',
              )}
            >
              {missing ? <CircleAlert size={14} /> : <Check size={14} />}
            </span>
            <span
              className={cn(
                'min-w-0 flex-1',
                !missing && 'text-muted-foreground',
              )}
            >
              <span className="sr-only">
                {missing ? 'Còn thiếu: ' : 'Đã đủ: '}
              </span>
              {item.label}
            </span>
            {missing && (
              <Link
                href={item.href}
                className="inline-flex min-h-10 items-center gap-1 font-semibold text-primary hover:underline"
              >
                {item.action}
                <ArrowRight size={14} />
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function ScheduleForm({
  hotelId,
  publishAt,
  onDone,
}: {
  hotelId: string;
  publishAt: string | null;
  onDone: () => void;
}) {
  const today = todayInVietnam();
  const current = publishAt
    ? toVietnamTime(publishAt)
    : { date: addDays(today, 1), time: '09:00' };
  const [date, setDate] = useState(current.date);
  const [time, setTime] = useState(current.time);
  const [error, setError] = useState<string>();
  const schedule = usePublishHotel(hotelId, { errorNotice: false });

  function submit(event: FormEvent) {
    event.preventDefault();
    const at = fromVietnamTime(date, time);
    const ahead = Date.parse(at) - Date.now();
    if (ahead <= 0) {
      setError('Giờ mở bán phải ở tương lai.');
      return;
    }
    if (ahead > HOTEL_PUBLISH_RULES.maxDaysAhead * DAY_MS) {
      setError(
        `Chỉ lên lịch được tối đa ${HOTEL_PUBLISH_RULES.maxDaysAhead} ngày tới.`,
      );
      return;
    }
    setError(undefined);
    schedule.mutate(
      { scheduledAt: at },
      {
        onSuccess: onDone,
        onError: (failure) =>
          setError(
            getApiFieldErrors(failure).scheduledAt ??
              getApiErrorMessage(failure),
          ),
      },
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid content-start gap-1.5">
          <span className="text-xs font-semibold">Ngày mở bán</span>
          <DateInput
            value={date}
            onChange={(next) => {
              setDate(next);
              setError(undefined);
            }}
            min={today}
            max={addDays(today, HOTEL_PUBLISH_RULES.maxDaysAhead)}
            aria-label="Ngày mở bán"
          />
        </div>
        <div className="grid content-start gap-1.5">
          <span className="text-xs font-semibold">Giờ : phút</span>
          <HourMinuteSelect
            label="Giờ mở bán"
            value={time}
            onChange={(next) => {
              setTime(next);
              setError(undefined);
            }}
            after={date === today ? timeInVietnam() : undefined}
          />
        </div>
      </div>
      <FormAlert message={error} />
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          onClick={onDone}
          disabled={schedule.isPending}
        >
          Đóng
        </Button>
        <SubmitButton pending={schedule.isPending}>
          {publishAt ? 'Lưu giờ mới' : 'Lên lịch'}
        </SubmitButton>
      </div>
    </form>
  );
}
