'use client';

import Link from 'next/link';
import { useTranslation } from 'react-i18next';
import { UserRound } from 'lucide-react';
import { TonePill } from '@/features/booking/components/StatusPill';
import { AccountPageHeader, accountContainer } from '@/features/account/AccountShell';
import { ChangePasswordCard, SessionsCard } from '@/features/account/SecurityCards';
import { useMe, useSessions } from '@/features/account/api/account-queries';
import { cn } from '@/lib/utils';

export default function SecurityPage() {
  const { t } = useTranslation('account');
  const me = useMe();
  const sessions = useSessions();
  const account = me.data;
  const sessionList = sessions.data ?? [];
  const otherSessions = sessionList.filter((session) => !session.current);

  // A status read from the account itself, never a fixed claim.
  const status = !account
    ? null
    : !account.emailVerified
      ? { tone: 'warning' as const, text: t('security.status.emailUnverified') }
      : sessions.isSuccess && otherSessions.length > 0
        ? { tone: 'info' as const, text: t('security.status.otherDevices', { count: otherSessions.length }) }
        : sessions.isSuccess
          ? { tone: 'success' as const, text: t('security.status.onlyThisDevice') }
          : null;

  return (
    <div className={cn(accountContainer.narrow, 'space-y-6')}>
      <AccountPageHeader
        title={t('security.title')}
        description={t('security.description')}
        actions={status && <TonePill tone={status.tone}>{status.text}</TonePill>}
      />

      <ChangePasswordCard />
      <SessionsCard sessionsQuery={sessions} />

      <Link
        href="/account/profile"
        className="flex min-h-12 items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 text-sm shadow-xs transition-colors hover:border-primary/40 hover:bg-primary/5"
      >
        <UserRound className="size-5 shrink-0 text-primary" aria-hidden />
        <span className="min-w-0">
          <span className="block font-semibold text-foreground">{t('security.contact.title')}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {account ? `${account.email} · ${account.phone ?? t('security.contact.noPhone')}` : t('security.contact.manage')}
          </span>
        </span>
      </Link>
    </div>
  );
}
