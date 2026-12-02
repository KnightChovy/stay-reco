/**
 * One look for every email (decisions E1–E3, 02/12/2026): a short branded HTML page and the same content as plain
 * text, sent together. Plain-text-only messages of one or two lines with a bare code or link are what spam filters
 * expect from phishing, so each email also says why the recipient gets it and that StayReco never asks for secrets.
 */

/** A paragraph, a table of facts, a code to type, a button, or a small grey note. */
export type MailBlock =
  | string
  | { facts: [label: string, value: string][] }
  | { code: string; caption: string }
  | { action: string; url: string }
  | { note: string };

export interface MailContent {
  /** "Xin chào An,"; left out when the name is not known. */
  greeting?: string;
  blocks: MailBlock[];
  /** Why this address gets the email, shown in the footer. */
  reason: string;
}

export interface MailBrand {
  webAppUrl: string;
  /** Where replies go; when set, the footer invites the reader to reply. */
  replyTo?: string;
}

const BRAND = '#124b6d';
const TEXT = '#1f2937';
const MUTED = '#6b7280';
const FONT =
  "font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";
const SAFETY =
  'StayReco không bao giờ yêu cầu bạn cung cấp mật khẩu hay mã xác thực qua email, tin nhắn hoặc điện thoại.';

const escape = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** Only web links become buttons; anything else is shown as text. */
const isWebLink = (url: string) => /^https?:\/\/[^\s"'<>]+$/i.test(url);

/** "Nhãn: giá trị", the label short and without a full stop; "14:00" or a sentence ending in ":" is not one. */
const FACT = /^(?:- )?([^:.\n]{1,40}): (.+)$/;
const LINK = /^([^:\n]{1,40}): (https?:\/\/\S+)$/;

/**
 * The blocks of an email written as lines, the way the booking, account and withdrawal emails are: "Label: https://…"
 * becomes a button, consecutive "Label: value" lines a table of facts, any other line a paragraph; empty lines only
 * separated paragraphs and are dropped.
 */
export function blocksFromLines(lines: string[]): MailBlock[] {
  const blocks: MailBlock[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const link = LINK.exec(line);
    if (link) {
      blocks.push({ action: link[1], url: link[2] });
      continue;
    }
    const fact = FACT.exec(line);
    if (fact) {
      const last = blocks.at(-1);
      if (last && typeof last === 'object' && 'facts' in last)
        last.facts.push([fact[1], fact[2]]);
      else blocks.push({ facts: [[fact[1], fact[2]]] });
      continue;
    }
    blocks.push(line);
  }
  return blocks;
}

export function renderMail(
  content: MailContent,
  brand: MailBrand,
): { text: string; html: string } {
  return { text: renderText(content, brand), html: renderHtml(content, brand) };
}

function footerLines(content: MailContent, brand: MailBrand): string[] {
  const help = brand.replyTo
    ? `Cần hỗ trợ? Trả lời email này hoặc viết tới ${brand.replyTo}.`
    : `Cần hỗ trợ? Truy cập ${brand.webAppUrl}.`;
  return [content.reason, help, SAFETY];
}

function renderText(content: MailContent, brand: MailBrand): string {
  const parts: string[] = [];
  if (content.greeting) parts.push(content.greeting);
  for (const block of content.blocks) {
    if (typeof block === 'string') parts.push(block);
    else if ('facts' in block)
      parts.push(
        block.facts.map(([label, value]) => `${label}: ${value}`).join('\n'),
      );
    else if ('code' in block) parts.push(`${block.caption}: ${block.code}`);
    else if ('action' in block) parts.push(`${block.action}: ${block.url}`);
    else parts.push(block.note);
  }
  parts.push(
    [
      '--',
      `StayReco · ${brand.webAppUrl}`,
      ...footerLines(content, brand),
    ].join('\n'),
  );
  return parts.join('\n\n');
}

function renderHtml(content: MailContent, brand: MailBrand): string {
  const body: string[] = [];
  const paragraph = (html: string) =>
    `<p style="margin:0 0 16px;${FONT}font-size:15px;line-height:1.6;color:${TEXT};">${html}</p>`;
  if (content.greeting) body.push(paragraph(escape(content.greeting)));

  for (const block of content.blocks) {
    if (typeof block === 'string') {
      body.push(paragraph(escape(block)));
    } else if ('facts' in block) {
      const rows = block.facts
        .map(
          ([label, value]) =>
            `<tr><td style="padding:8px 12px;${FONT}font-size:14px;color:${MUTED};white-space:nowrap;vertical-align:top;border-bottom:1px solid #eef0f3;">${escape(label)}</td>` +
            `<td style="padding:8px 12px;${FONT}font-size:14px;color:${TEXT};vertical-align:top;border-bottom:1px solid #eef0f3;">${escape(value)}</td></tr>`,
        )
        .join('');
      body.push(
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border:1px solid #eef0f3;border-radius:8px;border-collapse:separate;">${rows}</table>`,
      );
    } else if ('code' in block) {
      body.push(
        `<p style="margin:0 0 8px;${FONT}font-size:14px;color:${MUTED};">${escape(block.caption)}</p>` +
          `<p style="margin:0 0 20px;padding:14px 0;text-align:center;background:#f1f6f9;border-radius:8px;font-family:'Courier New',monospace;font-size:30px;font-weight:bold;letter-spacing:8px;color:${BRAND};">${escape(block.code)}</p>`,
      );
    } else if ('action' in block) {
      if (!isWebLink(block.url)) {
        body.push(paragraph(`${escape(block.action)}: ${escape(block.url)}`));
        continue;
      }
      const url = escape(block.url);
      body.push(
        `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 12px;"><tr><td style="border-radius:8px;background:${BRAND};">` +
          `<a href="${url}" style="display:inline-block;padding:12px 24px;${FONT}font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:8px;">${escape(block.action)}</a>` +
          `</td></tr></table>` +
          `<p style="margin:0 0 20px;${FONT}font-size:12px;line-height:1.5;color:${MUTED};word-break:break-all;">Nếu nút không hoạt động, mở liên kết: <a href="${url}" style="color:${BRAND};">${url}</a></p>`,
      );
    } else {
      body.push(
        `<p style="margin:0 0 16px;${FONT}font-size:13px;line-height:1.5;color:${MUTED};">${escape(block.note)}</p>`,
      );
    }
  }

  // The first sentence is shown by mail apps next to the subject.
  const firstText =
    content.blocks.find((b): b is string => typeof b === 'string') ?? '';
  const footer = footerLines(content, brand)
    .map(
      (line) =>
        `<p style="margin:0 0 6px;${FONT}font-size:12px;line-height:1.5;color:${MUTED};">${escape(line)}</p>`,
    )
    .join('');
  const site = escape(brand.webAppUrl);

  return [
    '<!DOCTYPE html>',
    '<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>StayReco</title></head>',
    `<body style="margin:0;padding:0;background:#f4f5f7;">`,
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escape(firstText)}</div>`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;"><tr><td align="center" style="padding:24px 12px;">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;">`,
    `<tr><td style="background:${BRAND};padding:20px 32px;"><a href="${site}" style="${FONT}font-size:22px;font-weight:bold;color:#ffffff;text-decoration:none;">StayReco</a></td></tr>`,
    `<tr><td style="padding:32px;">${body.join('')}</td></tr>`,
    `<tr><td style="padding:20px 32px;background:#fafbfc;border-top:1px solid #eef0f3;">${footer}<p style="margin:8px 0 0;${FONT}font-size:12px;color:${MUTED};">© StayReco · <a href="${site}" style="color:${MUTED};">${site}</a></p></td></tr>`,
    '</table></td></tr></table></body></html>',
  ].join('');
}
