import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  hotelPublicationResponseSchema,
  publishHotelSchema,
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
import { HotelPublishingService } from './hotel-publishing.service';

class PublishHotelDto extends zodDto(publishHotelSchema) {}

/** Going on sale after the verification (decision 2026-12-13). The owner only. */
@ApiTags('hotels')
@Controller('hotels/:hotelId')
export class HotelPublishingController {
  constructor(private readonly publishing: HotelPublishingService) {}

  @ApiOperation({
    summary: 'Whether the hotel is on sale, and what stops it',
    description:
      '`onSale`: customers can find and book it (ACTIVE, published, partner not suspended). `publishAt`: the scheduled time. `missing`: what stops it going on sale (`status` not ACTIVE, `photos` fewer than 3, `roomTypes` none with a base price and a room); empty when it can.',
  })
  @HotelAccessRequired('owner')
  @ApiData(hotelPublicationResponseSchema)
  @Get('publication')
  view(@Param('hotelId') hotelId: string) {
    return this.publishing.view(hotelId);
  }

  @ApiOperation({
    summary: 'Put the hotel on sale, now or at a scheduled time',
    description:
      'Like scheduling a marketing post. `publishNow: true` ("Mở bán ngay") puts it on sale during the request. `scheduledAt` ("Lên lịch mở bán"): a time in the future, at most 90 days ahead (else `400 VALIDATION_ERROR` on `scheduledAt`); the job puts it on sale within a minute of that time, checks again that it is ready, and notifies the owner either way. Neither: at the next run of the job. Scheduling again replaces the time. Only a verified (ACTIVE) hotel not already on sale (`409 HOTEL_STATUS_CONFLICT`), with at least 3 photos and a room type with a base price and a room (`409 HOTEL_NOT_READY_TO_PUBLISH`, `details` as in `missing`).',
  })
  @HotelAccessRequired('owner')
  @ApiData(hotelPublicationResponseSchema, HttpStatus.OK)
  @ApiErrors(
    ErrorCode.HOTEL_STATUS_CONFLICT,
    ErrorCode.HOTEL_NOT_READY_TO_PUBLISH,
  )
  @Post('publish')
  @HttpCode(HttpStatus.OK)
  publish(
    @CurrentUser() user: AuthUser,
    @Param('hotelId') hotelId: string,
    @Body() dto: PublishHotelDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.publishing.publish(user.accountId, hotelId, dto, meta);
  }

  @ApiOperation({
    summary: 'Cancel the scheduled time',
    description:
      'The hotel stays off sale. Nothing scheduled: `409 HOTEL_STATUS_CONFLICT`.',
  })
  @HotelAccessRequired('owner')
  @ApiData(hotelPublicationResponseSchema)
  @ApiErrors(ErrorCode.HOTEL_STATUS_CONFLICT)
  @Delete('publish')
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('hotelId') hotelId: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.publishing.cancelSchedule(user.accountId, hotelId, meta);
  }

  @ApiOperation({
    summary: 'Take the hotel off sale',
    description:
      'Customers no longer find or book it; bookings already made stay as they are and are served as usual. Put it on sale again with `POST /hotels/:hotelId/publish`. Not on sale: `409 HOTEL_STATUS_CONFLICT`.',
  })
  @HotelAccessRequired('owner')
  @ApiData(hotelPublicationResponseSchema, HttpStatus.OK)
  @ApiErrors(ErrorCode.HOTEL_STATUS_CONFLICT)
  @Post('unpublish')
  @HttpCode(HttpStatus.OK)
  unpublish(
    @CurrentUser() user: AuthUser,
    @Param('hotelId') hotelId: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.publishing.unpublish(user.accountId, hotelId, meta);
  }
}
