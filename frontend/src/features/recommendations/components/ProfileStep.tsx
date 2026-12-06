"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Gender, updateProfileSchema, type Account } from "@stayreco/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ErrorState, LoadingState } from "@/components/common/StateViews";
import { cn } from "@/lib/utils";
import {
  getApiErrorMessage,
  getApiFieldErrors,
  validateWith,
  type FieldErrors,
} from "@/lib/api-error";
import {
  useMe,
  useUpdateProfile,
} from "@/features/account/api/account-queries";
import { DateInput } from "@/features/partner/components/DateTimeInputs";
import { todayInVietnam } from "@/features/partner/lib/dates";

/** The earliest date of birth `PATCH /me/profile` accepts. */
const MIN_DATE_OF_BIRTH = "1900-01-01";

const GENDERS: Array<{ value: Gender; labelKey: string }> = [
  { value: Gender.MALE, labelKey: "profileStep.genderMale" },
  { value: Gender.FEMALE, labelKey: "profileStep.genderFemale" },
  { value: Gender.OTHER, labelKey: "profileStep.genderOther" },
];

/** First onboarding step: phone and date of birth are required, gender and nationality optional (`PATCH /me/profile`). */
export function ProfileStep({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation("recommendations");
  const me = useMe();
  if (me.isLoading) return <LoadingState rows={2} label={t("profileStep.loading")} />;
  if (!me.data)
    return (
      <ErrorState
        title={t("profileStep.loadError")}
        error={me.error}
        onRetry={() => void me.refetch()}
      />
    );
  return <ProfileForm key={me.data.id} account={me.data} onDone={onDone} />;
}

function ProfileForm({
  account,
  onDone,
}: {
  account: Account;
  onDone: () => void;
}) {
  const profile =
    account.profile && "gender" in account.profile ? account.profile : null;
  const [form, setForm] = useState({
    phone: account.phone ?? "",
    dateOfBirth: profile?.dateOfBirth ?? "",
    gender: (profile?.gender ?? "") as Gender | "",
    // Most guests are Vietnamese; filled in so the group the recommendations start from is known (it can be changed).
    nationality: profile?.nationality ?? "Việt Nam",
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const { t } = useTranslation("recommendations");
  const update = useUpdateProfile();
  const today = todayInVietnam();

  const set = <K extends keyof typeof form>(
    key: K,
    value: (typeof form)[K],
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: "" }));
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (update.isPending) return;
    const phone = form.phone.replace(/\s/g, "");
    const missing: FieldErrors = {};
    if (!phone) missing.phone = t("profileStep.phoneRequired");
    if (!form.dateOfBirth) missing.dateOfBirth = t("profileStep.dobRequired");
    if (Object.keys(missing).length) return setErrors(missing);
    const parsed = validateWith(updateProfileSchema, {
      phone,
      dateOfBirth: form.dateOfBirth,
      gender: form.gender || null,
      nationality: form.nationality.trim() || null,
    });
    if (parsed.errors) return setErrors(parsed.errors);
    update.mutate(parsed.data, {
      onSuccess: onDone,
      onError: (err) => setErrors(getApiFieldErrors(err)),
    });
  };

  return (
    <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
      {/* `content-start`: the rows keep their own height at the top; stretched over the dialog's fixed height they
          drifted apart with a large gap between them. */}
      <div className="grid min-h-0 flex-1 content-start gap-x-4 gap-y-5 overflow-y-auto px-5 py-4 sm:grid-cols-2 sm:px-6">
        <Field id="phone" label={t("profileStep.phone")} error={errors.phone}>
          <Input
            id="phone"
            type="tel"
            placeholder="0912345678"
            autoComplete="tel"
            value={form.phone}
            onChange={(e) => set("phone", e.target.value)}
            aria-invalid={!!errors.phone}
            className="h-11"
          />
        </Field>
        <Field id="dateOfBirth" label={t("profileStep.dob")} error={errors.dateOfBirth}>
          <DateInput
            id="dateOfBirth"
            value={form.dateOfBirth}
            onChange={(value) => set("dateOfBirth", value)}
            min={MIN_DATE_OF_BIRTH}
            max={today}
            defaultMonth={`${Number(today.slice(0, 4)) - 25}-01-01`}
            yearPicker
            showToday={false}
            invalid={!!errors.dateOfBirth}
            className="h-11"
          />
        </Field>
        <Field id="gender" label={t("profileStep.gender")} error={errors.gender}>
          <div role="radiogroup" aria-label={t("profileStep.genderAria")} className="flex gap-2">
            {GENDERS.map((g) => (
              <button
                key={g.value}
                type="button"
                role="radio"
                aria-checked={form.gender === g.value}
                onClick={() =>
                  set("gender", form.gender === g.value ? "" : g.value)
                }
                className={cn(
                  "min-h-10 flex-1 rounded-full border px-3 text-sm font-semibold transition-colors",
                  form.gender === g.value
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-muted/40 text-muted-foreground hover:bg-muted",
                )}
              >
                {t(g.labelKey)}
              </button>
            ))}
          </div>
        </Field>
        <Field id="nationality" label={t("profileStep.nationality")} error={errors.nationality}>
          <Input
            id="nationality"
            placeholder={t("profileStep.nationalityPlaceholder")}
            autoComplete="country-name"
            value={form.nationality}
            onChange={(e) => set("nationality", e.target.value)}
            aria-invalid={!!errors.nationality}
            className="h-11"
          />
        </Field>
      </div>
      <div className="border-t border-border px-5 py-3 sm:px-6">
        {update.error && (
          <p role="alert" className="mb-2 text-sm text-destructive">
            {getApiErrorMessage(update.error)}
          </p>
        )}
        <div className="flex justify-end">
          <Button
            type="submit"
            className="h-10 gap-1.5 px-5"
            disabled={update.isPending}
          >
            {update.isPending && (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            )}
            {t("profileStep.continue")}
          </Button>
        </div>
      </div>
    </form>
  );
}

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-sm font-semibold">
        {label}
      </Label>
      {children}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
