/**
 * Money typed into a form, in whole dong (VND has no smaller unit).
 *
 * A form keeps the amount as its bare digits ("1500000", "-50000" when negatives are allowed, "" when empty), which
 * `Number()` reads and the zod schemas check; the field shows it grouped the Vietnamese way ("1.500.000"), so a
 * missing or extra zero is visible while typing.
 */

/** 999.999.999.999 ₫, the most `moneySchema` takes. */
export const MONEY_INPUT_MAX_DIGITS = 12;

const grouping = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });

export type ParseMoneyOptions = {
  /** Keeps a leading minus, for amounts that can lower a price. */
  allowNegative?: boolean;
};

/**
 * What the user typed or pasted ("1.500.000", "1,500,000 ₫", "1500000") → the bare digits the form keeps. Every
 * character but digits is dropped (and a leading minus when allowed), leading zeros too, and the amount is cut to
 * {@link MONEY_INPUT_MAX_DIGITS} digits. A lone "-" is kept so a negative amount can be typed.
 */
export function parseMoneyInput(text: string, { allowNegative = false }: ParseMoneyOptions = {}): string {
  const negative = allowNegative && text.trimStart().startsWith('-');
  const digits = text
    .replace(/\D/g, '')
    .replace(/^0+(?=\d)/, '')
    .slice(0, MONEY_INPUT_MAX_DIGITS);
  return negative ? `-${digits}` : digits;
}

/**
 * The bare digits the form keeps → what the field shows: "1500000" → "1.500.000", "-50000" → "-50.000". A value
 * loaded from the API as a number's `toString()` is read the same way (a fraction of a dong is not shown).
 */
export function formatMoneyInput(value: string): string {
  const trimmed = value.trim();
  if (trimmed === '' || trimmed === '-') return trimmed;
  const amount = Number(trimmed);
  return Number.isFinite(amount) ? grouping.format(Math.trunc(amount)) : trimmed;
}

/** How many digits stand before `position` in `text`: the caret is put back after the same digit once regrouped. */
export function digitsBefore(text: string, position: number): number {
  return text.slice(0, position).replace(/\D/g, '').length;
}

/** The position in the grouped `text` just after its `count`-th digit (after a leading minus when there is none). */
export function positionAfterDigits(text: string, count: number): number {
  if (count <= 0) return text.startsWith('-') ? 1 : 0;
  let seen = 0;
  for (let index = 0; index < text.length; index++) {
    if (/\d/.test(text[index]) && ++seen === count) return index + 1;
  }
  return text.length;
}
