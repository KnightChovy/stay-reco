import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  alertListQuerySchema,
  alertSettingsResponseSchema,
  alertSettingsSchema,
  hotelAlertResponseSchema,
  resolveAlertSchema,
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
import { HotelAccessRequired } from '../../common/hotel-access/hotel-access.guard';
import { zodDto } from '../../common/pipes/validation';
import {
  ApiAccess,
  ApiData,
  ApiErrors,
  ApiPage,
} from '../../common/swagger/api-docs.decorators';
import { UserRole } from '../../generated/prisma/client';
import { AlertsService } from './alerts.service';

class AlertListQueryDto extends zodDto(alertListQuerySchema) {}
class ResolveAlertDto extends zodDto(resolveAlertSchema) {}
class AlertSettingsDto extends zodDto(alertSettingsSchema) {}

const WHO =
  'The owner, or staff with `BOOKING` or `CUSTOMER_CARE` (others: 403).';

/** Alerts List (SRS 3.8.4, UC42) of what the detection job (3.8.5) raised at a hotel. */
@ApiTags('alerts')
@Roles(UserRole.HOTEL_PARTNER, UserRole.HOTEL_STAFF)
@Controller()
export class AlertsController {
  constructor(private readonly alerts: AlertsService) {}

  @ApiOperation({
    summary: 'The hotel\x27s alerts',
    description:
      'Raised by the detection job after each booking, unpaid hold, review and dispute refund: `BOOKING_BURST` (3 bookings by one account within an hour), `PAYMENT_FAILURES` (3 unpaid holds by one account within 24 hours), `LOW_RATING` (a review below the hotel\x27s threshold), `NEGATIVE_BALANCE` (the wallet\x27s available balance below zero). `status=ACTIVE` (default) lists open and taken ones, the severe first; otherwise newest first.',
  })
  @HotelAccessRequired('member')
  @ApiAccess(WHO)
  @ApiPage(hotelAlertResponseSchema)
  @Get('hotels/:hotelId/alerts')
  list(
    @CurrentUser() user: AuthUser,
    @Param('hotelId') hotelId: string,
    @Query() query: AlertListQueryDto,
  ) {
    return this.alerts.list(user, hotelId, query);
  }

  @ApiOperation({
    summary: 'Alert settings and counts',
    description:
      'The rating below which a review raises an alert (3.0 until the owner changes it), and how many alerts are open and taken.',
  })
  @HotelAccessRequired('member')
  @ApiAccess(WHO)
  @ApiData(alertSettingsResponseSchema)
  @Get('hotels/:hotelId/alert-settings')
  settings(@CurrentUser() user: AuthUser, @Param('hotelId') hotelId: string) {
    return this.alerts.settings(user, hotelId);
  }

  @ApiOperation({
    summary: 'Set the rating that raises an alert',
    description:
      'Owner only. A new review rated strictly below it raises `LOW_RATING`; reviews already written are not checked again.',
  })
  @HotelAccessRequired('owner')
  @ApiData(alertSettingsResponseSchema)
  @Put('hotels/:hotelId/alert-settings')
  updateSettings(
    @CurrentUser() user: AuthUser,
    @Param('hotelId') hotelId: string,
    @Body() dto: AlertSettingsDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.alerts.updateSettings(user, hotelId, dto.ratingThreshold, meta);
  }

  @ApiOperation({
    summary: 'Take an alert',
    description: `OPEN → IN_PROGRESS, in the caller's name. ${WHO}`,
  })
  @ApiData(hotelAlertResponseSchema)
  @ApiErrors(ErrorCode.ALERT_NOT_FOUND, ErrorCode.ALERT_STATUS_CONFLICT)
  @Post('alerts/:id/take')
  @HttpCode(HttpStatus.OK)
  take(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.alerts.take(user, id, meta);
  }

  @ApiOperation({
    summary: 'Close an alert',
    description: `With what was found and done. An open alert is taken and closed at once; one someone else took is theirs to close (409). ${WHO}`,
  })
  @ApiData(hotelAlertResponseSchema)
  @ApiErrors(ErrorCode.ALERT_NOT_FOUND, ErrorCode.ALERT_STATUS_CONFLICT)
  @Post('alerts/:id/resolve')
  @HttpCode(HttpStatus.OK)
  resolve(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ResolveAlertDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.alerts.resolve(user, id, dto.note, meta);
  }
}
