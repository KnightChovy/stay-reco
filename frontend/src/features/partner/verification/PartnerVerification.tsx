'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  Building2,
  Clock3,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Landmark,
  PencilLine,
  Plus,
  ShieldCheck,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import {
  REQUIRED_VERIFICATION_DOCUMENTS,
  type Hotel,
  type VerificationDraft,
  type VerificationRequest,
} from '@stayreco/shared';
import { Button, buttonVariants } from '@/components/ui/button';
import { useAuthStore } from '@/lib/auth-store';
import { cn } from '@/lib/utils';
import {
  useHotel,
  useVerificationDraft,
  useVerificationRequest,
  useVerificationRequests,
} from '../api/partner-queries';
import {
  EmptyPanel,
  ErrorPanel,
  LoadingPanel,
  PartnerPanel,
  PartnerTitle,
  StatusBadge,
  SuspendedBanner,
  useConfirmDiscard,
  usePartnerHotel,
} from '../components';
import {
  documentTypeLabels,
  formatDateTime,
  hotelBadge,
  verificationFieldLabel,
  verificationStatusLabels,
  verificationTypeLabels,
} from '../lib/labels';
import { CreateHotelDialog } from './CreateHotelDialog';
import { DocumentLink } from './DocumentLink';
import { DraftSubmission } from './DraftSubmission';
import { ImportHotelDialog } from './ImportHotelDialog';
import { ListingJourney } from './ListingJourney';
import { PublicationPanel } from './PublicationPanel';
import { VerificationWizard } from './VerificationWizard';

export default function PartnerVerification() {
  const { hotel, hotels, isLoading, error, refetch, isSuspended } = usePartnerHotel();
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  // Any partner may add a hotel; one who is only staff of every listed hotel is not a hotel owner.
  const canCreate = !isSuspended && (hotels.length === 0 || hotels.some((item) => item.myRole === 'OWNER'));

  return (
    <div className="space-y-6">
      <PartnerTitle
        title="Hồ sơ pháp lý"
        description="Thêm khách sạn, gửi hồ sơ pháp lý và theo dõi kết quả thẩm định để bắt đầu mở bán trên StayReco."
        action={
          canCreate &&
          hotels.length > 0 && (
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={() => setImportOpen(true)}>
                <FileSpreadsheet />
                Nhập từ Excel
              </Button>
              <Button onClick={() => setCreateOpen(true)}>
                <Plus />
                Thêm khách sạn
              </Button>
            </div>
          )
        }
      />
      {isSuspended && <SuspendedBanner />}
      {isLoading ? (
        <LoadingPanel />
      ) : error ? (
        <ErrorPanel error={error} onRetry={refetch} />
      ) : !hotel || hotels.length === 0 ? (
        <OnboardingPanel
          canCreate={canCreate}
          onCreate={() => setCreateOpen(true)}
          onImport={() => setImportOpen(true)}
        />
      ) : (
        <VerificationWorkspace key={hotel.id} hotelId={hotel.id} />
      )}
      <CreateHotelDialog open={createOpen} onOpenChange={setCreateOpen} />
      <ImportHotelDialog open={importOpen} onOpenChange={setImportOpen} />
    </div>
  );
}

const onboardingSteps: Array<{ icon: LucideIcon; title: string; description: string }> = [
  { icon: Building2, title: 'Thêm khách sạn', description: 'Tên, địa chỉ và thông tin liên hệ. Khoảng 2 phút.' },
  { icon: PencilLine, title: 'Hoàn thiện thông tin', description: 'Tiện ích, chính sách, hình ảnh và các loại phòng.' },
  { icon: ShieldCheck, title: 'Gửi hồ sơ xác minh', description: 'Giấy tờ pháp lý và tài khoản nhận tiền đối soát.' },
];

