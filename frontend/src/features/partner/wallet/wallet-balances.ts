import { WalletTxnType, type WalletTransaction } from '@stayreco/shared';

export type WalletSide = 'available' | 'pending';

/**
 * The hotel wallet's two balances right after one movement, the one that movement changed, and its place in the
 * replay (0 for the oldest): movements of the same instant come back from the API in id order, and `sequence` is
 * the order they were really written in.
 */
export type BalancesAfter = { available: number; pending: number; side: WalletSide; sequence: number };

/** Amounts are whole dong stored with two decimals; anything closer than this is the same amount. */
const EPSILON = 0.005;

/** Keeps a running sum of two-decimal amounts free of floating-point drift. */
const toCents = (value: number) => Math.round(value * 100) / 100;

/**
 * The API stores only the total (available + pending) after each movement, not the balance it moved. The backend
 * always moves a hotel wallet the same way (docs/money-rules.md §5, `WalletLedger.post` callers), so the side is read
 * from the movement and what came before it:
 * - a booking payment, commission and refund move pending,
 * - except the commission of a booking cancelled for lack of a room (charged from available, its refund took
 *   everything back) and a dispute refund once the booking was settled or beyond what it still held in pending,
 * - a settlement moves pending when negative and available when positive,
 * - payouts and adjustments move available.
 */
function sideOf(
  txn: WalletTransaction,
  state: { settled: Set<string>; noRoom: Set<string>; heldInPending: Map<string, number> },
): WalletSide {
  const booking = txn.booking?.id;
  const description = txn.description ?? '';
  switch (txn.type) {
    case WalletTxnType.BOOKING_PAYMENT:
      return 'pending';
    case WalletTxnType.COMMISSION:
      return booking && state.noRoom.has(booking) ? 'available' : 'pending';
    case WalletTxnType.REFUND: {
      if (!booking || !description.startsWith('Dispute refund')) return 'pending';
      if (state.settled.has(booking)) return 'available';
      const held = Math.max(state.heldInPending.get(booking) ?? 0, 0);
      return Math.abs(txn.amount) <= held + EPSILON ? 'pending' : 'available';
    }
    case WalletTxnType.SETTLEMENT:
      return txn.amount < 0 ? 'pending' : 'available';
    default:
      return 'available';
  }
}

/**
 * Oldest first. Movements written in the same instant keep the order their running totals give (each one starts from
 * the total the previous one left), since the API breaks ties by id, not by when they were written.
 */
function chronological(transactions: WalletTransaction[]): WalletTransaction[] {
  // A movement written while the pages were read can appear on two of them.
  const unique = [...new Map(transactions.map((txn) => [txn.id, txn])).values()];
  const sorted = unique.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const ordered: WalletTransaction[] = [];
  let total = 0;
  let index = 0;
  while (index < sorted.length) {
    const time = Date.parse(sorted[index].createdAt);
    const group: WalletTransaction[] = [];
    while (index < sorted.length && Date.parse(sorted[index].createdAt) === time) group.push(sorted[index++]);
    while (group.length > 0) {
      const next = group.findIndex((txn) => Math.abs(total + txn.amount - txn.balanceAfter) < EPSILON);
      const [txn] = group.splice(next === -1 ? 0 : next, 1);
      ordered.push(txn);
      total += txn.amount;
    }
  }
  return ordered;
}

/**
 * Replays the whole ledger of a hotel wallet from zero and returns, per movement id, the available and pending
 * balances right after it. `null` when the replay does not end on the wallet's real balances: the history was not
 * complete or a movement did not follow the rules above, and the screen then shows the total the API gives instead.
 */
export function balancesAfterEachMovement(
  transactions: WalletTransaction[],
  current: { available: number; pending: number },
): Map<string, BalancesAfter> | null {
  const state = { settled: new Set<string>(), noRoom: new Set<string>(), heldInPending: new Map<string, number>() };
  const result = new Map<string, BalancesAfter>();
  let available = 0;
  let pending = 0;

  for (const [sequence, txn] of chronological(transactions).entries()) {
    const side = sideOf(txn, state);
    if (side === 'pending') pending = toCents(pending + txn.amount);
    else available = toCents(available + txn.amount);

    const booking = txn.booking?.id;
    if (booking) {
      if (side === 'pending') state.heldInPending.set(booking, (state.heldInPending.get(booking) ?? 0) + txn.amount);
      if (txn.type === WalletTxnType.SETTLEMENT) state.settled.add(booking);
      if (txn.type === WalletTxnType.REFUND && (txn.description ?? '').endsWith(': no room')) state.noRoom.add(booking);
    }
    result.set(txn.id, { available, pending, side, sequence });
  }

  const matches = Math.abs(available - current.available) < 0.5 && Math.abs(pending - current.pending) < 0.5;
  return matches ? result : null;
}

/** The two legs of one settlement: same booking, same amount, opposite signs. */
function isSettlementPair(a: WalletTransaction, b: WalletTransaction): boolean {
  return (
    a.type === WalletTxnType.SETTLEMENT &&
    b.type === WalletTxnType.SETTLEMENT &&
    !!a.booking?.id &&
    a.booking.id === b.booking?.id &&
    Math.abs(a.amount + b.amount) < EPSILON
  );
}

/**
 * Puts the available +X leg of each settlement right above its pending −X leg: the backend takes the money out of
 * pending first and then credits available, so newest first the credit is on top. Needed when the page keeps the
 * API's order, which sorts the two legs of one instant by id.
 */
function settlementCreditOnTop(transactions: WalletTransaction[]): WalletTransaction[] {
  const rows = [...transactions];
  for (let index = 0; index < rows.length - 1; index++) {
    const [first, second] = [rows[index], rows[index + 1]];
    if (isSettlementPair(first, second) && first.amount < 0) {
      rows[index] = second;
      rows[index + 1] = first;
      index++;
    }
  }
  return rows;
}

/**
 * A page of the ledger newest first in the order the movements were written, so each row's balances follow from the
 * row below it: a settlement's +X leg (available) sits above its −X leg (pending). When a row is missing from the
 * replay the page keeps the API's order, with only the settlement pairs put the same way.
 */
export function newestFirst(
  transactions: WalletTransaction[],
  balances: Map<string, BalancesAfter> | null,
): WalletTransaction[] {
  if (!balances || transactions.some((txn) => !balances.has(txn.id))) return settlementCreditOnTop(transactions);
  const sequence = (txn: WalletTransaction) => balances.get(txn.id)?.sequence ?? 0;
  return [...transactions].sort((a, b) => sequence(b) - sequence(a));
}
