import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  hotelRevenueResponseSchema,
  revenueLineResponseSchema,
  revenueTotalsResponseSchema,
} from '@stayreco/shared';
import { HotelAccessRequired } from '../../common/hotel-access/hotel-access.guard';
import { ApiData, ApiPage } from '../../common/swagger/api-docs.decorators';
import {
  HotelRevenueLineQueryDto,
  HotelRevenueQueryDto,
} from './dto/stats.dto';
import { RevenueService } from './revenue.service';

/**
 * The revenue statement of a hotel (docs/api/partner-dashboard.md §4.9). Read-only and owner-only, like the other
 * money figures of the dashboard, so it keeps working while the partner is suspended.
 */
@ApiTags('dashboard')
@Controller('hotels/:hotelId/revenue')
export class RevenueController {
  constructor(private readonly revenue: RevenueService) {}

  @ApiOperation({
    summary:
      'Revenue statement of a period, from room revenue down to what the hotel nets',
    description:
      'Each booking is recognised once, in full, on the day its outcome is known: a stay or a no-show when the commission was charged (check-out, no-show), a cancellation that left the hotel a fee when it took effect. A dispute refund decided after that is an adjustment of the period it was decided in; a past period never changes. This is not `stats/overview` → `roomRevenue`, which spreads each night over the period it falls in: name the two figures differently ("Doanh thu phòng" and "Doanh thu ghi nhận"). Amounts include VAT. `from` and `to` together (at most 366 days), or neither for the month to date; `granularity` as in `stats/series`.',
  })
  @HotelAccessRequired('owner-view')
  @ApiData(hotelRevenueResponseSchema)
  @Get()
  statement(
    @Param('hotelId') hotelId: string,
    @Query() query: HotelRevenueQueryDto,
  ) {
    return this.revenue.revenue(hotelId, query);
  }

  @ApiOperation({
    summary: 'The statement lines, one per recognised booking or adjustment',
    description:
      '`scope=RECOGNIZED` (default): the lines of the period, by `recognizedOn`. `scope=UPCOMING`: paid bookings not recognised yet (CONFIRMED, CHECKED_IN) with their expected commission and net, whatever the period. `recognitionType` and `settlement` may be repeated; `search` matches the booking code, the guest name (Vietnamese marks ignored) or a phone number (contact or account phone, digits only, from 4 digits). `sort`: `recognizedOn-desc` (default; on UPCOMING the soonest check-out first), `netRevenue-desc`, `amountPaid-desc`. `meta.totals` sums every matching line, not only the page; an ADJUSTMENT line counts its refund in `refunded` and its negative amount in `netRevenue`.',
  })
  @HotelAccessRequired('owner-view')
  @ApiPage(revenueLineResponseSchema, { totals: revenueTotalsResponseSchema })
  @Get('bookings')
  lines(
    @Param('hotelId') hotelId: string,
    @Query() query: HotelRevenueLineQueryDto,
  ) {
    return this.revenue.lines(hotelId, query);
  }
}
