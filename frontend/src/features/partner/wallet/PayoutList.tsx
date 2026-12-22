"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import type { Payout } from "@stayreco/shared";
import { ReceiptPreview } from "@/components/common/ReceiptPreview";
import { TablePagination } from "@/components/common/table/TablePagination";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import * as partnerService from "@/services/partner.service";
import { partnerKeys, usePartnerMutation, usePayouts } from "../api/partner-queries";
import { ConfirmDialog, ErrorPanel, PartnerPanel, StatusBadge } from "../components";
import { formatDateTime, formatMoney, payoutStatusLabels } from "../lib/labels";

const PAGE_SIZE = 10;

/** What became of the request, in one line for the table. */
function payoutOutcome(payout: Payout) {
  switch (payout.status) {
    case "PENDING":
      return `Hạn xử lý ${formatDateTime(payout.dueBy)}`;
    case "PAID":
      return `Chuyển lúc ${formatDateTime(payout.decidedAt)}`;
    case "REJECTED":
      return `Từ chối lúc ${formatDateTime(payout.decidedAt)}`;
    case "CANCELLED":
      return `Huỷ lúc ${formatDateTime(payout.decidedAt)}`;
  }
}

function PayoutStatus({ payout }: { payout: Payout }) {
  const status = payoutStatusLabels[payout.status];
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
      {payout.overdue && <StatusBadge tone="danger">Quá hạn</StatusBadge>}
    </span>
  );
}

