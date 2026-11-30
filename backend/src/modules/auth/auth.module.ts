import { Module } from '@nestjs/common';
import { RecommendationsModule } from '../recommendations/recommendations.module';
import { AuthController } from './auth.controller';
import { ProfileController } from './profile.controller';
import { AuthService } from './services/auth.service';
import { PasswordService } from './services/password.service';
import { ProfileService } from './services/profile.service';
import { SocialIdentityService } from './services/social-identity.service';
import { TokenService } from './services/token.service';
import { VerificationService } from './services/verification.service';

@Module({
  // Editing a customer's age, gender or nationality rescores their recommendations (their group).
  imports: [RecommendationsModule],
  controllers: [AuthController, ProfileController],
  providers: [
    AuthService,
    PasswordService,
    ProfileService,
    SocialIdentityService,
    TokenService,
    VerificationService,
  ],
})
export class AuthModule {}
