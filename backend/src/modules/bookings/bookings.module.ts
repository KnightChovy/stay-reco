import { AddOnsModule } from '../add-ons/add-ons.module';
import { AlertsModule } from '../alerts/alerts.module';
import { Module, forwardRef } from '@nestjs/common';
import { LoyaltyModule } from '../loyalty/loyalty.module';
import { PromotionsModule } from '../promotions/promotions.module';
import { AvailabilityModule } from '../availability/availability.module';
import { PricingModule } from '../pricing/pricing.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { WalletsModule } from '../wallets/wallets.module';
import { AutoCheckOutService } from './auto-check-out.service';
import { BookingsController } from './bookings.controller';
import { BookingCancellationService } from './booking-cancellation.service';
import { BookingMailer } from './booking-mailer';
import { BookingsService } from './bookings.service';
import { CheckOutReminderService } from './check-out-reminder.service';
import { ChangeRequestsController } from './change-requests.controller';
import { ChangeRequestsService } from './change-requests.service';
import { DisputesController } from './disputes.controller';
import { DisputesService } from './disputes.service';
import { FrontDeskController } from './front-desk.controller';
import { FrontDeskService } from './front-desk.service';
import { HoldExpiryService } from './hold-expiry.service';
import { HotelBookingsController } from './hotel-bookings.controller';
import { HotelBookingsService } from './hotel-bookings.service';
import { NoShowService } from './no-show.service';
import { RefundDecisionsService } from './refund-decisions.service';
import { SepayPayment } from './sepay-payment';
import { SettlementService } from './settlement.service';

@Module({
  imports: [
    PricingModule,
    AvailabilityModule,
    forwardRef(() => WalletsModule),
    NotificationsModule,
    PromotionsModule,
    LoyaltyModule,
    AddOnsModule,
    AlertsModule,
  ],
  controllers: [
    BookingsController,
    HotelBookingsController,
    FrontDeskController,
    ChangeRequestsController,
    DisputesController,
  ],
  providers: [
    AutoCheckOutService,
    BookingsService,
    BookingCancellationService,
    BookingMailer,
    ChangeRequestsService,
    CheckOutReminderService,
    DisputesService,
    FrontDeskService,
    HotelBookingsService,
    RefundDecisionsService,
    HoldExpiryService,
    NoShowService,
    SepayPayment,
    SettlementService,
  ],
  exports: [
    BookingsService,
    BookingCancellationService,
    BookingMailer,
    HoldExpiryService,
    RefundDecisionsService,
  ],
})
export class BookingsModule {}
