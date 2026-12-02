import { z } from 'zod';
import { submitVerificationSchema } from './hotel';

/**
 * Onboarding by Excel (decisions I1–I6, 02/12/2026). The partner fills the workbook of `GET /hotels/import/template`
 * and uploads it: `POST /hotels/import` creates a DRAFT hotel with its room configuration, amenities, policies, room
 * types and rooms, and keeps the verification information as a draft; the documents come later.
 * `dryRun=true` checks the workbook and writes nothing.
 */
export const hotelImportQuerySchema = z.object({
  dryRun: z.enum(['true', 'false']).default('false'),
});
export type HotelImportQuery = z.infer<typeof hotelImportQuerySchema>;

/** `example=true`: the workbook filled with a sample hotel, ready to upload for a demo. */
export const hotelImportTemplateQuerySchema = z.object({
  example: z.enum(['true', 'false']).default('false'),
});
export type HotelImportTemplateQuery = z.infer<
  typeof hotelImportTemplateQuerySchema
>;

/**
 * The verification draft: the wizard's steps 1 to 3 (legal entity, bank account, property), every field optional.
 * A field that is sent must be valid; what is still missing is listed, and checked again when the request is submitted.
 */
export const verificationDraftSchema = z.strictObject({
  legal: submitVerificationSchema.shape.legal.partial(),
  beneficiary: submitVerificationSchema.shape.beneficiary.partial(),
  property: submitVerificationSchema.shape.property.partial(),
});
export type VerificationDraftInput = z.infer<typeof verificationDraftSchema>;
