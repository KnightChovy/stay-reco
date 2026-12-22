"use client";

import { useState, type FormEvent } from "react";
import { Send, TriangleAlert } from "lucide-react";
import { issueVouchersSchema, type IssueVouchersInput, type Promotion } from "@stayreco/shared";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MoneyInput } from "@/components/common/MoneyInput";
import { getApiErrorMessage, getApiFieldErrors, validateWith, type FieldErrors } from "@/lib/api-error";
import * as partnerService from "@/services/partner.service";
import { partnerKeys, usePartnerMutation } from "../api/partner-queries";
import { DateInput, FormAlert, FormField, SubmitButton, toOptionalNumber } from "../components";
import { todayInVietnam } from "../lib/dates";
import { formatDate, formatMoney } from "../lib/labels";

/**
 * Hands a personal code to every past guest of the hotel (`POST /promotions/:id/vouchers` with
 * `audience: "PAST_GUESTS"`). The server picks the guests, so the owner never sees the guest list.
 */
export function IssueVouchersDialog({
  open,
  onOpenChange,
  hotelId,
  promotion,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hotelId: string;
  promotion?: Promotion;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent fixedHeader className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Phát mã cho khách cũ</DialogTitle>
          <DialogDescription>
            Mỗi khách đã hoàn tất kỳ ở tại khách sạn và chưa có mã của chiến dịch này sẽ nhận một mã riêng. Hệ thống tự
            chọn khách, bạn không cần danh sách khách.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {open && promotion && (
            <IssueVouchersForm hotelId={hotelId} promotion={promotion} onDone={() => onOpenChange(false)} />
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

function IssueVouchersForm({
  hotelId,
  promotion,
  onDone,
}: {
  hotelId: string;
  promotion: Promotion;
  onDone: () => void;
}) {
  const today = todayInVietnam();
  const isPercentage = promotion.discountType === "PERCENTAGE";
  const [stayedSince, setStayedSince] = useState("");
  const [maxDiscount, setMaxDiscount] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string>();

  const mutation = usePartnerMutation(
    (input: IssueVouchersInput) => partnerService.issueVouchers(promotion.id, input),
    {
      invalidate: () => [partnerKeys.promotionsOf(hotelId)],
      successMessage: (vouchers) =>
        vouchers.length > 0
          ? `Đã phát ${vouchers.length} mã cho khách cũ. Khách thấy mã trong mục Ưu đãi của tài khoản.`
          : "Không có khách nào cần phát thêm: mọi khách cũ (trong khoảng đã chọn) đều đã có mã của chiến dịch này.",
      errorNotice: false,
      onSuccess: onDone,
    },
  );

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(undefined);
    const result = validateWith(issueVouchersSchema, {
      audience: "PAST_GUESTS",
      stayedSince: stayedSince || undefined,
      maxDiscount: isPercentage ? toOptionalNumber(maxDiscount) : undefined,
      expiresAt: expiresAt || undefined,
    });
    if (result.errors) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    mutation.mutate(result.data, {
      onError: (error) => {
        setErrors(getApiFieldErrors(error));
        setFormError(getApiErrorMessage(error));
      },
    });
  }

  const discount = isPercentage
    ? `Giảm ${promotion.discountValue}%`
    : `Giảm ${formatMoney(promotion.discountValue)}`;

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="rounded-lg bg-muted p-3 text-sm">
        <p className="font-semibold text-foreground">{promotion.name}</p>
        <p className="text-muted-foreground">
          {discount}
          {promotion.minBookingAmount ? ` · đơn từ ${formatMoney(promotion.minBookingAmount)}` : ""}
          {promotion.validTo ? ` · đến hết ${formatDate(promotion.validTo)}` : ""}
        </p>
      </div>

      {!promotion.requiresCode && (
        <p className="flex items-start gap-2 rounded-lg bg-warning-soft p-3 text-sm text-warning">
          <TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span>
            Sau khi phát mã, chiến dịch chuyển sang <strong>chỉ áp dụng qua mã riêng</strong>: khách khác đặt phòng sẽ
            không còn được giảm tự động.
          </span>
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          label="Chỉ khách trả phòng từ ngày"
          error={errors.stayedSince}
          hint="Để trống để phát cho mọi khách cũ."
        >
          <DateInput value={stayedSince} onChange={setStayedSince} max={today} clearable className="w-full" />
        </FormField>
        <FormField
          label="Mã hết hạn ngày"
          error={errors.expiresAt}
          hint={promotion.validTo ? "Để trống: hết hạn cùng chiến dịch." : "Để trống: không hết hạn riêng."}
        >
          <DateInput
            value={expiresAt}
            onChange={setExpiresAt}
            min={today}
            max={promotion.validTo ?? undefined}
            clearable
            className="w-full"
          />
        </FormField>
        {isPercentage && (
          <FormField label="Giảm tối đa" error={errors.maxDiscount} hint="Để trống nếu không giới hạn số tiền.">
            <MoneyInput
              value={maxDiscount}
              onValueChange={setMaxDiscount}
              aria-invalid={!!errors.maxDiscount || undefined}
            />
          </FormField>
        )}
      </div>

      <FormAlert message={formError} />
      <div className="flex justify-end">
        <SubmitButton pending={mutation.isPending}>
          <Send />
          Phát mã
        </SubmitButton>
      </div>
    </form>
  );
}
