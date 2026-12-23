declare module 'nodemailer' {
  import { Stream } from 'stream';

  export interface Attachment {
    filename?: string;
    content?: string | Buffer | Stream;
    path?: string;
    href?: string;
    contentType?: string;
    encoding?: string;
    contentDisposition?: string;
    cid?: string;
    raw?: string | Buffer | Stream | { content: string | Buffer | Stream };
  }

  export interface Address {
    name?: string;
    address: string;
  }

  export interface MailOptions {
    from?: string | Address;
    to?: string | Address | Array<string | Address>;
    cc?: string | Address | Array<string | Address>;
    bcc?: string | Address | Array<string | Address>;
    subject?: string;
    text?: string;
    html?: string;
    attachments?: Attachment[];
    headers?: Record<string, string>;
    messageId?: string;
    date?: Date | string;
    encoding?: string;
    priority?: 'high' | 'normal' | 'low';
    replyTo?: string | Address;
    inReplyTo?: string;
    references?: string;
    watchHtml?: string;
    icalEvent?: {
      method?: string;
      content: string;
    };
  }

  export interface SentMessageInfo {
    accepted: Array<string>;
    rejected: Array<string>;
    envelopeTime: number;
    messageTime: number;
    messageSize: number;
    response: string;
    envelope: {
      from: string;
      to: Array<string>;
    };
    messageId: string;
  }

  export interface TransporterOptions {
    host?: string;
    port?: number;
    secure?: boolean;
    auth?: {
      user: string;
      pass: string;
    };
    tls?: {
      rejectUnauthorized?: boolean;
    };
    pool?: boolean;
    maxConnections?: number;
    maxMessages?: number;
    rateDelta?: number;
    rateLimit?: number;
  }

  export interface TestAccount {
    user: string;
    pass: string;
    smtp: { host: string; port: number; secure: boolean };
    imap: { host: string; port: number; secure: boolean };
  }

  export interface MockTransportOptions {
    // Mock transport options
  }

  export class Transporter {
    constructor(options?: TransporterOptions);
    sendMail(mailOptions: MailOptions): Promise<SentMessageInfo>;
    sendMail(mailOptions: MailOptions, callback: (err: Error | null, info: SentMessageInfo) => void): void;
    verify(callback: (err: Error | null, success: boolean) => void): void;
    verify(): Promise<boolean>;
    close(): void;
    on(event: 'idle', listener: () => void): this;
    on(event: 'error', listener: (err: Error) => void): this;
  }

  export function createTransport(options: TransporterOptions | string): Transporter;
  export function createTestAccount(callback: (err: Error | null, account: TestAccount) => void): void;
  export function createTestAccount(): Promise<TestAccount>;
  export function getTestMessageUrl(info: SentMessageInfo): string;
}

export = nodemailer;
export as namespace nodemailer;
