import { Controller, Get, Header, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  destinationResponseSchema,
  hotelListingResponseSchema,
  hotelSearchResultResponseSchema,
  priceRangeResponseSchema,
  roomTypeListingResponseSchema,
  z,
} from '@stayreco/shared';
import {
  CurrentUser,
  type AuthUser,
} from '../../common/decorators/current-user.decorator';
import { OptionalAuth, Public } from '../../common/decorators/public.decorator';
import { ErrorCode } from '../../common/errors/error-code';
import {
  ApiData,
  ApiErrors,
  ApiPage,
} from '../../common/swagger/api-docs.decorators';
import {
  DestinationListQueryDto,
  HotelSearchQueryDto,
  StayQueryDto,
} from './dto/stay.dto';
import { StaysService } from './stays.service';

@ApiTags('search')
@Public()
@Controller()
export class StaysController {
  constructor(private readonly stays: StaysService) {}

  @ApiOperation({
    summary: 'Destinations with hotels on sale',
    description:
      'Public. The cities with hotels on sale (ACTIVE, partner approved and not suspended, at least one room type on sale), the most hotels first, for the home page. `city` is what `GET /hotels?destination=` takes; `coverImageUrl` is the cover of its best-rated hotel; `fromPricePerNight` the cheapest base price of a room there. `limit` 1-20, default 8. Counts every hotel on sale, whatever the dates: a search for a given stay shows the ones with rooms free then.',
  })
  @ApiData(z.array(destinationResponseSchema))
  @Get('destinations')
  destinations(@Query() query: DestinationListQueryDto) {
    return this.stays.destinations(query.limit);
  }

  @ApiOperation({
    summary: 'The price range of hotels on sale',
    description:
      'Public. The two ends of the budget slider on the travel preferences: `min` is the cheapest base price per night of any hotel on sale, `max` the highest of the cheapest base prices per night (a budget is compared with the cheapest night of a hotel, so a range past it matches nothing more). Null when no hotel on sale has a price.',
  })
  @ApiData(priceRangeResponseSchema)
  @Get('destinations/price-range')
  priceRange() {
    return this.stays.priceRange();
  }

  @ApiOperation({
    summary: 'Search hotels for a stay',
    description:
      'Public. Only bookable hotels (ACTIVE, partner not suspended) with at least one room type free on every night that fits the guests. `destination` matches the city, name or address, ignoring case and Vietnamese accents. `fromTotal` is the cheapest total for the stay and the rooms asked; `priceMin` / `priceMax` filter on it. `freeCancellation` is true when that offer can still be cancelled for free.',
  })
  @ApiPage(hotelSearchResultResponseSchema)
  @OptionalAuth()
  @Header('Cache-Control', 'private, no-store')
  @Get('hotels')
  search(@Query() query: HotelSearchQueryDto, @CurrentUser() user?: AuthUser) {
    return this.stays.search(
      query,
      user?.role === 'CUSTOMER' ? user.accountId : undefined,
    );
  }

  @ApiOperation({
    summary: 'Hotel page for customers',
    description:
      'Public. Without dates, the room types come without prices (`offer: null`). With `checkIn` / `checkOut`, each room type has an `offer`; a full or too small one shows `available: 0` or `fitsGuests: false` instead of being left out.',
  })
  @ApiData(hotelListingResponseSchema)
  @ApiErrors(ErrorCode.HOTEL_NOT_FOUND)
  @Get('hotels/:hotelId/listing')
  hotelListing(
    @Param('hotelId') hotelId: string,
    @Query() query: StayQueryDto,
  ) {
    return this.stays.hotelListing(hotelId, query);
  }

  @ApiOperation({
    summary: 'Room type page for customers',
    description:
      'Public. Same `offer` as on the hotel page; `offer: null` without dates.',
  })
  @ApiData(roomTypeListingResponseSchema)
  @ApiErrors(ErrorCode.ROOM_TYPE_NOT_FOUND)
  @Get('room-types/:id/listing')
  roomTypeListing(@Param('id') id: string, @Query() query: StayQueryDto) {
    return this.stays.roomTypeListing(id, query);
  }
}
