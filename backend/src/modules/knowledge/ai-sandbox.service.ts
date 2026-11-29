import { Injectable } from '@nestjs/common';
import type { AiSandboxInput, SandboxResult } from '@stayreco/shared';
import { AiSettingsService } from '../ai-settings/ai-settings.service';
import { AiService } from '../marketing/ai.service';
import { KnowledgeService } from './knowledge.service';

/**
 * The admin's sandbox on /admin/ai-settings (UC81): a prompt run through the same checks as a customer's message (a
 * banned word stops it before the model), with what the knowledge search finds, on the assistant's model and safety
 * level. Billed to the platform, like the embeddings.
 */
@Injectable()
export class AiSandboxService {
  constructor(
    private readonly ai: AiService,
    private readonly settings: AiSettingsService,
    private readonly knowledge: KnowledgeService,
  ) {}

  async run(input: AiSandboxInput): Promise<SandboxResult> {
    const { models } = await this.settings.settings();
    const blockedTerm = await this.settings.blockedTerm(input.prompt);
    if (blockedTerm) {
      return {
        text: 'Tin nhắn chứa từ bị chặn nên trợ lý không gửi tới mô hình.',
        model: models.assistant,
        latencyMs: 0,
        costUsd: 0,
        blockedTerm,
        knowledge: [],
      };
    }
    const knowledge = input.useKnowledge
      ? await this.knowledge.search(input.prompt)
      : [];
    const system = [
      'Bạn là trợ lý đặt phòng của StayReco (bản chạy thử của quản trị viên, không có công cụ tra cứu).',
      'Trả lời ngắn gọn bằng tiếng Việt.',
      knowledge.length
        ? `Chỉ trả lời theo các đoạn tri thức sau; không có thông tin thì nói là chưa chắc:\n${knowledge
            .map((k) => `- [${k.title}] ${k.text}`)
            .join('\n')}`
        : 'Không có đoạn tri thức nào được cung cấp.',
    ].join('\n');
    const result = await this.ai.sandbox(system, input.prompt);
    return { ...result, blockedTerm: null, knowledge };
  }
}
