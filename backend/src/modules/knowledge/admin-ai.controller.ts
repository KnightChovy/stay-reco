import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  aiApiKeySchema,
  aiSandboxSchema,
  aiSettingsResponseSchema,
  createKnowledgeArticleSchema,
  knowledgeArticleResponseSchema,
  knowledgeCategoryResponseSchema,
  knowledgeHitResponseSchema,
  knowledgeSearchQuerySchema,
  reindexResultResponseSchema,
  sandboxResultResponseSchema,
  updateAiSettingsSchema,
  updateKnowledgeArticleSchema,
  z,
} from '@stayreco/shared';
import {
  type AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import {
  ReqMeta,
  type RequestMeta,
} from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ErrorCode } from '../../common/errors/error-code';
import { zodDto } from '../../common/pipes/validation';
import { ApiData, ApiErrors } from '../../common/swagger/api-docs.decorators';
import { UserRole } from '../../generated/prisma/client';
import { AiSettingsService } from '../ai-settings/ai-settings.service';
import { AiSandboxService } from './ai-sandbox.service';
import { KnowledgeService } from './knowledge.service';

class UpdateAiSettingsDto extends zodDto(updateAiSettingsSchema) {}
class AiApiKeyDto extends zodDto(aiApiKeySchema) {}
class AiSandboxDto extends zodDto(aiSandboxSchema) {}
class CreateKnowledgeArticleDto extends zodDto(createKnowledgeArticleSchema) {}
class UpdateKnowledgeArticleDto extends zodDto(updateKnowledgeArticleSchema) {}
class KnowledgeSearchQueryDto extends zodDto(knowledgeSearchQuerySchema) {}

/** System AI settings (UC81, SRS 3.16.8) and the knowledge base the assistant answers from (3.4.5). `ADMIN` only. */
@ApiTags('admin')
@Roles(UserRole.ADMIN)
@Controller('admin')
export class AdminAiController {
  constructor(
    private readonly settings: AiSettingsService,
    private readonly knowledge: KnowledgeService,
    private readonly sandbox: AiSandboxService,
  ) {}

  @ApiOperation({
    summary: 'System AI settings',
    description:
      "The model of each AI function, the Gemini key (masked: only whether it is set, where it comes from and its last 4 characters), the limits, the safety filters, this month's use (cost, calls, tokens, average latency, assistant messages today, 👍 of answers) and the knowledge index. Before the admin saves anything the server environment decides (GEMINI_*, AI_*_BUDGET_USD).",
  })
  @ApiData(aiSettingsResponseSchema)
  @Get('ai-settings')
  view() {
    return this.settings.view();
  }

  @ApiOperation({
    summary: 'Change the system AI settings',
    description:
      "Any subset; a null limit removes it. Takes effect within 15 seconds on every server. `assistantEnabled: false` makes the assistant answer `503 AI_UNAVAILABLE`, `marketingEnabled: false` the AI writer; `limits.assistantMessagesPerDay` makes a customer over it get `429 AI_LIMIT_REACHED` until midnight (Vietnam); a customer message holding one of `safety.blockedTerms` (ignoring case and accents) gets `400 AI_BLOCKED_CONTENT`; `safety.level` sets the model's own harm filters. Audited with before and after.",
  })
  @ApiData(aiSettingsResponseSchema)
  @Patch('ai-settings')
  update(
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateAiSettingsDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.settings.update(user.accountId, dto, meta);
  }

  @ApiOperation({
    summary: 'Set the Gemini API key',
    description:
      'Replaces the key every AI call uses, stored encrypted (AES-256-GCM). It is never returned again: the settings show its last 4 characters. Audited without the key.',
  })
  @ApiData(aiSettingsResponseSchema)
  @Put('ai-settings/api-key')
  setKey(
    @CurrentUser() user: AuthUser,
    @Body() dto: AiApiKeyDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.settings.setApiKey(user.accountId, dto.apiKey, meta);
  }

