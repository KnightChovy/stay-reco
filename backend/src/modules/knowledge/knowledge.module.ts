import { Module } from '@nestjs/common';
import { MarketingModule } from '../marketing/marketing.module';
import { AdminAiController } from './admin-ai.controller';
import { AiSandboxService } from './ai-sandbox.service';
import { KnowledgeIndexJob } from './knowledge-index.job';
import { KnowledgeService } from './knowledge.service';

/** The embedding pipeline and knowledge search (3.4.5), and the admin's AI settings screen (UC81). */
@Module({
  imports: [MarketingModule],
  controllers: [AdminAiController],
  providers: [KnowledgeService, KnowledgeIndexJob, AiSandboxService],
  exports: [KnowledgeService],
})
export class KnowledgeModule {}
