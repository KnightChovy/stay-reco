import type {
  VerificationDraft,
  VerificationDraftInput,
} from '@stayreco/shared';
import type { FieldCipher } from '../../../common/crypto/field-cipher';
import { VERIFICATION_FIELDS } from './hotel-workbook';

/**
 * The verification draft (decision I2): the wizard's steps 1 to 3 kept on the hotel until the documents come, as
 * `hotel_properties` rows without a verification request, keyed `draft.<section>.<field>` — the same table and pattern
 * as the policies. The account number is stored encrypted, like a submitted request's.
 */
export const DRAFT_PREFIX = 'draft.';
const ACCOUNT_NUMBER = 'beneficiary.accountNumber';
const NUMBERS = new Set(['property.starRating', 'property.physicalRooms']);

type Row = { propertyKey: string; propertyValue: string };

export function toDraftRows(
  draft: VerificationDraftInput,
  cipher: FieldCipher,
): Row[] {
  const rows: Row[] = [];
  for (const [section, values] of Object.entries(draft)) {
    for (const [field, value] of Object.entries(
      values as Record<string, string | number | undefined>,
    )) {
      if (value === undefined || value === null || value === '') continue;
      const key = `${section}.${field}`;
      rows.push({
        propertyKey: DRAFT_PREFIX + key,
        propertyValue:
          key === ACCOUNT_NUMBER
            ? cipher.encrypt(String(value))
            : String(value),
      });
    }
  }
  return rows;
}

/** The draft for its owner: every field as typed (the account number decrypted), and what is still missing. */
export function fromDraftRows(
  rows: (Row & { createdAt: Date })[],
  cipher: FieldCipher,
): VerificationDraft {
  const out: VerificationDraft = {
    legal: {},
    beneficiary: {},
    property: {},
    missing: [],
    updatedAt: null,
  };
  let latest: Date | null = null;
  for (const row of rows) {
    const key = row.propertyKey.slice(DRAFT_PREFIX.length);
    const [section, field] = key.split('.');
    if (!field || !(section in out)) continue;
    const value =
      key === ACCOUNT_NUMBER
        ? cipher.decrypt(row.propertyValue)
        : row.propertyValue;
    const target = out[
      section as 'legal' | 'beneficiary' | 'property'
    ] as Record<string, string | number>;
    target[field] = NUMBERS.has(key) ? Number(value) : value;
    if (!latest || row.createdAt > latest) latest = row.createdAt;
  }
  out.missing = VERIFICATION_FIELDS.filter((f) => {
    const [section, field] = f.key.split('.');
    return (
      f.required &&
      out[section as 'legal' | 'beneficiary' | 'property'][field] === undefined
    );
  }).map((f) => f.key);
  out.updatedAt = latest?.toISOString() ?? null;
  return out;
}
