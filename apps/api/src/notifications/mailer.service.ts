import { Injectable, Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { PRODUCT_NAME } from '@queueless/shared';
import { AppConfigService } from '../core/config.service';

// Local declaration for nodemailer to satisfy TypeScript in Docker build
declare module 'nodemailer' {
  export interface Attachment {
    filename?: string;
    content?: string | Buffer | NodeJS.ReadableStream;
    path?: string;
    href?: string;
    contentType?: string;
    encoding?: string;
    contentDisposition?: string;
    cid?: string;
    raw?: string | Buffer | NodeJS.ReadableStream | { content: string | Buffer | NodeJS.ReadableStream };
  }

  export interface Address {
    name?: string;
    address: string;
  }

  export interface MailOptions {
    from?: string | { name?: string; address: string };
    to?: string | { name?: string; address: string } | Array<string | { name?: string; address: string }>;
    cc?: string | { name?: string; address: string } | Array<string | { name?: string; address: string }>;
    bcc?: string | { name?: string; address: string } | Array<string | { name?: string; address: string }>;
    subject?: string;
    text?: string;
    html?: string;
    attachments?: Array<{
      filename?: string;
      content?: string | Buffer | NodeJS.ReadableStream;
      path?: string;
      href?: string;
      contentType?: string;
      encoding?: string;
      contentDisposition?: string;
      cid?: string;
      raw?: string | Buffer | NodeJS.ReadableStream | { content: string | Buffer | NodeJS.ReadableStream };
    }>;
    headers?: Record<string, string>;
    messageId?: string;
    date?: Date | string;
    encoding?: string;
    priority?: 'high' | 'normal' | 'low';
    replyTo?: string | { name?: string; address: string };
    inReplyTo?: string;
    references?: string;
  }

  export interface SentMessageInfo {
    accepted: string[];
    rejected: string[];
    envelopeTime: number;
    messageTime: number;
    messageSize: number;
    response: string;
    envelope: { from: string; to: string[] };
    messageId: string;
  }

  export interface TransporterOptions {
    host?: string;
    port?: number;
    secure?: boolean;
    auth?: { user: string; pass: string };
    tls?: { rejectUnauthorized?: boolean };
    pool?: boolean;
    maxConnections?: number;
    maxMessages?: number;
    rateDelta?: number;
    rateLimit?: number;
  }

  export class Transporter {
    constructor(options?: TransporterOptions);
    sendMail(mailOptions: any): Promise<any>;
    sendMail(mailOptions: any, callback: (err: Error | null, info: any) => void): void;
    verify(callback: (err: Error | null, success: boolean) => void): void;
    verify(): Promise<boolean>;
    close(): void;
    on(event: 'idle', listener: () => void): this;
    on(event: 'error', listener: (err: Error) => void): this;
  }

  export function createTransport(options: TransporterOptions | string): Transporter;
  export function createTestAccount(callback: (err: Error | null, account: any) => void): void;
  export function createTestAccount(): Promise<any>;
  export function getTestMessageUrl(info: any): string;
}

export interface MailSendInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
  tag?: string;
}

export interface MailSendResult {
  simulated: boolean;
  id: string;
}

