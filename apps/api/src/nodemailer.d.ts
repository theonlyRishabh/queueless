// Type declarations for nodemailer to satisfy TypeScript in Docker build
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

export = nodemailer;
export as namespace nodemailer;