/** First visit: explains the whole path before asking for anything. */
function OnboardingPanel({
  canCreate,
  onCreate,
  onImport,
}: {
  canCreate: boolean;
  onCreate: () => void;
  onImport: () => void;
}) {
  return (
    <PartnerPanel className="overflow-hidden p-0">
      <div className="bg-primary/5 px-5 py-8 text-center sm:px-8">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-primary text-primary-foreground">
          <Building2 size={26} />
        </span>
        <h2 className="mt-4 text-xl font-bold text-primary">Đưa khách sạn của bạn lên StayReco</h2>
        <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground">
          Chỉ với 3 bước. Bạn có thể lưu và quay lại bất cứ lúc nào, khách sạn chỉ hiển thị với khách sau khi hồ sơ
          được duyệt và bạn mở bán.
        </p>
        {canCreate && (
          <>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <Button size="lg" onClick={onCreate}>
                <Plus />
                Thêm khách sạn đầu tiên
              </Button>
              <Button size="lg" variant="outline" onClick={onImport}>
                <FileSpreadsheet />
                Nhập từ file Excel
              </Button>
            </div>
            <p className="mx-auto mt-3 max-w-md text-xs text-muted-foreground">
              Có nhiều loại phòng? Điền một file Excel để tạo khách sạn, loại phòng, phòng và hồ sơ xác minh cùng lúc.
            </p>
          </>
        )}
      </div>
      <ol className="grid gap-4 p-5 sm:grid-cols-3 sm:p-6">
        {onboardingSteps.map((step, index) => (
          <li key={step.title} className="flex gap-3 rounded-xl border border-border/70 p-4">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <step.icon size={18} />
            </span>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Bước {index + 1}</p>
              <strong className="block text-sm text-primary">{step.title}</strong>
              <p className="mt-1 text-xs text-muted-foreground">{step.description}</p>
            </div>
          </li>
        ))}
      </ol>
    </PartnerPanel>
  );
}

