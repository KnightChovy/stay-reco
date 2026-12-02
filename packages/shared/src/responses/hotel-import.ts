import { z } from 'zod';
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
  })
  .register(responseSchemas, { id: 'VerificationDraft' });
export type VerificationDraft = z.infer<typeof verificationDraftResponseSchema>;
