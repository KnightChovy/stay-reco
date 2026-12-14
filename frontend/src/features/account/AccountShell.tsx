'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';
import { NoticeContext } from '@/components/common/NoticeProvider';
import { NoticeIcon, noticeTones, type NoticeTone } from '@/components/common/NoticeToast';
import { Toast, ToastClose, ToastContent, ToastDescription, ToastPortal, ToastProvider, ToastTitle, ToastViewport, toast, useToastManager } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import AccountSubNav, { ACCOUNT_TABS } from './AccountSubNav';

function AccountToasts() {
  const { toasts } = useToastManager();
  return toasts.map((item) => {
    // `notify` below only sends these three types.
    const tone = (item.type ?? 'info') as NoticeTone;
    const { box, text } = noticeTones[tone];
    return (
      <Toast key={item.id} toast={item} className={box}>
        <ToastContent>
          <NoticeIcon tone={tone} />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <ToastTitle className={cn('font-semibold', text)} />
            <ToastDescription className="text-foreground" />
          </div>
          <ToastClose className={cn('hover:bg-card/70', text)} />
        </ToastContent>
      </Toast>
    );
  });
}

/** Components shared with the portals (disputes) call `useNotice`; here it answers with the account toasts. */
const accountNotice = {
  showNotice: (message: string, tone: NoticeTone = 'success') => {
    notify[tone](message);
  },
};

/**
 * Everything the /account pages share, once: the site header, the account tab bar on the top-level pages (a booking's
 * own pages navigate with their breadcrumb instead), the page background, the footer and the toasts.
 * The toasts sit in the bottom corner beside the floating AI button; under `lg`, above it and the fixed action bars.
 */
export function AccountShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isTopLevel = ACCOUNT_TABS.some((tab) => tab.href === pathname);

  return (
    <ToastProvider toastManager={toast}>
      <div className="flex min-h-screen flex-col bg-background font-sans text-foreground antialiased">
        <div className="contents print:hidden">
          <Header />
          {isTopLevel && <AccountSubNav />}
        </div>
        <main className="w-full flex-1">
          <NoticeContext.Provider value={accountNotice}>{children}</NoticeContext.Provider>
        </main>
        <div className="contents print:hidden">
          <Footer />
        </div>
      </div>
      <ToastPortal>
        <ToastViewport className="bottom-24 z-60 sm:bottom-24 lg:right-24 lg:bottom-6">
          <AccountToasts />
        </ToastViewport>
      </ToastPortal>
    </ToastProvider>
  );
}

/** Short confirmations for the account pages, e.g. `notify.success('Đã lưu')`. */
export const notify = {
  success: (title: string, description?: string) => toast.add({ title, description, type: 'success', timeout: 3500 }),
  error: (title: string, description?: string) => toast.add({ title, description, type: 'error', timeout: 6000 }),
  info: (title: string, description?: string) => toast.add({ title, description, type: 'info', timeout: 3500 }),
};

/**
 * The title block of an account page: an optional eyebrow, the h1, one line of description and the page's actions
 * (an `ActionBar`, never a row of equal buttons).
 */
export function AccountPageHeader({
  eyebrow,
  title,
  description,
  actions,
  children,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        {eyebrow && <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{eyebrow}</p>}
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">{description}</p>}
        {children}
      </div>
      {actions}
    </div>
  );
}

/** Page widths: `wide` for lists and booking pages, `narrow` for forms. */
export const accountContainer = {
  wide: 'mx-auto w-full max-w-marketplace px-4 py-6 sm:px-6 sm:py-8',
  narrow: 'mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 sm:py-8',
} as const;