function VerificationWorkspace({ hotelId }: { hotelId: string }) {
  const { canEdit } = usePartnerHotel();
  const email = useAuthStore((state) => state.user?.email ?? '');
  const hotelQuery = useHotel(hotelId);
  const requestsQuery = useVerificationRequests(hotelId);
  const [wizardOpen, setWizardOpen] = useState(false);
  const confirmDiscard = useConfirmDiscard();
  const requests = requestsQuery.data ?? [];
  const latest = requests[0];
  const needsResubmit = latest && (latest.status === 'NEEDS_REVISION' || latest.status === 'REJECTED');
  // An update starts from what StayReco approved last; the partner only types over what changed.
  const approved = requests.find((request) => request.status === 'APPROVED');
  const isUpdate = !needsResubmit && wizardOpen;
  // The history masks account and ID numbers; the detail is fetched to pre-fill the form.
  const prefillSource = needsResubmit ? latest : isUpdate ? approved : undefined;
  const previousQuery = useVerificationRequest(prefillSource?.id);
  const [importOpen, setImportOpen] = useState(false);
  const [useForm, setUseForm] = useState(false);
  // What an Excel import kept; only for a first request, a re-submission starts from the previous one.
  const isDraftHotel = hotelQuery.data?.status === 'DRAFT';
  const draftQuery = useVerificationDraft(canEdit && isDraftHotel && !needsResubmit ? hotelId : undefined);
  const draftData = draftQuery.data;
  // Imported answers, or documents already added: the draft is the way to submit, the form stays one click away.
  const hasDraft = !!draftData && (!!draftData.updatedAt || draftData.documents.length > 0);
  const draft = draftData?.updatedAt ? draftData : undefined;

  if (hotelQuery.isLoading || requestsQuery.isLoading) return <LoadingPanel rows={4} />;
  if (hotelQuery.error || !hotelQuery.data) {
    return <ErrorPanel error={hotelQuery.error} onRetry={() => void hotelQuery.refetch()} />;
  }
  if (requestsQuery.error) return <ErrorPanel error={requestsQuery.error} onRetry={() => void requestsQuery.refetch()} />;

  const hotel = hotelQuery.data;
  const isPending = latest?.status === 'PENDING';
  const canSubmit = canEdit && !isPending && hotel.status !== 'SUSPENDED';
  // A draft hotel, or one sent back for changes, goes straight to the form; an active hotel opens it on demand (UPDATE).
  const showWizard = canSubmit && (hotel.status === 'DRAFT' || needsResubmit || wizardOpen);

  return (
    <div className="space-y-5">
      <ListingJourney hotel={hotel} latest={latest} />
      <PublicationPanel hotel={hotel} />
      <section className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          <StatusPanel hotel={hotel} latest={latest} canEdit={canEdit} />
          {showWizard ? (
            previousQuery.isLoading || draftQuery.isLoading ? (
              <LoadingPanel rows={4} />
            ) : prefillSource && previousQuery.error ? (
              // Never open an empty form in place of the stored answers: the partner would retype everything.
              <ErrorPanel error={previousQuery.error} onRetry={() => void previousQuery.refetch()} />
            ) : hasDraft && draftData && !needsResubmit && !useForm ? (
              <DraftSubmission
                hotelId={hotel.id}
                draft={draftData}
                onReimport={() => setImportOpen(true)}
                onUseForm={() => setUseForm(true)}
              />
            ) : (
              <>
                {!needsResubmit && hasDraft && draftData && (
                  <ImportedDraftNotice draft={draftData} onBack={() => setUseForm(false)} />
                )}
                {isUpdate && (
                  <UpdateNotice
                    approvedAt={previousQuery.data?.reviewedAt ?? null}
                    onClose={() =>
                      void confirmDiscard().then((proceed) => {
                        if (proceed) setWizardOpen(false);
                      })
                    }
                  />
                )}
                <VerificationWizard
                  // A new import replaces the draft: start the form again from it.
                  key={`${latest?.id ?? 'first'}-${draft?.updatedAt ?? ''}`}
                  hotel={hotel}
                  email={email}
                  previous={previousQuery.data}
                  draft={needsResubmit ? undefined : draft}
                  onSubmitted={() => setWizardOpen(false)}
                />
              </>
            )
          ) : (
            canSubmit &&
            hotel.status === 'ACTIVE' && (
              <PartnerPanel className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center">
                <p className="flex-1 text-sm text-muted-foreground">
                  Thông tin pháp lý hoặc tài khoản thụ hưởng thay đổi? Gửi hồ sơ cập nhật để StayReco thẩm định lại.
                </p>
                <Button variant="outline" onClick={() => setWizardOpen(true)}>
                  <ShieldCheck />
                  Gửi hồ sơ cập nhật
                </Button>
              </PartnerPanel>
            )
          )}
        </div>
        <aside className="space-y-5">
          {canEdit && hotel.status === 'DRAFT' && <ReimportPanel onOpen={() => setImportOpen(true)} />}
          {(hotel.status === 'DRAFT' || needsResubmit) && <PreparePanel />}
          <HistoryPanel requests={requests} />
        </aside>
      </section>
      {canEdit && hotel.status === 'DRAFT' && (
        <ImportHotelDialog
          open={importOpen}
          onOpenChange={setImportOpen}
          hotel={{ id: hotel.id, name: hotel.name }}
        />
      )}
    </div>
  );
}

/**
 * The form chosen over the draft: says where the prefilled answers come from, and that the draft's documents are not
 * carried over (the form uploads its own files; sending it clears the draft).
 */
function ImportedDraftNotice({ draft, onBack }: { draft: VerificationDraft; onBack: () => void }) {
  return (
    <StatusMessage tone="info" icon={FileSpreadsheet} title="Đang điền bằng form">
      {draft.updatedAt && (
        <>Thông tin pháp nhân, tài khoản và cơ sở được điền sẵn từ file nhập lúc {formatDateTime(draft.updatedAt)}. </>
      )}
      {draft.documents.length > 0 && (
        <>Giấy tờ đã tải vào hồ sơ Excel không dùng được trong form, bạn cần tải lại ở bước Tài liệu. </>
      )}
      Gửi bằng form sẽ thay thế hồ sơ Excel.
      {draft.missing.length > 0 && draft.updatedAt && (
        <span className="mt-1 block">
          File còn thiếu: <strong>{draft.missing.map(verificationFieldLabel).join(', ')}</strong>.
        </span>
      )}
      <Button variant="outline" size="sm" className="mt-3" onClick={onBack}>
        <FileSpreadsheet />
        Quay lại hồ sơ từ Excel
      </Button>
    </StatusMessage>
  );
}

