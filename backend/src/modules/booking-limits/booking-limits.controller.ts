import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  adminBookingLimitsResponseSchema,
  bookingLimitsResponseSchema,
  updateBookingLimitsSchema,
} from '@stayreco/shared';
import {
  type AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import {
  ReqMeta,
  type RequestMeta,
} from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { zodDto } from '../../common/pipes/validation';
import { ApiData } from '../../common/swagger/api-docs.decorators';
import { UserRole } from '../../generated/prisma/client';
import { BookingLimitsService } from './booking-limits.service';

class UpdateBookingLimitsDto extends zodDto(updateBookingLimitsSchema) {}

@ApiTags('search')
@Public()
@Controller('booking-limits')
export class BookingLimitsController {
  constructor(private readonly limits: BookingLimitsService) {}

  @ApiOperation({
    summary: 'Stay limits in force',
    description:
      'Public. The most nights, rooms (over all room types), room types and guests one booking may have, set by the admin (by default 30, 8, 5 and 30). Search, the hotel and room type pages, the discount quote and `POST /bookings` answer `400 VALIDATION_ERROR` past them; the pickers should stop there.',
  })
  @ApiData(bookingLimitsResponseSchema)
  @Get()
  async view() {
    return this.limits.limits();
  }
}

@ApiTags('admin')
@Roles(UserRole.ADMIN)
@Controller('admin/booking-limits')
export class AdminBookingLimitsController {
  constructor(private readonly limits: BookingLimitsService) {}

  @ApiOperation({
    summary: 'Stay limits of every booking',
    description:
      'The limits in force, the defaults (used until the admin saves any) and the ceilings each may be set to.',
  })
  @ApiData(adminBookingLimitsResponseSchema)
  @Get()
  view() {
    return this.limits.view();
  }

  @ApiOperation({
    summary: 'Change the stay limits',
    description:
      'All four limits, each from 1 to its ceiling (nights 90, rooms 50, room types 10, guests 200); `maxItems` not above `maxRooms`, `maxRooms` not above `maxGuests`. Takes effect within 15 seconds on every server, for new searches, quotes and bookings only: bookings already made stay as they are. Audited with before and after.',
  })
  @ApiData(adminBookingLimitsResponseSchema)
  @Put()
  update(
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateBookingLimitsDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.limits.update(user.accountId, dto, meta);
  }
}
