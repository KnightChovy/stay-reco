import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { AlertDetectionService } from './alert-detection.service';
import { AlertsController } from './alerts.controller';
import { AlertsService } from './alerts.service';

/** Unusual bookings, failed payments, low reviews and negative balances, raised and handled (3.8.4-3.8.5). */
@Module({
  imports: [NotificationsModule],
  controllers: [AlertsController],
  providers: [AlertsService, AlertDetectionService],
  exports: [AlertDetectionService],
})
export class AlertsModule {}