/** An update of an active hotel: the form holds the approved answers and files, and can be closed without sending. */
function UpdateNotice({ approvedAt, onClose }: { approvedAt: string | null; onClose: () => void }) {
  return (
    <PartnerPanel className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-info-soft text-info">
        <PencilLine size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="font-bold text-primary">Cập nhật hồ sơ xác minh</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Thông tin và giấy tờ của hồ sơ đã duyệt{approvedAt ? ` (${formatDateTime(approvedAt)})` : ''} đã được điền
          sẵn. Chỉ sửa những mục thay đổi rồi gửi. Việc mở bán không bị ảnh hưởng trong lúc StayReco thẩm định.
        </p>
      </div>
      <Button variant="outline" onClick={onClose}>
        Đóng
      </Button>
    </PartnerPanel>
  );
}

/** While the hotel is a draft, the workbook can be corrected and imported again over it. */
function ReimportPanel({ onOpen }: { onOpen: () => void }) {
  return (
    <PartnerPanel className="p-5">
      <FileSpreadsheet className="text-primary" size={20} />
      <h2 className="mt-3 font-bold text-primary">Sửa hàng loạt bằng Excel</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Khi khách sạn còn là bản nháp, bạn có thể sửa file Excel và nhập lại để cập nhật thông tin, loại phòng, phòng
        và hồ sơ xác minh cùng lúc.
      </p>
      <Button variant="outline" size="sm" className="mt-4" onClick={onOpen}>
        <FileSpreadsheet />
        Nhập lại từ Excel
      </Button>
    </PartnerPanel>
  );
}

function StatusPanel({ hotel, latest, canEdit }: { hotel: Hotel; latest?: VerificationRequest; canEdit: boolean }) {
  const hotelStatus = hotelBadge(hotel);

  return (
    <PartnerPanel className="space-y-4 p-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <Building2 size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-bold text-primary">{hotel.name}</h2>
          <p className="truncate text-xs text-muted-foreground">
            {hotel.address}, {hotel.city}
          </p>
        </div>
        <StatusBadge tone={hotelStatus.tone}>{hotelStatus.label}</StatusBadge>
        {canEdit && (
          <Link href="/partner/hotel" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            <PencilLine />
            Sửa thông tin
          </Link>
        )}
      </div>
      {!latest ? (
        <StatusMessage tone="info" icon={FileCheck2} title="Bước tiếp theo: gửi hồ sơ xác minh">
          Điền 4 bước bên dưới, khoảng 10 phút. Sau khi được duyệt, bạn mở bán ngay hoặc lên lịch để
          khách tìm thấy và đặt phòng.
        </StatusMessage>
      ) : latest.status === 'PENDING' ? (
        <StatusMessage tone="warning" icon={Clock3} title="Hồ sơ đang được thẩm định">
          {verificationTypeLabels[latest.requestType]} gửi lúc {formatDateTime(latest.submittedAt)}. Thường mất 1–3 ngày
          làm việc, kết quả được gửi qua email. Trong lúc chờ, bạn vẫn có thể hoàn thiện phòng và hình ảnh.
        </StatusMessage>
      ) : latest.status === 'APPROVED' ? (
        <StatusMessage tone="success" icon={ShieldCheck} title="Hồ sơ đã được duyệt">
          Duyệt lúc {formatDateTime(latest.reviewedAt)}.
          {hotel.status === 'ACTIVE' && !hotel.isPublished && (
            <>
              {' '}
              {hotel.publishAt
                ? `Khách sạn sẽ mở bán lúc ${formatDateTime(hotel.publishAt)}.`
                : 'Bước tiếp theo: mở bán khách sạn để khách tìm thấy và đặt phòng.'}
            </>
          )}
        </StatusMessage>
      ) : (
        <StatusMessage
          tone="danger"
          icon={TriangleAlert}
          title={latest.status === 'REJECTED' ? 'Hồ sơ bị từ chối' : 'StayReco yêu cầu bổ sung hồ sơ'}
        >
          {latest.reason && (
            <span className="mb-2 block whitespace-pre-line rounded-lg bg-card/70 p-3 text-foreground">
              <span className="mb-1 block text-xs font-semibold text-danger">
                Lý do ({formatDateTime(latest.reviewedAt)})
              </span>
              {latest.reason}
            </span>
          )}
          Thông tin cũ đã được điền sẵn. Chỉnh sửa theo góp ý, tải lại tài liệu và gửi hồ sơ mới bên dưới.
        </StatusMessage>
      )}
    </PartnerPanel>
  );
}

