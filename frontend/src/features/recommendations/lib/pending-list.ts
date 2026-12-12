import { useEffect } from "react";
import { create } from "zustand";

/** How long the pages wait for the model's own list before showing whatever there is. */
export const PENDING_LIST_MS = 45_000;

/**
 * Set when the customer has just finished or skipped onboarding: the model scores them within seconds
 * (`train.py --customer`), so the recommendation pages show "Đang chuẩn bị gợi ý riêng cho bạn…" instead of the
 * interim list (ranked on the spot, or everyone's), then "Danh sách gợi ý dành riêng cho bạn đã sẵn sàng" when the
 * model's list arrives. In memory only: a reload simply shows the list as it is.
 */
export const usePendingList = create<{
  /** When the wait began; null when not waiting. */
  since: number | null;
  /** The model's list came in: say so until dismissed. */
  ready: boolean;
  start: () => void;
  /** The model's list is here. */
  done: () => void;
  /** Waited long enough: show whatever there is. */
  giveUp: () => void;
  dismiss: () => void;
}>((set) => ({
  since: null,
  ready: false,
  start: () => set({ since: Date.now(), ready: false }),
  done: () => set({ since: null, ready: true }),
  giveUp: () => set({ since: null }),
  dismiss: () => set({ ready: false }),
}));

/**
 * Whether a page should show "Đang chuẩn bị gợi ý riêng cho bạn…" for a customer's list from `source`: while waiting
 * and the model's list is not in yet. Ends the wait when it comes (`ready`) or after PENDING_LIST_MS.
 *
 * `updating` is the server's own word that the model is rescoring this customer (their answers changed moments ago,
 * on this device or another): the page waits for that list too rather than showing the interim one, which may differ
 * from it. The server stops saying so after a minute, and then whatever there is shows.
 */
export function useWaitingForOwnList(source: string | undefined, isCustomer: boolean, updating = false) {
  const since = usePendingList((state) => state.since);
  const { done, giveUp } = usePendingList.getState();
  useEffect(() => {
    if (since === null) return;
    if (source === "MODEL") return done();
    const timer = setTimeout(giveUp, Math.max(0, PENDING_LIST_MS - (Date.now() - since)));
    return () => clearTimeout(timer);
  }, [since, source, done, giveUp]);
  return isCustomer && source !== "MODEL" && (since !== null || updating);
}
