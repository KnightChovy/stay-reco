import { Module } from '@nestjs/common';
import { BookingsModule } from '../bookings/bookings.module';
import { LoyaltyModule } from '../loyalty/loyalty.module';
import { PromotionsModule } from '../promotions/promotions.module';
import { WalletsModule } from '../wallets/wallets.module';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { MarketingModule } from '../marketing/marketing.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RecommendationsModule } from '../recommendations/recommendations.module';
import { StaysModule } from '../stays/stays.module';
import { AssistantController } from './assistant.controller';
import { AssistantService } from './assistant.service';
import { AssistantTools } from './assistant.tools';
import { HandoffService } from './handoff.service';
import { HotelConversationsController } from './hotel-conversations.controller';

@Module({
  imports: [
    MarketingModule,
    NotificationsModule,
    StaysModule,
    BookingsModule,
    RecommendationsModule,
    PromotionsModule,
    LoyaltyModule,
    WalletsModule,
    KnowledgeModule,
  ],
  controllers: [AssistantController, HotelConversationsController],
  providers: [AssistantService, AssistantTools, HandoffService],
})
export class AssistantModule {}
