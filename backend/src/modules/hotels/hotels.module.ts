import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { HotelImagesController } from './hotel-images.controller';
import { HotelImagesService } from './hotel-images.service';
import { HotelPublishingController } from './hotel-publishing.controller';
import { HotelPublishingService } from './hotel-publishing.service';
import { HotelsController } from './hotels.controller';
import { HotelsService } from './hotels.service';
import { HotelImportController } from './import/hotel-import.controller';
import { HotelImportService } from './import/hotel-import.service';
import { PublishHotelsDueService } from './publish-hotels-due.service';

@Module({
  imports: [NotificationsModule],
  // HotelImportController first: its `hotels/import/...` routes must be matched before `hotels/:hotelId`.
  controllers: [
    HotelImportController,
    HotelsController,
    HotelImagesController,
    HotelPublishingController,
  ],
  providers: [
    HotelsService,
    HotelImagesService,
    HotelImportService,
    HotelPublishingService,
    PublishHotelsDueService,
  ],
})
export class HotelsModule {}
