import { Module } from '@nestjs/common';
import { HotelImagesController } from './hotel-images.controller';
import { HotelImagesService } from './hotel-images.service';
import { HotelsController } from './hotels.controller';
import { HotelsService } from './hotels.service';
import { HotelImportController } from './import/hotel-import.controller';
import { HotelImportService } from './import/hotel-import.service';

@Module({
  // HotelImportController first: its `hotels/import/...` routes must be matched before `hotels/:hotelId`.
  controllers: [HotelImportController, HotelsController, HotelImagesController],
  providers: [HotelsService, HotelImagesService, HotelImportService],
})
export class HotelsModule {}
