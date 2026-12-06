import { Module } from '@nestjs/common';
import { AlertsModule } from '../alerts/alerts.module';
import { RecommendationsModule } from '../recommendations/recommendations.module';
import { StorageModule } from '../storage/storage.module';
import { ContentReportsService } from './content-reports.service';
import { ReviewImagesController } from './review-images.controller';
import { ReviewImagesService } from './review-images.service';
import { ReviewsController } from './reviews.controller';
import { ReviewsService } from './reviews.service';

@Module({
  imports: [StorageModule, AlertsModule, RecommendationsModule],
  controllers: [ReviewsController, ReviewImagesController],
  providers: [ReviewsService, ReviewImagesService, ContentReportsService],
  exports: [ReviewsService],
})
export class ReviewsModule {}
