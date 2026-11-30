import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { PushTokenController } from './push-token.controller';
import { PushService } from './push.service';

@Module({
  controllers: [NotificationsController, PushTokenController],
  providers: [NotificationsService, PushService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
