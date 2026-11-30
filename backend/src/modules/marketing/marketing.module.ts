import { Module } from '@nestjs/common';
import { BlogController } from './blog.controller';
import { BlogService } from './blog.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { AiService } from './ai.service';
import { BrandVoiceService } from './brand-voice.service';
import { ContentIdeasService } from './content-ideas.service';
import { ContentImagesService } from './content-images.service';
import { ContentController } from './content.controller';
import { ContentService } from './content.service';
import { MarketingController } from './marketing.controller';
import { MetricsService } from './metrics.service';
import { PublishDueService } from './publish-due.service';
import { FacebookPublisher } from './publishers/facebook.publisher';
import { InstagramPublisher } from './publishers/instagram.publisher';
import { PublisherRegistry } from './publishers/publisher.registry';
import { TiktokPublisher } from './publishers/tiktok.publisher';
import { ScheduleService } from './schedule.service';
import { FacebookOauthService } from './facebook-oauth.service';
import { SocialAccountsService } from './social-accounts.service';
import { SocialController } from './social.controller';

@Module({
  imports: [NotificationsModule],
  controllers: [
    MarketingController,
    ContentController,
    SocialController,
    BlogController,
  ],
  providers: [
    BlogService,
    AiService,
    BrandVoiceService,
    ContentService,
    ContentIdeasService,
    ContentImagesService,
    SocialAccountsService,
    FacebookOauthService,
    ScheduleService,
    MetricsService,
    PublishDueService,
    FacebookPublisher,
    InstagramPublisher,
    TiktokPublisher,
    PublisherRegistry,
  ],
  exports: [AiService, BrandVoiceService, ScheduleService, PublishDueService],
})
export class MarketingModule {}
