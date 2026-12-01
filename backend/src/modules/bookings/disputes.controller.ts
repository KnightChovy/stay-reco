import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  bookingDisputeResponseSchema,
  disputeEvidenceResponseSchema,
  evidenceLinkResponseSchema,
} from '@stayreco/shared';
import {
  type AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import {
  ReqMeta,
  type RequestMeta,
} from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ErrorCode } from '../../common/errors/error-code';
import {
  ApiData,
  ApiErrors,
  ApiPage,
} from '../../common/swagger/api-docs.decorators';
import { UploadFile, UploadedFileOf } from '../../common/upload/upload-file';
import { UserRole } from '../../generated/prisma/client';
import { DisputesService } from './disputes.service';
import {
  DisputeListQueryDto,
  OpenDisputeDto,
  RequestDisputeEvidenceDto,
  ResolveDisputeDto,
  RespondDisputeDto,
  SupplementDisputeDto,
} from './dto/booking.dto';

/** Booking disputes (money-rules §7.4): the customer reports, the hotel answers, a platform manager decides. */
@ApiTags('disputes')
@Controller()
export class DisputesController {
  constructor(private readonly disputes: DisputesService) {}

  @UploadFile('document')
  @ApiOperation({
    summary: 'Upload one proof file for a dispute',
    description:
      'JPG, PNG or PDF up to 10 MB, stored privately with its SHA-256. Pass the returned `id` in `evidence` when opening, answering or supplementing a dispute, from the same account and within a day (at most 5 at a time, 10 per side).',
  })
  @Roles(UserRole.CUSTOMER, UserRole.HOTEL_PARTNER, UserRole.HOTEL_STAFF)
  @ApiData(disputeEvidenceResponseSchema, HttpStatus.CREATED)
  @ApiErrors(ErrorCode.UPLOAD_INVALID_FILE)
  @Post('disputes/evidence')
  uploadEvidence(
    @CurrentUser() user: AuthUser,
    @UploadedFileOf('document') file: Buffer,
  ) {
    return this.disputes.uploadEvidence(user, file);
  }

  @ApiOperation({
    summary: 'Report a problem with a booking',
    description:
      'The customer of a paid booking (`CONFIRMED`, `CHECKED_IN`, `COMPLETED`, `NO_SHOW`), until 7 days after the check-out date. Before the check-in date only after the hotel refused a refund: otherwise the customer cancels. Not while a refund request is waiting. One dispute per booking. Up to 5 proof files from `POST /disputes/evidence` in `evidence`. The booking is not settled to the hotel while it is open, and the partner is notified.',
  })
  @Roles(UserRole.CUSTOMER)
  @ApiData(bookingDisputeResponseSchema, HttpStatus.CREATED)
  @ApiErrors(
    ErrorCode.BOOKING_NOT_FOUND,
    ErrorCode.DISPUTE_EXISTS,
    ErrorCode.DISPUTE_NOT_ALLOWED,
  )
  @Post('bookings/:id/dispute')
  open(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: OpenDisputeDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.disputes.open(user, id, dto, meta);
  }

  @ApiOperation({
    summary: 'The dispute of a booking',
    description:
      'For the customer of the booking, a member of its hotel, or a platform manager. `DISPUTE_NOT_FOUND` when the booking has none.',
  })
  @Roles(
    UserRole.CUSTOMER,
    UserRole.HOTEL_PARTNER,
    UserRole.HOTEL_STAFF,
    UserRole.PLATFORM_MANAGER,
  )
  @ApiData(bookingDisputeResponseSchema)
  @ApiErrors(ErrorCode.BOOKING_NOT_FOUND, ErrorCode.DISPUTE_NOT_FOUND)
  @Get('bookings/:id/dispute')
  ofBooking(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.disputes.ofBooking(user, id);
  }

  @ApiOperation({
    summary: "Answer a dispute with the hotel's side",
    description:
      'The owner or staff with `REFUND`, once, while the dispute is open, with up to 5 files from `POST /disputes/evidence` in `evidence`. The platform manager reads it before deciding; an answer without files counts as words only.',
  })
  @Roles(UserRole.HOTEL_PARTNER, UserRole.HOTEL_STAFF)
  @ApiData(bookingDisputeResponseSchema)
  @ApiErrors(
    ErrorCode.BOOKING_NOT_FOUND,
    ErrorCode.DISPUTE_NOT_FOUND,
    ErrorCode.DISPUTE_STATUS_CONFLICT,
  )
  @Post('bookings/:id/dispute/respond')
  @HttpCode(HttpStatus.OK)
  respond(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: RespondDisputeDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.disputes.respond(user, id, dto, meta);
  }