const messageTones = {
  info: 'bg-info-soft text-info',
  warning: 'bg-warning-soft text-warning',
  success: 'bg-success-soft text-success',
  danger: 'bg-danger-soft text-danger',
} as const;

function StatusMessage({
  tone,
  icon: Icon,
  title,
  children,
}: {
  tone: keyof typeof messageTones;
  icon: LucideIcon;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div role="status" className={cn('flex items-start gap-3 rounded-xl p-4 text-sm', messageTones[tone])}>
      <Icon size={18} className="mt-0.5 shrink-0" />
      <div className="min-w-0">
        <strong className="block">{title}</strong>
        <div className="mt-1 opacity-90">{children}</div>
      </div>
    </div>
  );
}

/** What to have at hand before starting the form, so the partner does not stop halfway. */
function PreparePanel() {
  return (
    <PartnerPanel className="p-5">
      <Landmark className="text-primary" size={20} />
      <h2 className="mt-3 font-bold text-primary">Chuẩn bị trước khi gửi</h2>
      <p className="mt-1 text-xs text-muted-foreground">Bản scan hoặc ảnh chụp rõ nét, PDF/JPG/PNG tối đa 10 MB.</p>
      <ul className="mt-4 space-y-2.5 text-sm">
        {REQUIRED_VERIFICATION_DOCUMENTS.map((type) => (
          <li key={type} className="flex items-start gap-2">
            <FileCheck2 size={16} className="mt-0.5 shrink-0 text-primary" />
            {documentTypeLabels[type]}
          </li>
        ))}
        <li className="flex items-start gap-2">
          <FileCheck2 size={16} className="mt-0.5 shrink-0 text-primary" />
          Mã số thuế, thông tin người đại diện
        </li>
        <li className="flex items-start gap-2">
          <FileCheck2 size={16} className="mt-0.5 shrink-0 text-primary" />
          Tài khoản ngân hàng nhận tiền đối soát
        </li>
      </ul>
    </PartnerPanel>
  );
}

function HistoryPanel({ requests }: { requests: VerificationRequest[] }) {
  if (requests.length === 0) {
    return <EmptyPanel icon={FileText} title="Chưa có lịch sử" description="Các hồ sơ đã gửi và kết quả thẩm định sẽ hiển thị tại đây." />;
  }

  return (
    <PartnerPanel className="p-5">
      <h2 className="font-bold text-primary">Lịch sử hồ sơ</h2>
      <ol className="mt-4 space-y-4">
        {requests.map((request) => {
          const status = verificationStatusLabels[request.status];
          return (
            <li key={request.id} className="space-y-2 border-l-2 border-border pl-3">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-sm text-primary">{verificationTypeLabels[request.requestType]}</strong>
                <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
              </div>
              <p className="text-xs text-muted-foreground">
                Gửi {formatDateTime(request.submittedAt)}
                {request.reviewedAt && ` · Xử lý ${formatDateTime(request.reviewedAt)}`}
              </p>
              {request.reason && <p className="whitespace-pre-line text-xs text-foreground">{request.reason}</p>}
              {request.beneficiary && (
                <p className="text-xs text-muted-foreground">
                  {request.beneficiary.bankName} · {request.beneficiary.accountNumber}
                </p>
              )}
              <ul className="space-y-1">
                {request.documents.map((document) => (
                  <li key={document.id}>
                    <DocumentLink documentId={document.id} label={documentTypeLabels[document.documentType]} />
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ol>
    </PartnerPanel>
  );
}
