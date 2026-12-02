import { z } from 'zod';
import { DocumentType } from '../enums';
import { responseSchemas } from './registry';

const cellProblem = z.object({
  sheet: z.string(),
  cell: z.string().describe('The cell, e.g. `C11`; empty for the whole sheet.'),
  message: z.string().describe('In Vietnamese, for the partner.'),
});

export const hotelImportResultResponseSchema = z
  .object({
    dryRun: z.boolean(),
    hotelId: z
      .uuid()
      .nullable()
      .describe('The DRAFT hotel created or updated; null on a dry run.'),
    hotelName: z.string(),
    roomTypes: z.number().int(),
    rooms: z.number().int(),
    amenities: z.number().int(),
    draft: z.object({
      missing: z
        .array(z.string())
        .describe(
          'Verification fields still empty, e.g. `legal.taxCode`: fill them in the wizard or re-import.',
        ),
    }),
    warnings: z
      .array(cellProblem)
      .describe('Accepted but worth a look, e.g. an empty optional field.'),
  })
  .register(responseSchemas, { id: 'HotelImportResult' });
export type HotelImportResult = z.infer<typeof hotelImportResultResponseSchema>;

const draftDocument = z.object({
  id: z.uuid().describe('Used to change the type or remove the file.'),
  documentType: z.enum(DocumentType),
  fileName: z.string().describe('As uploaded, for the partner to recognise it.'),
  uploadedAt: z.string(),
});

const draftDocuments = {
  documents: z
    .array(draftDocument)
    .describe('Files kept for the request, oldest first; one per type, several for `OTHER`.'),
  missingDocuments: z
    .array(z.enum(DocumentType))
    .describe('Required document types without a file yet.'),
};

export const draftDocumentsResponseSchema = z
  .object(draftDocuments)
  .register(responseSchemas, { id: 'DraftDocuments' });
export type DraftDocuments = z.infer<typeof draftDocumentsResponseSchema>;

export const draftDocumentUploadResponseSchema = z
  .object({
    uploaded: z.array(
      draftDocument.extend({
        guessed: z
          .boolean()
          .describe(
            'false when the file name told nothing and the file was kept as `OTHER`: ask the partner to pick its type.',
          ),
      }),
    ),
    replaced: z
      .array(z.string())
      .describe('Names of the files these uploads took the place of (same type).'),
    ...draftDocuments,
  })
  .register(responseSchemas, { id: 'DraftDocumentUpload' });
export type DraftDocumentUpload = z.infer<typeof draftDocumentUploadResponseSchema>;

export const verificationDraftResponseSchema = z
  .object({
    legal: z
      .record(z.string(), z.string())
      .describe('Fields of step 1 already filled.'),
    beneficiary: z
      .record(z.string(), z.string())
      .describe(
        'Fields of step 2; the account number is given in full to the owner, as typed.',
      ),
    property: z
      .record(z.string(), z.union([z.string(), z.number()]))
      .describe('Fields of step 3.'),
    missing: z
      .array(z.string())
      .describe(
        'Required fields still empty, e.g. `beneficiary.accountNumber`.',
      ),
    updatedAt: z.string().nullable(),
    ...draftDocuments,
  })
  .register(responseSchemas, { id: 'VerificationDraft' });
export type VerificationDraft = z.infer<typeof verificationDraftResponseSchema>;
