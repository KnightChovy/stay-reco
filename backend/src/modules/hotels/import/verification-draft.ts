import {
  DocumentType,
  type DraftDocuments,
  REQUIRED_VERIFICATION_DOCUMENTS,
  type VerificationDraft,
  type VerificationDraftInput,
} from '@stayreco/shared';
import type { FieldCipher } from '../../../common/crypto/field-cipher';
import type { Prisma } from '../../../generated/prisma/client';
import { VERIFICATION_FIELDS } from './hotel-workbook';

/**
 * The verification draft (decision I2): the wizard's steps 1 to 3 kept on the hotel until the documents come, as
 * `hotel_properties` rows without a verification request, keyed `draft.<section>.<field>` — the same table and pattern
 * as the policies. The account number is stored encrypted, like a submitted request's.
 * Its documents (decision I5) are rows keyed `draft.document.<type>` whose value holds the file and its name.
 */
export const DRAFT_PREFIX = 'draft.';
export const DRAFT_DOCUMENT_PREFIX = 'draft.document.';
const ACCOUNT_NUMBER = 'beneficiary.accountNumber';
const NUMBERS = new Set(['property.starRating', 'property.physicalRooms']);

type Row = { propertyKey: string; propertyValue: string };
export type DraftRow = Row & { hotelPropertyId: string; createdAt: Date };

/** Every draft row of a hotel: fields and documents. */
export const draftRowsWhere = (
  hotelId: string,
): Prisma.HotelPropertiesWhereInput => ({
  hotelId,
  verificationRequestId: null,
  propertyKey: { startsWith: DRAFT_PREFIX },
});

export const draftRowSelect = {
  hotelPropertyId: true,
  propertyKey: true,
  propertyValue: true,
  createdAt: true,
} as const;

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

export interface DraftDocument {
  id: string;
  documentType: DocumentType;
  fileId: string;
  fileName: string;
  uploadedAt: Date;
}

export function toDocumentRow(
  documentType: DocumentType,
  fileId: string,
  fileName: string,
): Row {
  return {
    propertyKey: DRAFT_DOCUMENT_PREFIX + documentType,
    propertyValue: JSON.stringify({ fileId, fileName }),
  };
}

const isDocumentType = (value: string): value is DocumentType =>
  Object.values<string>(DocumentType).includes(value);

/** The draft's documents, oldest first; a row that cannot be read is left out. */
export function documentsOf(rows: DraftRow[]): DraftDocument[] {
  const documents: DraftDocument[] = [];
  for (const row of rows) {
    if (!row.propertyKey.startsWith(DRAFT_DOCUMENT_PREFIX)) continue;
    const documentType = row.propertyKey.slice(DRAFT_DOCUMENT_PREFIX.length);
    if (!isDocumentType(documentType)) continue;
    let value: { fileId?: unknown; fileName?: unknown };
    try {
      value = JSON.parse(row.propertyValue) as typeof value;
    } catch {
      continue;
    }
    if (typeof value.fileId !== 'string') continue;
    documents.push({
      id: row.hotelPropertyId,
      documentType,
      fileId: value.fileId,
      fileName: typeof value.fileName === 'string' ? value.fileName : '',
      uploadedAt: row.createdAt,
    });
  }
  return documents.sort(
    (a, b) =>
      a.uploadedAt.getTime() - b.uploadedAt.getTime() ||
      a.id.localeCompare(b.id),
  );
}

/** The documents as the client sees them (the storage key stays on the server) and the required types missing. */
export function toDraftDocuments(documents: DraftDocument[]): DraftDocuments {
  return {
    documents: documents.map((d) => ({
      id: d.id,
      documentType: d.documentType,
      fileName: d.fileName,
      uploadedAt: d.uploadedAt.toISOString(),
    })),
    missingDocuments: REQUIRED_VERIFICATION_DOCUMENTS.filter(
      (type) => !documents.some((d) => d.documentType === type),
    ),
  };
}

/** The draft for its owner: every field as typed (the account number decrypted), its documents, what is missing. */
export function fromDraftRows(
  rows: DraftRow[],
  cipher: FieldCipher,
): VerificationDraft {
  const fields = {
    legal: {} as Record<string, string>,
    beneficiary: {} as Record<string, string>,
    property: {} as Record<string, string | number>,
  };
  let latest: Date | null = null;
  for (const row of rows) {
    if (row.propertyKey.startsWith(DRAFT_DOCUMENT_PREFIX)) continue;
    const key = row.propertyKey.slice(DRAFT_PREFIX.length);
    const [section, field] = key.split('.');
    if (!field || !(section in fields)) continue;
    const value =
      key === ACCOUNT_NUMBER
        ? cipher.decrypt(row.propertyValue)
        : row.propertyValue;
    const target = fields[section as keyof typeof fields] as Record<
      string,
      string | number
    >;
    target[field] = NUMBERS.has(key) ? Number(value) : value;
    if (!latest || row.createdAt > latest) latest = row.createdAt;
  }
  const missing = VERIFICATION_FIELDS.filter((f) => {
    const [section, field] = f.key.split('.');
    return (
      f.required && fields[section as keyof typeof fields][field] === undefined
    );
  }).map((f) => f.key);
  return {
    ...fields,
    missing,
    updatedAt: latest?.toISOString() ?? null,
    ...toDraftDocuments(documentsOf(rows)),
  };
}
