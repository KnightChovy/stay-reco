import {
  Controller,
  Get,
  HttpStatus,
  Param,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  hotelImportResultResponseSchema,
  verificationDraftResponseSchema,
} from '@stayreco/shared';
import {
  type AuthUser,
  CurrentUser,
} from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { ErrorCode } from '../../../common/errors/error-code';
import { HotelAccessRequired } from '../../../common/hotel-access/hotel-access.guard';
import {
  ApiData,
  ApiErrors,
  ApiFile,
} from '../../../common/swagger/api-docs.decorators';
import { UploadedFileOf, UploadFile } from '../../../common/upload/upload-file';
import { UserRole } from '../../../generated/prisma/client';
import { XLSX_MIME } from '../../stats/stats-export.service';
import {
  HotelImportQueryDto,
  HotelImportTemplateQueryDto,
} from './hotel-import.dto';
import { HotelImportService } from './hotel-import.service';

const IMPORT_DESCRIPTION =
  'The workbook of `GET /hotels/import/template`. Every sheet is checked before anything is written; problems come back as 400 VALIDATION_ERROR with `details[].field` = `<sheet>!<cell>` and a Vietnamese message for the partner. `dryRun=true` only checks. The verification sheet may be left partly empty: what it gives is kept as the draft (`GET /hotels/:hotelId/verification-draft`) and `draft.missing` lists what the wizard still needs; documents are uploaded afterwards. A hotel of the partner with the same name, address and city (case, accents and punctuation ignored) refuses the workbook with 409 HOTEL_DUPLICATE, in the dry run too; `details[0].message` is the id of that hotel, to import over it instead.';

/**
 * Onboarding by Excel. Registered before HotelsController, so `hotels/import/...` is not read as `hotels/:hotelId`.
 */
@ApiTags('hotels')
@Controller()
export class HotelImportController {
  constructor(private readonly imports: HotelImportService) {}

  @ApiOperation({
    summary: 'The onboarding workbook to fill in',
    description:
      'Sheets: guide, hotel, room types, rooms, verification, and the catalog of amenity and bed type names. `example=true` fills it with a sample hotel.',
  })
  @Roles(UserRole.HOTEL_PARTNER)
  @ApiFile(XLSX_MIME, 'The workbook, named `StayReco_hotel_import.xlsx`.')
  @Get('hotels/import/template')
  async template(@Query() query: HotelImportTemplateQueryDto) {
    const content = await this.imports.template({
      example: query.example === 'true',
    });
    const name =
      query.example === 'true'
        ? 'StayReco_hotel_import_example.xlsx'
        : 'StayReco_hotel_import.xlsx';
    return new StreamableFile(content, {
      type: XLSX_MIME,
      disposition: `attachment; filename="${name}"`,
      length: content.length,
    });
  }

  @ApiOperation({
    summary: 'Create a DRAFT hotel from the onboarding workbook',
    description: IMPORT_DESCRIPTION,
  })
  @Roles(UserRole.HOTEL_PARTNER)
  @UploadFile('spreadsheet')
  @ApiData(hotelImportResultResponseSchema, HttpStatus.CREATED)
  @ApiErrors(ErrorCode.PARTNER_SUSPENDED, ErrorCode.HOTEL_DUPLICATE)
  @Post('hotels/import')
  create(
    @CurrentUser() user: AuthUser,
    @UploadedFileOf('spreadsheet') file: Buffer,
    @Query() query: HotelImportQueryDto,
  ) {
    return this.imports.import(user, file, query);
  }

  @ApiOperation({
    summary: 'Import the workbook again over a DRAFT hotel',
    description: `${IMPORT_DESCRIPTION} Details, amenities, policies, rooms and the draft are replaced; room types are matched by name and keep their photos, the others are removed. Only while the hotel is DRAFT and has no bookings.`,
  })
  @HotelAccessRequired('owner')
  @UploadFile('spreadsheet')
  @ApiData(hotelImportResultResponseSchema, HttpStatus.CREATED)
  @ApiErrors(
    ErrorCode.PARTNER_SUSPENDED,
    ErrorCode.HOTEL_STATUS_CONFLICT,
    ErrorCode.HOTEL_DUPLICATE,
  )
  @Post('hotels/:hotelId/import')
  reimport(
    @CurrentUser() user: AuthUser,
    @Param('hotelId') hotelId: string,
    @UploadedFileOf('spreadsheet') file: Buffer,
    @Query() query: HotelImportQueryDto,
  ) {
    return this.imports.import(user, file, query, hotelId);
  }

  @ApiOperation({
    summary: 'The verification draft kept from the workbook',
    description:
      'Legal entity, bank account and property as imported (the account number in full, for its owner), the required fields still missing, the documents added with `POST .../verification-draft/documents` and the required document types still missing. Empty when nothing was imported; cleared when a verification request is submitted.',
  })
  @HotelAccessRequired('owner')
  @ApiData(verificationDraftResponseSchema)
  @Get('hotels/:hotelId/verification-draft')
  draft(@Param('hotelId') hotelId: string) {
    return this.imports.draft(hotelId);
  }
}
