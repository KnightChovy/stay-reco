"use client";

import { useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import Image from "next/image";
import { UPLOAD_RULES, updateProfileSchema, type Account, type PartnerStatus, type UpdateProfileInput } from "@stayreco/shared";
import {
  AlertTriangle,
  Building,
  CalendarClock,
  Camera,
  CheckCircle2,
  Loader2,
  LogIn,
  Mail,
  Phone,
  Save,
  ShieldCheck,
  Trash2,
  User,
  type LucideIcon,
} from "lucide-react";
import { ErrorState } from "@/components/common/StateViews";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { ChangePasswordCard, SessionsCard, type SuccessNotice } from "@/features/account/SecurityCards";
import { useMe, useRemoveAvatar, useSessions, useUpdateProfile, useUploadAvatar } from "@/features/account/api/account-queries";
import { formatDateTime } from "@/features/stays/lib/format";
import { getApiErrorMessage, getApiFieldErrors, validateWith, type FieldErrors } from "@/lib/api-error";
import { cn } from "@/lib/utils";

/**
 * The profile page of the partner and manager portals (`/partner/profile`, `/manager/profile`): who is signed in,
 * the avatar, the contact details `PATCH /me/profile` takes for the role, the password and the signed-in devices.
 * Each portal passes its own notice (its toast) and, for the partner, the hotels under `aside`.
 */
export type PortalNotice = (message: string, tone: "success" | "error") => void;

type Tone = "success" | "warning" | "danger" | "muted";

const toneClass: Record<Tone, string> = {
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
  muted: "bg-muted text-muted-foreground",
};

const accountStatus: Record<Account["status"], { label: string; tone: Tone }> = {
  ACTIVE: { label: "Tài khoản đang hoạt động", tone: "success" },
  PENDING_VERIFICATION: { label: "Chưa xác thực email", tone: "warning" },
  INVITED: { label: "Chưa nhận lời mời", tone: "warning" },
  SUSPENDED: { label: "Tài khoản bị khoá", tone: "danger" },
  DEACTIVATED: { label: "Tài khoản đã tắt", tone: "muted" },
  DELETED: { label: "Tài khoản đã xoá", tone: "muted" },
};

const partnerStatus: Record<PartnerStatus, { label: string; tone: Tone; note?: string }> = {
  PENDING: {
    label: "Đối tác chờ duyệt",
    tone: "warning",
    note: "StayReco đang thẩm định hồ sơ đối tác. Khách sạn mở bán sau khi hồ sơ xác minh được duyệt.",
  },
  APPROVED: { label: "Đối tác đã duyệt", tone: "success" },
  REJECTED: {
    label: "Hồ sơ đối tác bị từ chối",
    tone: "danger",
    note: "Xem lý do và gửi lại ở “Hồ sơ & xác minh”.",
  },
  SUSPENDED: {
    label: "Đối tác bị tạm ngưng",
    tone: "danger",
    note: "Bạn vẫn xem được dữ liệu nhưng không thể thay đổi. Liên hệ StayReco để được mở lại.",
  },
};

type ProfileForm = { fullName: string; phone: string; companyName: string };

function partnerProfile(account: Account) {
  const profile = account.profile;
  return profile && "partnerName" in profile ? profile : null;
}

function toForm(account: Account): ProfileForm {
  return {
    fullName: account.fullName,
    phone: account.phone ?? "",
    companyName: partnerProfile(account)?.partnerName ?? "",
  };
}

function initialsOf(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(-2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

function formatJoined(iso: string) {
  return new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));
}

export function PortalProfile({
  roleLabel,
  onNotice,
  aside,
}: {
  /** What the account is in this portal, e.g. "Chủ cơ sở" or "Quản lý nền tảng". */
  roleLabel: string;
  onNotice: PortalNotice;
  /** Extra cards under the identity card, e.g. the partner's hotels. */
  aside?: ReactNode;
}) {
  const me = useMe();
  const sessions = useSessions();
  const account = me.data;
  const success: SuccessNotice = (title, description) => onNotice(description ? `${title} ${description}` : title, "success");

  if (me.isLoading) {
    return (
      <div className="grid gap-5 xl:grid-cols-[340px_minmax(0,1fr)]" aria-busy="true" aria-label="Đang tải hồ sơ">
        <Skeleton className="h-96 w-full rounded-2xl" />
        <div className="space-y-5">
          <Skeleton className="h-72 w-full rounded-2xl" />
          <Skeleton className="h-64 w-full rounded-2xl" />
        </div>
      </div>
    );
  }

  if (!account) {
    return <ErrorState title="Không tải được hồ sơ" error={me.error} onRetry={() => void me.refetch()} />;
  }

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[340px_minmax(0,1fr)]">
      <div className="space-y-5 xl:sticky xl:top-24">
        <IdentityCard account={account} roleLabel={roleLabel} onNotice={onNotice} />
        {aside}
      </div>

      <div className="min-w-0 space-y-5">
        <ProfileDetailsCard key={account.id} account={account} onNotice={onNotice} />
        <ChangePasswordCard onSuccess={success} className="shadow-card sm:p-6" />
        <SessionsCard sessionsQuery={sessions} onSuccess={success} className="shadow-card sm:p-6" />
      </div>
    </div>
  );
}

