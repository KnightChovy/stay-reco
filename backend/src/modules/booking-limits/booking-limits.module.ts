import { Global, Module } from '@nestjs/common';
import {
  AdminBookingLimitsController,
  BookingLimitsController,
} from './booking-limits.controller';
import { BookingLimitsService } from './booking-limits.service';

/** The stay limits the admin sets, checked by search, quotes and bookings: global, so no module has to import it. */
@Global()
@Module({
  controllers: [BookingLimitsController, AdminBookingLimitsController],
  providers: [BookingLimitsService],
  exports: [BookingLimitsService],
})
export class BookingLimitsModule {}