export interface EmailLayoutInput {
  title: string;
  intro: string;
  cta?: { label: string; url: string };
  footnote?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function emailLayout(input: EmailLayoutInput): string {
  const cta = input.cta
    ? `<tr><td style="padding:8px 0 24px 0"><a href="${escapeHtml(input.cta.url)}" style="display:inline-block;background:#635BFF;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:13px 26px;border-radius:10px">${escapeHtml(input.cta.label)}</a></td></tr>`
    : '';
  const footnote = input.footnote
    ? `<tr><td style="padding-top:16px;border-top:1px solid #E5E7EB;color:#6B7280;font-size:12px;line-height:18px">${escapeHtml(input.footnote)}</td></tr>`
    : '';
  return `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F8FAFC;padding:32px 12px">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;padding:32px;border:1px solid #E5E7EB">
            <tr><td style="padding-bottom:20px;font-size:18px;font-weight:700;color:#111827">${escapeHtml(PRODUCT_NAME)}</td></tr>
            <tr><td style="font-size:20px;font-weight:700;padding-bottom:12px">${escapeHtml(input.title)}</td></tr>
            <tr><td style="font-size:15px;line-height:24px;color:#374151;padding-bottom:20px">${escapeHtml(input.intro)}</td></tr>
            ${cta}
            ${footnote}
            <tr><td style="padding-top:20px;color:#9CA3AF;font-size:12px">Sent by ${escapeHtml(PRODUCT_NAME)} — Less Waiting. More Living.</td></tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

@Injectable()
export class MailerService {
  private readonly logger = new Logger('MailerService');
  private readonly recentMessages: Array<MailSendInput & { at: string; id: string; simulated: boolean }> = [];
  private transporter: nodemailer.Transporter | null = null;

  constructor(private readonly config: AppConfigService) {
    this.initTransporter();
  }

  private initTransporter(): void {
    const smtp = this.config.email.smtp;
    this.logger.debug(`SMTP config: host=${smtp.host} user=${smtp.user} passLen=${smtp.pass?.length ?? 0} port=${smtp.port} secure=${smtp.secure}`);
    if (smtp.host && smtp.user && smtp.pass) {
      this.transporter = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        auth: { user: smtp.user, pass: smtp.pass },
      });
      this.transporter.verify().catch((err: Error) => {
        this.logger.warn(`SMTP transport verification failed: ${err.message}`);
      });
      this.logger.log(`SMTP transport initialized: ${smtp.host}:${smtp.port}`);
    } else {
      this.logger.warn('SMTP transport NOT initialized (missing host/user/pass)');
    }
  }

  async send(input: MailSendInput): Promise<MailSendResult> {
    if (this.transporter) {
      return this.sendViaSmtp(input);
    }
    return this.sendViaResend(input);
  }

  private async sendViaSmtp(input: MailSendInput): Promise<MailSendResult> {
    try {
      const info = await this.transporter!.sendMail({
        from: this.config.email.from,
        to: input.to,
        subject: input.subject,
        text: input.text,
        html: input.html,
      });
      const id = info.messageId ?? `smtp_${Date.now().toString(36)}`;
      this.record(input, id, false);
      return { simulated: false, id };
    } catch (err) {
      this.record(input, 'failed', true);
      this.logger.error(`[email:smtp:failed] to=${input.to} subject="${input.subject}"`, err instanceof Error ? err.message : String(err));
      return { simulated: true, id: 'failed' };
    }
  }

  private async sendViaResend(input: MailSendInput): Promise<MailSendResult> {
    const apiKey = this.config.email.apiKey;
    if (!apiKey) {
      const id = `sim_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      this.record(input, id, true);
      this.logger.log(`[email:simulated] to=${input.to} subject="${input.subject}" tag=${input.tag ?? 'general'}`);
      return { simulated: true, id };
    }
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: this.config.email.from,
          to: [input.to],
          subject: input.subject,
          text: input.text,
          ...(input.html ? { html: input.html } : {}),
        }),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Email provider responded ${res.status}: ${body.slice(0, 300)}`);
      }
      const json = (await res.json().catch(() => ({}))) as { id?: string };
      const id = json.id ?? `email_${Date.now().toString(36)}`;
      this.record(input, id, false);
      return { simulated: false, id };
    } catch (err) {
      this.record(input, 'failed', true);
      this.logger.error(`[email:resend:failed] to=${input.to} subject="${input.subject}"`, err instanceof Error ? err.message : String(err));
      return { simulated: true, id: 'failed' };
    }
  }

  recent(): ReadonlyArray<MailSendInput & { at: string; id: string; simulated: boolean }> {
    return this.recentMessages;
  }

  clearRecent(): void {
    this.recentMessages.length = 0;
  }

  private record(input: MailSendInput, id: string, simulated: boolean): void {
    this.recentMessages.push({ ...input, id, simulated, at: new Date().toISOString() });
    if (this.recentMessages.length > 100) this.recentMessages.splice(0, this.recentMessages.length - 100);
  }
}