function IdentityCard({ account, roleLabel, onNotice }: { account: Account; roleLabel: string; onNotice: PortalNotice }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const uploadAvatar = useUploadAvatar();
  const removeAvatar = useRemoveAvatar();
  const busy = uploadAvatar.isPending || removeAvatar.isPending;
  const partner = partnerProfile(account);
  const status = accountStatus[account.status];
  const partnerState = partner ? partnerStatus[partner.status] : null;
  const maxMb = UPLOAD_RULES.image.maxBytes / 1024 / 1024;

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setAvatarError(null);
    if (!(UPLOAD_RULES.image.mimeTypes as readonly string[]).includes(file.type)) {
      setAvatarError("Chỉ nhận ảnh JPG, PNG hoặc WebP.");
      return;
    }
    if (file.size > UPLOAD_RULES.image.maxBytes) {
      setAvatarError(`Ảnh tối đa ${maxMb} MB.`);
      return;
    }
    uploadAvatar.mutate(file, {
      onSuccess: () => onNotice("Đã cập nhật ảnh đại diện.", "success"),
      onError: (err) => setAvatarError(getApiErrorMessage(err)),
    });
  };

  const handleRemove = () => {
    setAvatarError(null);
    removeAvatar.mutate(undefined, {
      onSuccess: () => onNotice("Đã gỡ ảnh đại diện.", "success"),
      onError: (err) => setAvatarError(getApiErrorMessage(err)),
    });
  };

  const facts: Array<{ icon: LucideIcon; label: string; value: string }> = [
    { icon: CalendarClock, label: "Thành viên từ", value: formatJoined(account.createdAt) },
    { icon: LogIn, label: "Đăng nhập gần nhất", value: formatDateTime(account.lastLoginAt) },
    {
      icon: ShieldCheck,
      label: "Email xác thực",
      value: account.emailVerifiedAt ? formatDateTime(account.emailVerifiedAt) : "Chưa xác thực",
    },
  ];

  return (
    <Card className="gap-0 overflow-hidden rounded-2xl p-0 shadow-card">
      {/* A tinted band behind the avatar gives the card a head without an image. */}
      <div className="h-20 bg-linear-to-br from-primary/15 via-primary/5 to-transparent" aria-hidden />
      <div className="-mt-12 flex flex-col items-center px-5 pb-5 text-center">
        <div className="relative">
          {account.avatarUrl ? (
            <Image
              src={account.avatarUrl}
              alt={`Ảnh đại diện của ${account.fullName}`}
              width={96}
              height={96}
              className="size-24 rounded-full object-cover ring-4 ring-card"
            />
          ) : (
            <div className="flex size-24 items-center justify-center rounded-full bg-primary text-2xl font-bold text-primary-foreground ring-4 ring-card">
              {initialsOf(account.fullName) || <User className="size-9" aria-hidden />}
            </div>
          )}
          {busy ? (
            <span className="absolute inset-0 flex items-center justify-center rounded-full bg-card/70">
              <Loader2 className="size-6 animate-spin text-primary" aria-label="Đang xử lý ảnh" />
            </span>
          ) : (
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              aria-label={account.avatarUrl ? "Đổi ảnh đại diện" : "Tải ảnh đại diện"}
              className="absolute right-0 bottom-0 flex size-10 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
            >
              <Camera className="size-4" aria-hidden />
            </button>
          )}
          <input
            ref={fileInput}
            type="file"
            accept={UPLOAD_RULES.image.mimeTypes.join(",")}
            className="hidden"
            onChange={handleFile}
            aria-label="Chọn ảnh đại diện"
          />
        </div>

        <h2 className="mt-3 text-lg font-bold text-foreground">{account.fullName}</h2>
        <p className="text-sm font-semibold text-primary">
          {roleLabel}
          {partner && <span className="font-normal text-muted-foreground"> · {partner.partnerName}</span>}
        </p>
        <p className="mt-1 flex max-w-full items-center gap-1.5 text-sm text-muted-foreground">
          <Mail className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">{account.email}</span>
        </p>

        <div className="mt-3 flex flex-wrap justify-center gap-1.5">
          <Pill tone={status.tone}>{status.label}</Pill>
          {partnerState && <Pill tone={partnerState.tone}>{partnerState.label}</Pill>}
        </div>

        {account.avatarUrl && !busy && (
          <Button type="button" variant="ghost" size="sm" onClick={handleRemove} className="mt-2 text-muted-foreground hover:text-destructive">
            <Trash2 aria-hidden />
            Gỡ ảnh đại diện
          </Button>
        )}
        <p className="mt-1 text-xs text-muted-foreground">JPG, PNG hoặc WebP, tối đa {maxMb} MB.</p>
        {avatarError && (
          <p role="alert" className="mt-1 text-xs font-medium text-destructive">
            {avatarError}
          </p>
        )}
      </div>

      {partnerState?.note && (
        <p role="status" className="mx-5 mb-4 flex items-start gap-2 rounded-lg bg-warning-soft p-3 text-left text-xs leading-5 text-warning">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          {partnerState.note}
        </p>
      )}

      <dl className="divide-y divide-border border-t border-border">
        {facts.map((fact) => {
          const Icon = fact.icon;
          return (
            <div key={fact.label} className="flex items-center gap-3 px-5 py-3">
              <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <dt className="text-sm text-muted-foreground">{fact.label}</dt>
              <dd className="ml-auto text-right text-sm font-semibold text-foreground tabular-nums">{fact.value}</dd>
            </div>
          );
        })}
      </dl>
    </Card>
  );
}

