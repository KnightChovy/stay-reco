import { randomBytes } from 'node:crypto';
import { FieldCipher } from '../../../common/crypto/field-cipher';
import {
  DRAFT_DOCUMENT_PREFIX,
  DRAFT_PREFIX,
  documentsOf,
  fromDraftRows,
  toDocumentRow,
  toDraftRows,
} from './verification-draft';

describe('verification draft rows', () => {
  const cipher = new FieldCipher(randomBytes(32).toString('base64'));

  it('stores each given field as a draft row, the account number encrypted', () => {
    const rows = toDraftRows(
      {
        legal: { taxCode: '0401234567' },
        beneficiary: {
          bankName: 'Vietcombank',
          accountNumber: '0041000123456',
        },
        property: { physicalRooms: 20, landmark: '' },
      },
      cipher,
    );

    expect(rows.map((r) => r.propertyKey)).toEqual([
      `${DRAFT_PREFIX}legal.taxCode`,
      `${DRAFT_PREFIX}beneficiary.bankName`,
      `${DRAFT_PREFIX}beneficiary.accountNumber`,
      `${DRAFT_PREFIX}property.physicalRooms`,
    ]);
    const account = rows.find((r) => r.propertyKey.endsWith('accountNumber'))!;
    expect(account.propertyValue).not.toContain('0041000123456');
  });

  it('reads the draft back as typed, with what is still missing and when it was last written', () => {
    const at = (iso: string) => new Date(iso);
    const rows = toDraftRows(
      {
        legal: { taxCode: '0401234567' },
        beneficiary: { accountNumber: '0041000123456' },
        property: { physicalRooms: 20, starRating: 3 },
      },
      cipher,
    ).map((r, i) => ({
      ...r,
      hotelPropertyId: `row-${i}`,
      createdAt: at(`2026-12-0${i + 1}T00:00:00Z`),
    }));

    const draft = fromDraftRows(rows, cipher);

    expect(draft.legal).toEqual({ taxCode: '0401234567' });
    expect(draft.beneficiary).toEqual({ accountNumber: '0041000123456' });
    expect(draft.property).toEqual({ physicalRooms: 20, starRating: 3 });
    expect(draft.missing).toContain('legal.legalName');
    expect(draft.missing).not.toContain('legal.taxCode');
    expect(draft.missing).not.toContain('property.starRating'); // optional
    expect(draft.updatedAt).toBe('2026-12-04T00:00:00.000Z');
  });

  it('is empty, with every required field missing, when nothing was imported', () => {
    const draft = fromDraftRows([], cipher);

    expect(draft).toMatchObject({
      legal: {},
      beneficiary: {},
      property: {},
      updatedAt: null,
    });
    expect(draft.missing).toHaveLength(16);
    expect(draft.documents).toEqual([]);
    expect(draft.missingDocuments).toEqual([
      'BUSINESS_LICENSE',
      'FIRE_SAFETY',
      'SECURITY_CERTIFICATE',
    ]);
  });

  it('lists the documents oldest first, without their storage key, and the required types still missing', () => {
    const row = (
      id: string,
      type: 'BUSINESS_LICENSE' | 'OTHER',
      fileName: string,
      day: number,
    ) => ({
      ...toDocumentRow(type, `stayreco/verification/p/${id}.pdf`, fileName),
      hotelPropertyId: id,
      createdAt: new Date(`2026-12-0${day}T00:00:00Z`),
    });
    const rows = [
      row('b', 'OTHER', 'Hạng sao.pdf', 2),
      row('a', 'BUSINESS_LICENSE', 'GPKD.pdf', 1),
      // A row that cannot be read is skipped rather than failing the whole draft.
      {
        propertyKey: `${DRAFT_DOCUMENT_PREFIX}OTHER`,
        propertyValue: 'not json',
        hotelPropertyId: 'c',
        createdAt: new Date('2026-12-03T00:00:00Z'),
      },
    ];

    const draft = fromDraftRows(rows, cipher);

    expect(draft.documents).toEqual([
      {
        id: 'a',
        documentType: 'BUSINESS_LICENSE',
        fileName: 'GPKD.pdf',
        uploadedAt: '2026-12-01T00:00:00.000Z',
      },
      {
        id: 'b',
        documentType: 'OTHER',
        fileName: 'Hạng sao.pdf',
        uploadedAt: '2026-12-02T00:00:00.000Z',
      },
    ]);
    expect(draft.missingDocuments).toEqual([
      'FIRE_SAFETY',
      'SECURITY_CERTIFICATE',
    ]);
    // Documents are not fields of the draft.
    expect(draft.updatedAt).toBeNull();
    expect(documentsOf(rows).map((d) => d.fileId)).toEqual([
      'stayreco/verification/p/a.pdf',
      'stayreco/verification/p/b.pdf',
    ]);
  });
});
