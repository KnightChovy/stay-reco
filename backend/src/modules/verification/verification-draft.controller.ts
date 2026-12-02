import {
  Body,
  Controller,
  Delete,
  HttpStatus,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  draftDocumentsResponseSchema,
  draftDocumentUploadResponseSchema,
  MAX_DRAFT_DOCUMENTS,
  submitVerificationDraftSchema,
  updateDraftDocumentSchema,
  verificationRequestResponseSchema,
} from '@stayreco/shared';
import {
  type AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import {
  ReqMeta,
  type RequestMeta,
} from '../../common/decorators/request-meta.decorator';
import { ErrorCode } from '../../common/errors/error-code';
import { HotelAccessRequired } from '../../common/hotel-access/hotel-access.guard';
import { zodDto } from '../../common/pipes/validation';
import { ApiData, ApiErrors } from '../../common/swagger/api-docs.decorators';
import {
  type UploadedNamedFile,
  UploadedFilesOf,
  UploadFiles,
} from '../../common/upload/upload-file';
import { VerificationDraftService } from './verification-draft.service';

class UpdateDraftDocumentDto extends zodDto(updateDraftDocumentSchema) {}
class SubmitVerificationDraftDto extends zodDto(
  submitVerificationDraftSchema,
) {}

/** The documents of the verification draft and its submission; the draft itself is `GET .../verification-draft`. */
@ApiTags('verification')
@Controller('hotels/:hotelId/verification-draft')
export class VerificationDraftController {
  constructor(private readonly drafts: VerificationDraftService) {}

  @HotelAccessRequired('owner')
  @UploadFiles('document', MAX_DRAFT_DOCUMENTS)
  @ApiOperation({
    summary: 'Add verification documents to the draft',
    description: `Several files at once, as often as needed, while the hotel is DRAFT. The type of each file is guessed from its name ("Giấy phép kinh doanh.pdf", "PCCC.pdf", "ANTT.pdf", "CCCD.jpg"…); \`guessed: false\` means nothing matched and the file was kept as \`OTHER\`: let the partner pick the type (PATCH). A file takes the place of the draft's file of the same type (\`replaced\`); \`OTHER\` files add up, ${MAX_DRAFT_DOCUMENTS} files at most. Two files of one type in a single upload are refused (400, \`details[].field\` = \`files.<index>\`, message in Vietnamese). Stored privately, like \`POST /uploads/verification-documents\`.`,
  })
  @ApiData(draftDocumentUploadResponseSchema, HttpStatus.CREATED)
  @ApiErrors(
    ErrorCode.PARTNER_SUSPENDED,
    ErrorCode.HOTEL_STATUS_CONFLICT,
    ErrorCode.UPLOAD_INVALID_FILE,
  )
  @Post('documents')
  upload(
    @CurrentUser() user: AuthUser,
    @Param('hotelId') hotelId: string,
    @UploadedFilesOf('document') files: UploadedNamedFile[],
  ) {
    return this.drafts.upload(user, hotelId, files);
  }

  @HotelAccessRequired('owner')
  @ApiOperation({
    summary: "Change a draft document's type",
    description:
      "For a wrong guess. The draft's file already of that type is removed, unless the type is `OTHER`.",
  })
  @ApiData(draftDocumentsResponseSchema)
  @ApiErrors(ErrorCode.VERIFICATION_NOT_FOUND, ErrorCode.HOTEL_STATUS_CONFLICT)
  @Patch('documents/:documentId')
  changeType(
    @Param('hotelId') hotelId: string,
    @Param('documentId') documentId: string,
    @Body() dto: UpdateDraftDocumentDto,
  ) {
    return this.drafts.changeType(hotelId, documentId, dto.documentType);
  }

  @HotelAccessRequired('owner')
  @ApiOperation({ summary: 'Remove a document from the draft' })
  @ApiData(draftDocumentsResponseSchema)
  @ApiErrors(ErrorCode.VERIFICATION_NOT_FOUND, ErrorCode.HOTEL_STATUS_CONFLICT)
  @Delete('documents/:documentId')
  remove(
    @Param('hotelId') hotelId: string,
    @Param('documentId') documentId: string,
  ) {
    return this.drafts.remove(hotelId, documentId);
  }

  @HotelAccessRequired('owner')
  @ApiOperation({
    summary: 'Submit the draft for review',
    description:
      'Same as `POST /hotels/:hotelId/verification-requests` with the draft as the body: every required field (400 VALIDATION_ERROR, `details[].field` = e.g. `legal.taxCode`) and the three required documents (400 VERIFICATION_DOCUMENTS_MISSING) must be there. The hotel becomes PENDING_VERIFICATION and the draft is cleared.',
  })
  @ApiData(verificationRequestResponseSchema, HttpStatus.CREATED)
  @ApiErrors(
    ErrorCode.VERIFICATION_DOCUMENTS_MISSING,
    ErrorCode.VERIFICATION_PENDING,
    ErrorCode.HOTEL_STATUS_CONFLICT,
  )
  @Post('submit')
  submit(
    @CurrentUser() user: AuthUser,
    @Param('hotelId') hotelId: string,
    // The commitment of step 4; checked by the pipe.
    @Body() _dto: SubmitVerificationDraftDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.drafts.submit(user, hotelId, meta);
  }
}
