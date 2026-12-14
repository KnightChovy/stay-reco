import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller';
import { HotelAccessModule } from './common/hotel-access/hotel-access.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { Env, validateEnv } from './config/env';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { AvailabilityModule } from './modules/availability/availability.module';
import { BookingsModule } from './modules/bookings/bookings.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { HotelsModule } from './modules/hotels/hotels.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { PayoutsModule } from './modules/payouts/payouts.module';
import { PlatformModule } from './modules/platform/platform.module';
import { AdminModule } from './modules/admin/admin.module';
import { PricingModule } from './modules/pricing/pricing.module';
import { AddOnsModule } from './modules/add-ons/add-ons.module';
import { RoomsModule } from './modules/rooms/rooms.module';
import { StaffModule } from './modules/staff/staff.module';
import { StatsModule } from './modules/stats/stats.module';
import { StaysModule } from './modules/stays/stays.module';
import { MailModule } from './modules/mail/mail.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { ReviewsModule } from './modules/reviews/reviews.module';
import { LoyaltyModule } from './modules/loyalty/loyalty.module';
import { MarketingModule } from './modules/marketing/marketing.module';
import { OnboardingModule } from './modules/onboarding/onboarding.module';
import { PreferencesModule } from './modules/preferences/preferences.module';
import { PromotionsModule } from './modules/promotions/promotions.module';
import { RecommendationsModule } from './modules/recommendations/recommendations.module';
import { AssistantModule } from './modules/assistant/assistant.module';
import { AiSettingsModule } from './modules/ai-settings/ai-settings.module';
import { BookingLimitsModule } from './modules/booking-limits/booking-limits.module';
import { AlertsModule } from './modules/alerts/alerts.module';
import { KnowledgeModule } from './modules/knowledge/knowledge.module';
import { StorageModule } from './modules/storage/storage.module';
import { VerificationModule } from './modules/verification/verification.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        throttlers: [{ name: 'default', ttl: 60_000, limit: 100 }],
        skipIf: () => config.get('NODE_ENV', { infer: true }) === 'test',
      }),
    }),
    JwtModule.registerAsync({
      global: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        secret: config.get('JWT_ACCESS_SECRET', { infer: true }),
        signOptions: {
          expiresIn: config.get('JWT_ACCESS_TTL_SECONDS', { infer: true }),
        },
      }),
    }),
    PrismaModule,
    HotelAccessModule,
    MailModule,
    StorageModule,
    AuditModule,
    AuthModule,
    CatalogModule,
    HotelsModule,
    RoomsModule,
    PricingModule,
    AddOnsModule,
    AvailabilityModule,
    StaysModule,
    BookingsModule,
    PaymentsModule,
    PayoutsModule,
    PlatformModule,
    AdminModule,
    StaffModule,
    VerificationModule,
    StatsModule,
    NotificationsModule,
    ReviewsModule,
    PromotionsModule,
    LoyaltyModule,
    PreferencesModule,
    RecommendationsModule,
    AssistantModule,
    AiSettingsModule,
    BookingLimitsModule,
    KnowledgeModule,
    AlertsModule,
    OnboardingModule,
    MarketingModule,
  ],
  controllers: [AppController],
  providers: [
    // Order matters: rate limit → authenticate → authorize.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
