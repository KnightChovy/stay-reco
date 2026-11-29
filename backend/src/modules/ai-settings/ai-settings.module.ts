import { Global, Module } from '@nestjs/common';
import { AiSettingsService } from './ai-settings.service';

/** The system AI settings (UC81), read by every AI call: global, so no module has to import it. */
@Global()
@Module({
  providers: [AiSettingsService],
  exports: [AiSettingsService],
})
export class AiSettingsModule {}