export function PayoutList({ hotelId }: { hotelId: string }) {
  const [page, setPage] = useState(1);
  const [opened, setOpened] = useState<Payout>();
  const [toCancel, setToCancel] = useState<Payout>();
  const query = usePayouts(hotelId, { page, pageSize: PAGE_SIZE });

  const cancelMutation = usePartnerMutation((payout: Payout) => partnerService.cancelPayout(hotelId, payout.id), {
    invalidate: () => [partnerKeys.walletOf(hotelId), partnerKeys.statsOf(hotelId)],
    successMessage: (data) => `Đã huỷ yêu cầu rút ${formatMoney(data.amount)}; tiền đã về số dư khả dụng.`,
    onSuccess: () => {
      setToCancel(undefined);
      setOpened(undefined);
    },
  });

  const payouts = query.data?.payouts ?? [];
  const meta = query.data?.meta;
  // Numbered on from the earlier pages, so a row keeps its number when the page changes.
  const firstRowNumber = (page - 1) * (meta?.pageSize ?? PAGE_SIZE) + 1;

  return (
    <PartnerPanel className="overflow-hidden p-0">
      <h2 className="px-5 pt-5 font-bold text-primary">Yêu cầu rút tiền</h2>
      {query.error ? (
        <div className="p-5">
          <ErrorPanel error={query.error} onRetry={() => void query.refetch()} />
        </div>
      ) : query.isLoading ? (
        <p className="p-5 text-sm text-muted-foreground">Đang tải…</p>
      ) : payouts.length === 0 ? (
        <p className="p-5 text-sm text-muted-foreground">Chưa có yêu cầu rút tiền nào.</p>
      ) : (
        <>
          <div className={cn("mt-3 overflow-x-auto border-t", query.isFetching && "opacity-60 transition-opacity")}>
            <table className="sr-table-numbered w-full min-w-180 text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th scope="col" className="px-5 py-2 text-right font-semibold">
                    STT
                  </th>
                  <th scope="col" className="px-3 py-2 font-semibold">
                    Thời gian yêu cầu
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    Số tiền
                  </th>
                  <th scope="col" className="px-3 py-2 font-semibold">
                    Tài khoản nhận
                  </th>
                  <th scope="col" className="px-3 py-2 font-semibold">
                    Trạng thái
                  </th>
                  <th scope="col" className="px-3 py-2 font-semibold">
                    Xử lý
                  </th>
                  <th scope="col" className="px-5 py-2">
                    <span className="sr-only">Chi tiết</span>
                  </th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {payouts.map((payout, index) => (
                  // The whole row opens the detail for a mouse; the "Chi tiết" button is the keyboard way in.
                  <tr
                    key={payout.id}
                    onClick={() => setOpened(payout)}
                    className="border-b last:border-0 hover:bg-muted/40"
                  >
                    <td className="px-5 py-2 text-right text-muted-foreground">{firstRowNumber + index}</td>
                    <td className="whitespace-nowrap px-3 py-2">{formatDateTime(payout.requestedAt)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-semibold text-foreground">
                      {formatMoney(payout.amount)}
                    </td>
                    <td className="px-3 py-2">
                      {payout.beneficiary.bankName}
                      <span className="block text-xs text-muted-foreground">{payout.beneficiary.accountNumber}</span>
                    </td>
                    <td className="px-3 py-2">
                      <PayoutStatus payout={payout} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{payoutOutcome(payout)}</td>
                    <td className="px-5 py-2 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={(event) => {
                          event.stopPropagation();
                          setOpened(payout);
                        }}
                      >
                        Chi tiết
                        <ChevronRight aria-hidden />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {meta && meta.total > meta.pageSize && (
            <TablePagination page={page} pageSize={meta.pageSize} total={meta.total} onPageChange={setPage} />
          )}
        </>
      )}

      <PayoutDetailDialog
        hotelId={hotelId}
        payout={opened}
        onOpenChange={(open) => !open && setOpened(undefined)}
        onCancel={setToCancel}
      />

      <ConfirmDialog
        open={!!toCancel}
        onOpenChange={(open) => !open && setToCancel(undefined)}
        title="Huỷ yêu cầu rút tiền?"
        description={`${formatMoney(toCancel?.amount)} sẽ quay lại số dư khả dụng. Nếu nền tảng vừa chuyển tiền, yêu cầu không huỷ được nữa.`}
        confirmLabel="Huỷ yêu cầu"
        destructive
        pending={cancelMutation.isPending}
        onConfirm={() => toCancel && cancelMutation.mutate(toCancel)}
      />
    </PartnerPanel>
  );
}

/**
 * The partner has no `GET /payouts/:id` (the manager's, with the full account number): the detail is the list row,
 * which carries every field of `Payout`.
 */
function PayoutDetailDialog({
  hotelId,
  payout,
  onOpenChange,
  onCancel,
}: {
  hotelId: string;
  payout: Payout | undefined;
  onOpenChange: (open: boolean) => void;
  onCancel: (payout: Payout) => void;
}) {
  return (
    <Dialog open={!!payout} onOpenChange={onOpenChange}>
      <DialogContent fixedHeader className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Yêu cầu rút {payout ? formatMoney(payout.amount) : ""}</DialogTitle>
          <DialogDescription>{payout ? `Gửi lúc ${formatDateTime(payout.requestedAt)}` : ""}</DialogDescription>
        </DialogHeader>
        {payout && (
          <DialogBody>
            <PayoutStatus payout={payout} />

            <DetailSection title="Xử lý">
              <DetailRow label="Gửi yêu cầu" value={formatDateTime(payout.requestedAt)} />
              <DetailRow label="Hạn xử lý" value={formatDateTime(payout.dueBy)} />
              {payout.status === "PAID" && (
                <>
                  <DetailRow label="Chuyển tiền lúc" value={formatDateTime(payout.decidedAt)} />
                  <DetailRow label="Mã giao dịch ngân hàng" value={payout.bankReference ?? "—"} mono />
                  {payout.hasReceipt && (
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted-foreground">Bill chuyển khoản</dt>
                      <dd>
                        <ReceiptPreview
                          queryKey={[...partnerKeys.walletOf(hotelId), "payout-receipt", payout.id]}
                          load={() => partnerService.getPayoutReceiptLink(hotelId, payout.id)}
                        />
                      </dd>
                    </div>
                  )}
                </>
              )}
              {payout.status === "REJECTED" && (
                <>
                  <DetailRow label="Từ chối lúc" value={formatDateTime(payout.decidedAt)} />
                  <DetailRow label="Lý do" value={payout.reason ?? "Không ghi lý do"} />
                </>
              )}
              {payout.status === "CANCELLED" && (
                <DetailRow label="Bạn huỷ lúc" value={formatDateTime(payout.decidedAt)} />
              )}
            </DetailSection>

            <DetailSection title="Tài khoản nhận">
              <DetailRow label="Ngân hàng" value={payout.beneficiary.bankName} />
              <DetailRow label="Số tài khoản" value={payout.beneficiary.accountNumber} mono />
              <DetailRow label="Chủ tài khoản" value={payout.beneficiary.accountHolder} />
            </DetailSection>

            {payout.status === "PENDING" && (
              <p className="text-xs text-muted-foreground">
                Số tiền này đang được giữ trong ví (Đang rút) cho tới khi StayReco chuyển khoản hoặc bạn huỷ yêu cầu.
              </p>
            )}
            {payout.status === "REJECTED" && (
              <p className="text-xs text-muted-foreground">Số tiền đã quay lại số dư khả dụng.</p>
            )}

            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Đóng
              </Button>
              {payout.status === "PENDING" && (
                <Button variant="destructive" onClick={() => onCancel(payout)}>
                  Huỷ yêu cầu
                </Button>
              )}
            </DialogFooter>
          </DialogBody>
        )}
      </DialogContent>
    </Dialog>
  );
}

function DetailSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border p-4">
      <h3 className="text-sm font-bold text-primary">{title}</h3>
      <dl className="mt-2 space-y-1.5 text-sm">{children}</dl>
    </section>
  );
}

function DetailRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn("text-right text-foreground", mono && "font-mono text-xs")}>{value}</dd>
    </div>
  );
}