  @ApiOperation({
    summary: 'Remove the Gemini API key set here',
    description:
      'Back to GEMINI_API_KEY of the server; with none, the AI functions answer 503 AI_UNAVAILABLE.',
  })
  @ApiData(aiSettingsResponseSchema)
  @Delete('ai-settings/api-key')
  clearKey(@CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.settings.clearApiKey(user.accountId, meta);
  }

  @ApiOperation({
    summary: 'Try a prompt',
    description:
      "Runs one prompt with the assistant's model and safety level, without tools: a banned word stops it before the model (`blockedTerm`), and with `useKnowledge` the knowledge search runs first and its passages are given to the model, as the assistant does. Billed to the platform.",
  })
  @ApiData(sandboxResultResponseSchema, HttpStatus.OK)
  @ApiErrors(ErrorCode.AI_UNAVAILABLE, ErrorCode.AI_REFUSED)
  @Post('ai-settings/sandbox')
  @HttpCode(HttpStatus.OK)
  runSandbox(@Body() dto: AiSandboxDto) {
    return this.sandbox.run(dto);
  }

  @ApiOperation({ summary: 'Knowledge categories' })
  @ApiData(z.array(knowledgeCategoryResponseSchema))
  @Get('knowledge-categories')
  categories() {
    return this.knowledge.categories();
  }

  @ApiOperation({
    summary: 'Knowledge articles',
    description:
      'The platform articles the assistant answers policy questions from, with how many chunks each has in the index and how many of them have a vector.',
  })
  @ApiData(z.array(knowledgeArticleResponseSchema))
  @Get('knowledge-articles')
  articles() {
    return this.knowledge.articles();
  }

  @ApiOperation({
    summary: 'Write a knowledge article',
    description:
      'Indexed at once (3.4.5): split into chunks, each with its vector when the model is reachable. An unpublished article is kept out of the index.',
  })
  @ApiData(knowledgeArticleResponseSchema, HttpStatus.CREATED)
  @ApiErrors(ErrorCode.KNOWLEDGE_ARTICLE_NOT_FOUND)
  @Post('knowledge-articles')
  create(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateKnowledgeArticleDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.knowledge.createArticle(user.accountId, dto, meta);
  }

  @ApiOperation({
    summary: 'Change a knowledge article',
    description: 'Its chunks are replaced at once; unpublishing removes them.',
  })
  @ApiData(knowledgeArticleResponseSchema)
  @ApiErrors(ErrorCode.KNOWLEDGE_ARTICLE_NOT_FOUND)
  @Patch('knowledge-articles/:id')
  updateArticle(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateKnowledgeArticleDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.knowledge.updateArticle(user.accountId, id, dto, meta);
  }

  @ApiOperation({
    summary: 'Remove a knowledge article',
    description: 'Its chunks go with it.',
  })
  @ApiErrors(ErrorCode.KNOWLEDGE_ARTICLE_NOT_FOUND)
  @Delete('knowledge-articles/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteArticle(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.knowledge.deleteArticle(user.accountId, id, meta);
  }

  @ApiOperation({
    summary: 'What the assistant would find',
    description:
      "The passages `search_knowledge` returns for a question: platform articles, and the hotel's own description and room types when `hotelId` is given. `method` says whether they were found by meaning (vectors) or by words (no key, or no vectors yet).",
  })
  @ApiData(z.array(knowledgeHitResponseSchema))
  @Get('knowledge/search')
  search(@Query() query: KnowledgeSearchQueryDto) {
    return this.knowledge.search(query.q, { hotelId: query.hotelId, limit: 5 });
  }

  @ApiOperation({
    summary: 'Index everything that changed',
    description:
      'Articles, active hotels and their room types whose chunks are missing, older than the source, or still without a vector while a key is set. The minute job does the same, 40 sources at a time.',
  })
  @ApiData(reindexResultResponseSchema, HttpStatus.OK)
  @Post('knowledge/reindex')
  @HttpCode(HttpStatus.OK)
  reindex() {
    return this.knowledge.reindexAll();
  }
}
