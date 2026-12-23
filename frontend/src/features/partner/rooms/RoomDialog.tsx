'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { Save } from 'lucide-react';
import {
  createRoomSchema,
  createRoomsBulkSchema,
  expandRoomNumbers,
  ROOMS_BULK_MAX,
  updateRoomSchema,
  type CreateRoomInput,
  type CreateRoomsBulkInput,
  type Room,
  type RoomType,
  type UpdateRoomInput,
} from '@stayreco/shared';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  NativeSelect,
  NativeSelectOption,
} from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import {
  getApiErrorCode,
  getApiErrorDetails,
  getApiErrorMessage,
  getApiFieldErrors,
  translateMessage,
  validateWith,
  type FieldErrors,
} from '@/lib/api-error';
import { cn } from '@/lib/utils';
import * as partnerService from '@/services/partner.service';
import { partnerKeys, usePartnerMutation } from '../api/partner-queries';
import {
  FormAlert,
  FormField,
  SubmitButton,
  toOptionalNumber,
  toOptionalText,
} from '../components';

type CreateMode = 'single' | 'bulk';

const createModes: { id: CreateMode; label: string }[] = [
  { id: 'single', label: 'Một phòng' },
  { id: 'bulk', label: 'Nhiều phòng' },
];

export function RoomDialog({
  open,
  onOpenChange,
  hotelId,
  roomTypes,
  room,
  remaining,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hotelId: string;
  roomTypes: RoomType[];
  /** Edits this room; creates new ones when omitted. */
  room?: Room;
  /** Rooms the room config still allows (total rooms minus the rooms created); undefined while unknown. */
  remaining?: number;
}) {
  const [mode, setMode] = useState<CreateMode>('single');
  const changeOpen = (next: boolean) => {
    if (!next) setMode('single');
    onOpenChange(next);
  };
  const close = () => changeOpen(false);

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent fixedHeader className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {room ? `Sửa phòng ${room.roomNumber}` : 'Thêm phòng'}
          </DialogTitle>
        </DialogHeader>
        <DialogBody>
          {!room && (
            <div
              role="radiogroup"
              aria-label="Cách thêm phòng"
              className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
            >
              {createModes.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={mode === item.id}
                  onClick={() => setMode(item.id)}
                  className={cn(
                    'h-10 rounded-md text-sm font-semibold text-muted-foreground transition-colors',
                    mode === item.id && 'bg-card text-foreground shadow-sm',
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
          {open &&
            (mode === 'bulk' && !room ? (
              <BulkRoomForm
                hotelId={hotelId}
                roomTypes={roomTypes}
                remaining={remaining}
                onSaved={close}
              />
            ) : (
              <RoomForm
                hotelId={hotelId}
                roomTypes={roomTypes}
                room={room}
                onSaved={close}
              />
            ))}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

/** The room config is on the rooms screen behind the dialog: close it, then bring the form into view. */
function RoomLimitAlert({
  message,
  onClose,
}: {
  message: string;
  onClose: () => void;
}) {
  return (
    <div className="space-y-1">
      <FormAlert message={message} />
      <button
        type="button"
        className="min-h-10 text-xs font-semibold text-primary underline"
        onClick={() => {
          onClose();
          // After the dialog has released the page scroll.
          window.setTimeout(() => {
            const config = document.getElementById('room-config');
            config?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            config?.querySelector('input')?.focus({ preventScroll: true });
          }, 250);
        }}
      >
        Sửa cấu hình phòng
      </button>
    </div>
  );
}

/** "101, 102, …, 120": every number up to 16, otherwise the first 12, an ellipsis and the last 2. */
function previewNumbers(numbers: string[]) {
  if (numbers.length <= 16) return numbers.join(', ');
  return `${numbers.slice(0, 12).join(', ')}, …, ${numbers.slice(-2).join(', ')}`;
}

function BulkRoomForm({
  hotelId,
  roomTypes,
  remaining,
  onSaved,
}: {
  hotelId: string;
  roomTypes: RoomType[];
  remaining?: number;
  onSaved: () => void;
}) {
  const [roomTypeId, setRoomTypeId] = useState(roomTypes[0]?.id ?? '');
  const [rooms, setRooms] = useState('');
  const [floor, setFloor] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<{
    message: string;
    roomLimit: boolean;
  }>();

  // The same expansion the backend runs, so the owner sees what will be created before sending.
  const expansion = useMemo(
    () => (rooms.trim() ? expandRoomNumbers(rooms) : undefined),
    [rooms],
  );
  const count = expansion && !expansion.problem ? expansion.numbers.length : 0;
  const overLimit = remaining !== undefined && count > remaining;

  const mutation = usePartnerMutation(
    (input: CreateRoomsBulkInput) => partnerService.createRooms(hotelId, input),
    {
      invalidate: () => [
        partnerKeys.roomsOf(hotelId),
        partnerKeys.roomTypes(hotelId),
      ],
      successMessage: (created) => `Đã tạo ${created.length} phòng.`,
      errorNotice: false,
      onSuccess: onSaved,
    },
  );

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(undefined);
    const result = validateWith(createRoomsBulkSchema, {
      roomTypeId: roomTypeId || undefined,
      rooms,
      floor: toOptionalNumber(floor),
      notes: toOptionalText(notes),
    });
    if (result.errors) {
      setErrors(result.errors);
      return;
    }
    if (overLimit) {
      setErrors({
        rooms: `Cấu hình phòng chỉ cho thêm ${remaining} phòng nữa.`,
      });
      return;
    }
    setErrors({});
    mutation.mutate(result.data, {
      onError: (error) => {
        const code = getApiErrorCode(error);
        if (code === 'ROOM_NUMBER_TAKEN') {
          // Every number the hotel already has is listed in the first detail.
          const taken = getApiErrorDetails(error)[0]?.message;
          setErrors({
            rooms: taken
              ? `Khách sạn đã có phòng: ${taken}.`
              : getApiErrorMessage(error),
          });
          return;
        }
        setErrors(getApiFieldErrors(error));
        setFormError({
          message: getApiErrorMessage(error),
          roomLimit: code === 'ROOM_LIMIT_REACHED',
        });
      },
    });
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <FormField label="Loại phòng" required error={errors.roomTypeId}>
        <NativeSelect
          value={roomTypeId}
          onChange={(event) => setRoomTypeId(event.target.value)}
          className="w-full"
        >
          {roomTypes.map((type) => (
            <NativeSelectOption key={type.id} value={type.id}>
              {type.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </FormField>
      <FormField
        label="Danh sách số phòng"
        required
        error={errors.rooms}
        hint={`Ngăn cách bằng dấu phẩy, chấm phẩy hoặc xuống dòng; khoảng viết 101-120. Số bắt đầu bằng 0 giữ độ dài (A01-A05). Tối đa ${ROOMS_BULK_MAX} phòng.`}
      >
        <Textarea
          value={rooms}
          onChange={(event) => setRooms(event.target.value)}
          rows={3}
          maxLength={5000}
          placeholder={'101-120, 125\nA01-A05'}
          className="font-mono"
        />
      </FormField>
      {expansion && !errors.rooms && (
        <div
          aria-live="polite"
          className={cn(
            'rounded-lg p-3 text-sm',
            expansion.problem || overLimit
              ? 'bg-danger-soft text-danger'
              : 'bg-muted text-foreground',
          )}
        >
          {expansion.problem ? (
            translateMessage(expansion.problem)
          ) : (
            <>
              <p className="font-semibold">Sẽ tạo {count} phòng</p>
              <p className="mt-1 wrap-break-word font-mono text-xs text-muted-foreground">
                {previewNumbers(expansion.numbers)}
              </p>
              {overLimit && (
                <p className="mt-1 text-xs font-semibold text-danger">
                  Cấu hình phòng chỉ cho thêm {remaining} phòng nữa.
                </p>
              )}
            </>
          )}
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          label="Tầng"
          error={errors.floor}
          hint="Gán cho mọi phòng; để trống nếu khác tầng."
        >
          <Input
            value={floor}
            onChange={(event) => setFloor(event.target.value)}
            inputMode="numeric"
          />
        </FormField>
        <FormField
          label="Ghi chú"
          error={errors.notes}
          hint="Gán cho mọi phòng."
        >
          <Input
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            maxLength={1000}
          />
        </FormField>
      </div>
      {formError &&
        (formError.roomLimit ? (
          <RoomLimitAlert message={formError.message} onClose={onSaved} />
        ) : (
          <FormAlert message={formError.message} />
        ))}
      <div className="flex justify-end">
        <SubmitButton
          pending={mutation.isPending}
          disabled={!!expansion?.problem || overLimit}
        >
          <Save />
          {count > 0 ? `Tạo ${count} phòng` : 'Tạo phòng'}
        </SubmitButton>
      </div>
    </form>
  );
}

function RoomForm({
  hotelId,
  roomTypes,
  room,
  onSaved,
}: {
  hotelId: string;
  roomTypes: RoomType[];
  room?: Room;
  onSaved: () => void;
}) {
  const [roomTypeId, setRoomTypeId] = useState(
    room?.roomTypeId ?? roomTypes[0]?.id ?? '',
  );
  const [roomNumber, setRoomNumber] = useState(room?.roomNumber ?? '');
  const [floor, setFloor] = useState(room?.floor?.toString() ?? '');
  const [notes, setNotes] = useState(room?.notes ?? '');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<{
    message: string;
    roomLimit: boolean;
  }>();

  const mutation = usePartnerMutation(
    (input: CreateRoomInput | UpdateRoomInput) =>
      room
        ? partnerService.updateRoom(room.id, input)
        : // Validated with createRoomSchema in handleSubmit.
          partnerService.createRoom(hotelId, input as CreateRoomInput),
    {
      // Room counts per type are shown on the room type cards.
      invalidate: () => [
        partnerKeys.roomsOf(hotelId),
        partnerKeys.roomTypes(hotelId),
      ],
      successMessage: room ? 'Đã cập nhật phòng.' : 'Đã thêm phòng.',
      errorNotice: false,
      onSuccess: onSaved,
    },
  );

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(undefined);
    const body = {
      roomTypeId: roomTypeId || undefined,
      roomNumber,
      floor: room ? (toOptionalNumber(floor) ?? null) : toOptionalNumber(floor),
      notes: room ? (toOptionalText(notes) ?? null) : toOptionalText(notes),
    };
    const result = validateWith(
      room ? updateRoomSchema : createRoomSchema,
      body,
    );
    if (result.errors) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    mutation.mutate(result.data, {
      onError: (error) => {
        const code = getApiErrorCode(error);
        if (code === 'ROOM_NUMBER_TAKEN') {
          setErrors({ roomNumber: getApiErrorMessage(error) });
          return;
        }
        setErrors(getApiFieldErrors(error));
        setFormError({
          message: getApiErrorMessage(error),
          roomLimit: code === 'ROOM_LIMIT_REACHED',
        });
      },
    });
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <FormField label="Loại phòng" required error={errors.roomTypeId}>
        <NativeSelect
          value={roomTypeId}
          onChange={(event) => setRoomTypeId(event.target.value)}
          className="w-full"
        >
          {roomTypes.map((type) => (
            <NativeSelectOption key={type.id} value={type.id}>
              {type.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Số phòng" required error={errors.roomNumber}>
          <Input
            value={roomNumber}
            onChange={(event) => setRoomNumber(event.target.value)}
            maxLength={20}
          />
        </FormField>
        <FormField label="Tầng" error={errors.floor}>
          <Input
            value={floor}
            onChange={(event) => setFloor(event.target.value)}
            inputMode="numeric"
          />
        </FormField>
      </div>
      <FormField label="Ghi chú" error={errors.notes}>
        <Textarea
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          rows={2}
          maxLength={1000}
        />
      </FormField>
      {formError &&
        (formError.roomLimit ? (
          <RoomLimitAlert message={formError.message} onClose={onSaved} />
        ) : (
          <FormAlert message={formError.message} />
        ))}
      <div className="flex justify-end">
        <SubmitButton pending={mutation.isPending}>
          <Save />
          {room ? 'Lưu phòng' : 'Thêm phòng'}
        </SubmitButton>
      </div>
    </form>
  );
}