function ProfileDetailsCard({ account, onNotice }: { account: Account; onNotice: PortalNotice }) {
  const isPartner = account.role === "HOTEL_PARTNER";
  const [form, setForm] = useState<ProfileForm>(() => toForm(account));
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const updateProfile = useUpdateProfile();

  const initial = toForm(account);
  const changes: Record<string, string | null> = {};
  if (form.fullName.trim() !== initial.fullName) changes.fullName = form.fullName.trim();
  if (form.phone.trim() !== initial.phone) changes.phone = form.phone.trim() || null;
  if (isPartner && form.companyName.trim() !== initial.companyName) changes.companyName = form.companyName.trim();
  const dirty = Object.keys(changes).length > 0;

  const setField = (key: keyof ProfileForm, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!dirty || updateProfile.isPending) return;
    setFormError(null);
    // The partner's phone is also the contact phone StayReco calls, so it cannot be cleared (docs/api/auth.md).
    if (isPartner && changes.phone === null) {
      setFieldErrors({ phone: "Đối tác cần giữ số điện thoại liên hệ." });
      return;
    }
    const parsed = validateWith(updateProfileSchema, changes as UpdateProfileInput);
    if (parsed.errors) {
      setFieldErrors(parsed.errors);
      return;
    }
    updateProfile.mutate(parsed.data, {
      onSuccess: (updated) => {
        setForm(toForm(updated));
        setFieldErrors({});
        onNotice("Đã lưu thông tin hồ sơ.", "success");
      },
      onError: (err) => {
        setFieldErrors(getApiFieldErrors(err));
        setFormError(getApiErrorMessage(err));
      },
    });
  };

  const handleReset = () => {
    setForm(toForm(account));
    setFieldErrors({});
    setFormError(null);
  };

  return (
    <Card className="gap-0 rounded-2xl p-5 shadow-card sm:p-6">
      <div className="flex items-center gap-3 border-b border-border pb-4">
        <span className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <User className="size-5" aria-hidden />
        </span>
        <div>
          <h2 className="text-lg font-bold text-foreground">Thông tin cá nhân</h2>
          <p className="text-sm text-muted-foreground">
            {isPartner
              ? "Tên, số điện thoại liên hệ và tên đối tác StayReco dùng khi làm việc với bạn."
              : "Tên và số điện thoại hiển thị với đồng nghiệp và trong nhật ký thao tác."}
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5 pt-5" noValidate>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <Field id="fullName" label="Họ và tên" required error={fieldErrors.fullName}>
            <Input
              id="fullName"
              value={form.fullName}
              onChange={(e) => setField("fullName", e.target.value)}
              autoComplete="name"
              aria-invalid={!!fieldErrors.fullName}
              aria-describedby="fullName-hint"
              className="h-11"
              required
            />
          </Field>

          <Field
            id="phone"
            label={isPartner ? "Số điện thoại liên hệ" : "Số điện thoại"}
            required={isPartner}
            error={fieldErrors.phone}
            hint={isPartner ? "StayReco gọi số này khi cần xác nhận về khách sạn hoặc rút tiền." : "Không bắt buộc."}
          >
            <div className="relative">
              <Input
                id="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={form.phone}
                onChange={(e) => setField("phone", e.target.value)}
                placeholder="0901234567"
                aria-invalid={!!fieldErrors.phone}
                aria-describedby="phone-hint"
                className="h-11 pr-10"
              />
              <Phone className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            </div>
          </Field>

          {isPartner && (
            <Field
              id="companyName"
              label="Tên đối tác / doanh nghiệp"
              required
              error={fieldErrors.companyName}
              hint="Hiển thị với StayReco trong hồ sơ đối tác và đối soát. Tên pháp lý của khách sạn nằm trong hồ sơ xác minh."
            >
              <div className="relative">
                <Input
                  id="companyName"
                  value={form.companyName}
                  onChange={(e) => setField("companyName", e.target.value)}
                  autoComplete="organization"
                  aria-invalid={!!fieldErrors.companyName}
                  aria-describedby="companyName-hint"
                  className="h-11 pr-10"
                  required
                />
                <Building className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              </div>
            </Field>
          )}

          <Field
            id="email"
            label="Email đăng nhập"
            hint="Email dùng để đăng nhập, không đổi được tại đây."
            adornment={
              account.emailVerified ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-success">
                  <CheckCircle2 className="size-3.5" aria-hidden /> Đã xác thực
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-warning">
                  <AlertTriangle className="size-3.5" aria-hidden /> Chưa xác thực
                </span>
              )
            }
          >
            <Input
              id="email"
              type="email"
              value={account.email}
              readOnly
              aria-describedby="email-hint"
              className="h-11 bg-muted text-muted-foreground"
            />
          </Field>
        </div>

        <div
          className={cn(
            "flex items-center gap-3 border-t border-border pt-4",
            // Stays in view at the bottom of the screen while there is something to save.
            dirty && "sticky bottom-0 z-10 -mx-5 bg-card px-5 pb-4 sm:-mx-6 sm:px-6",
          )}
        >
          <Button type="submit" disabled={!dirty || updateProfile.isPending} className="h-10 gap-2 px-5 whitespace-nowrap">
            {updateProfile.isPending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
            {updateProfile.isPending ? "Đang lưu…" : "Lưu thay đổi"}
          </Button>
          {dirty && (
            <Button type="button" variant="ghost" onClick={handleReset} disabled={updateProfile.isPending} className="h-10 whitespace-nowrap">
              Huỷ thay đổi
            </Button>
          )}
          {formError && (
            <p role="alert" className="min-w-0 text-sm font-medium text-destructive">
              {formError}
            </p>
          )}
        </div>
      </form>
    </Card>
  );
}

function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold", toneClass[tone])}>{children}</span>;
}

function Field({
  id,
  label,
  required,
  error,
  hint,
  adornment,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  adornment?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex min-h-5 items-center justify-between gap-2">
        <Label htmlFor={id} className="text-sm font-semibold">
          {label} {required && <span className="text-destructive">*</span>}
        </Label>
        {adornment}
      </div>
      {children}
      {error ? (
        <p id={`${id}-hint`} role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-hint`} className="text-xs text-muted-foreground">
            {hint}
          </p>
        )
      )}
    </div>
  );
}
