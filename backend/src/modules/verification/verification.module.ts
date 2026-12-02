import { Module } from '@nestjs/common';
import { UploadsController } from './uploads.controller';
import { VerificationDraftController } from './verification-draft.controller';
import { VerificationDraftService } from './verification-draft.service';
import { VerificationMailer } from './verification-mailer';
import { VerificationController } from './verification.controller';
import { VerificationService } from './verification.service';

@Module({
  controllers: [
    UploadsController,
    VerificationController,
    VerificationDraftController,
  ],
  providers: [
    VerificationService,
    VerificationDraftService,
    VerificationMailer,
  ],
})
export class VerificationModule {}
