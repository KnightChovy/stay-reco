/**
 * The transfer content of a free wallet top-up (decision 2026-12-09): `NAP` and the first 12 hex characters of the
 * customer's account id, e.g. `NAP1A2B3C4D5E6F`. It is derived, so nothing is stored, and the same for every top-up.
 * 12 hex characters (48 bits) tell customers apart; a clash is checked when the transfer arrives.
 */
const PREFIX = 'NAP';
const LENGTH = 12;

export function topUpContentFor(accountId: string) {
  return `${PREFIX}${accountId.replace(/-/g, '').slice(0, LENGTH).toUpperCase()}`;
}

/**
 * The 12 hex characters of a top-up content in a transfer, lower case; null when there is none. Banks may add a space
 * or a dash after `NAP`, and text before or after it.
 */
export function topUpKeyOf(transaction: {
  code?: string | null;
  content?: string | null;
}): string | null {
  for (const text of [transaction.code, transaction.content]) {
    const match = /NAP[\s-]?([0-9A-F]{12})(?![0-9A-F])/i.exec(text ?? '');
    if (match) return match[1].toLowerCase();
  }
  return null;
}

/**
 * The account ids that start with the key, as a range of UUIDs: `xxxxxxxx-xxxx-0000-…` to `xxxxxxxx-xxxx-ffff-…`. A
 * range uses the primary key index, where `LIKE` would need a cast of every id.
 */
export function accountIdRange(key: string) {
  const head = `${key.slice(0, 8)}-${key.slice(8, 12)}`;
  return {
    gte: `${head}-0000-0000-000000000000`,
    lte: `${head}-ffff-ffff-ffffffffffff`,
  };
}
