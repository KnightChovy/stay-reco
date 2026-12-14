"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { NoticeToast, type NoticeTone } from "@/components/common/NoticeToast";

type NoticeContextValue = {
  /** Toast for the outcome of an action; a new one replaces the one on screen. */
  showNotice: (message: string, tone?: NoticeTone) => void;
};

type Notice = { message: string; tone: NoticeTone; id: number };

/** Exported for the customer account area, which answers `showNotice` with its own stacked toasts. */
export const NoticeContext = createContext<NoticeContextValue | null>(null);

/** Holds the toast of a portal (partner, manager, staff, admin), so it outlives the dialog or row that caused it. */
export function NoticeProvider({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const showNotice = useCallback(
    (message: string, tone: NoticeTone = "success") => setNotice({ message, tone, id: Date.now() }),
    [],
  );
  const value = useMemo(() => ({ showNotice }), [showNotice]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), notice.tone === "error" ? 8000 : 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  return (
    <NoticeContext.Provider value={value}>
      {children}
      {notice && (
        <NoticeToast key={notice.id} message={notice.message} tone={notice.tone} onClose={() => setNotice(null)} />
      )}
    </NoticeContext.Provider>
  );
}

export function useNotice() {
  const context = useContext(NoticeContext);
  if (!context) throw new Error("useNotice must be used within NoticeProvider");
  return context;
}
