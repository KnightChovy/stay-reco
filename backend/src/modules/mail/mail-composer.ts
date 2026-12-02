import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { type MailContent, renderMail } from './mail-layout';
import type { MailMessage } from './mail.service';

/** Turns the content of an email into the message sent: the branded HTML and the same text, with the footer. */
@Injectable()
export class MailComposer {
  constructor(private readonly config: ConfigService<Env, true>) {}

  compose(to: string, subject: string, content: MailContent): MailMessage {
    return { to, subject, ...renderMail(content, this.brand()) };
  }

  /** The web app address without a trailing slash, for links in the emails. */
  webApp(): string {
    return this.config.get('WEB_APP_URL', { infer: true }).replace(/\/$/, '');
  }

  private brand() {
    return {
      webAppUrl: this.webApp(),
      replyTo: this.config.get('MAIL_REPLY_TO', { infer: true }),
    };
  }
}