  @ApiOperation({
    summary: 'Send the evidence StayReco asked for',
    description:
      'The side a platform manager asked (`evidenceRequest.from`): the customer, or the owner or staff with `REFUND`. A note and up to 5 files; closes the request. `DISPUTE_STATUS_CONFLICT` when nothing was asked of this side or the dispute is decided.',
  })
  @Roles(UserRole.CUSTOMER, UserRole.HOTEL_PARTNER, UserRole.HOTEL_STAFF)
  @ApiData(bookingDisputeResponseSchema)
  @ApiErrors(
    ErrorCode.BOOKING_NOT_FOUND,
    ErrorCode.DISPUTE_NOT_FOUND,
    ErrorCode.DISPUTE_STATUS_CONFLICT,
    ErrorCode.VALIDATION_ERROR,
  )
  @Post('bookings/:id/dispute/evidence')
  @HttpCode(HttpStatus.OK)
  supplement(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: SupplementDisputeDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.disputes.supplement(user, id, dto, meta);
  }

  @ApiOperation({
    summary: 'A 5-minute link to one proof file',
    description:
      'A platform manager opens any file of the dispute; the customer and the hotel only their own side.',
  })
  @Roles(
    UserRole.CUSTOMER,
    UserRole.HOTEL_PARTNER,
    UserRole.HOTEL_STAFF,
    UserRole.PLATFORM_MANAGER,
  )
  @ApiData(evidenceLinkResponseSchema)
  @ApiErrors(ErrorCode.BOOKING_NOT_FOUND, ErrorCode.DISPUTE_NOT_FOUND)
  @Get('bookings/:id/dispute/evidence/:evidenceId')
  evidenceLink(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('evidenceId') evidenceId: string,
  ) {
    return this.disputes.evidenceLink(user, id, evidenceId);
  }

  @ApiOperation({
    summary: 'The dispute queue',
    description:
      '`status` `OPEN` (default, oldest first), `RESOLVED_FOR_CUSTOMER` or `RESOLVED_FOR_HOTEL` (newest first). `search` matches the booking code, the guest name or a phone number (contact or account phone, digits only, from 4 digits).',
  })
  @Roles(UserRole.PLATFORM_MANAGER)
  @ApiPage(bookingDisputeResponseSchema)
  @Get('disputes')
  list(@Query() query: DisputeListQueryDto) {
    return this.disputes.list(query);
  }

  @ApiOperation({
    summary: 'Decide a dispute',
    description:
      '`CUSTOMER`: `refundAmount` (whole dong, at most `refundable`) leaves the hotel wallet (what the booking still holds in pending first, then available, which may go below zero and holds back withdrawals) for the customer wallet; the invoice becomes `REFUNDED` or `PARTIALLY_REFUNDED`; a booking still `CONFIRMED` is cancelled and its nights released; a compliance case `BOOKING_DISPUTE` is opened on the partner. `HOTEL`: nothing moves. Both are notified with the note.',
  })
  @Roles(UserRole.PLATFORM_MANAGER)
  @ApiData(bookingDisputeResponseSchema)
  @ApiErrors(
    ErrorCode.DISPUTE_NOT_FOUND,
    ErrorCode.DISPUTE_STATUS_CONFLICT,
    ErrorCode.VALIDATION_ERROR,
  )
  @Post('disputes/:id/resolve')
  @HttpCode(HttpStatus.OK)
  resolve(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ResolveDisputeDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.disputes.resolve(user, id, dto, meta);
  }

  @ApiOperation({
    summary: 'Ask one side for more evidence',
    description:
      '`from` `CUSTOMER` or `HOTEL`, and what is missing. That side is notified and has 48 hours; past that the facts count the silence against it. Replaces an earlier request.',
  })
  @Roles(UserRole.PLATFORM_MANAGER)
  @ApiData(bookingDisputeResponseSchema)
  @ApiErrors(ErrorCode.DISPUTE_NOT_FOUND, ErrorCode.DISPUTE_STATUS_CONFLICT)
  @Post('disputes/:id/request-evidence')
  @HttpCode(HttpStatus.OK)
  requestEvidence(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: RequestDisputeEvidenceDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.disputes.requestEvidence(user, id, dto, meta);
  }
}
