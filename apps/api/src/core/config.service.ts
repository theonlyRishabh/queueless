import { Injectable } from '@nestjs/common';

function bool(value: string | undefined, fallback = false): boolean {
  if (value === undefined || value === '') return fallback;
  return value === 'true' || value === '1';
}

function num(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function list(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

@Injectable()
export class AppConfigService {
  readonly nodeEnv = process.env.NODE_ENV ?? 'development';
  readonly isProduction = this.nodeEnv === 'production';
  readonly isTest = this.nodeEnv === 'test';
  readonly port = num(process.env.API_PORT ?? process.env.PORT, 4000);
  readonly apiUrl = process.env.API_URL ?? process.env.RENDER_EXTERNAL_URL ?? `http://localhost:${this.port}`;
  readonly webAppUrl = (process.env.WEB_APP_URL ?? process.env.NOTIFICATION_LINK_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
  readonly corsOrigins = list(process.env.CORS_ORIGINS).length ? list(process.env.CORS_ORIGINS) : [this.webAppUrl];

  readonly databaseUrl = process.env.DATABASE_URL ?? '';
  readonly jwtSecret = process.env.JWT_SECRET ?? '';
  readonly sessionSecret = process.env.SESSION_SECRET ?? process.env.JWT_SECRET ?? '';
  readonly accessTokenTtlSeconds = num(process.env.ACCESS_TOKEN_TTL_SECONDS, 900);
  readonly refreshTokenTtlDays = num(process.env.REFRESH_TOKEN_TTL_DAYS, 30);
  readonly cookieDomain = process.env.COOKIE_DOMAIN || undefined;
  readonly cookieSecure = bool(process.env.COOKIE_SECURE, this.isProduction);

  readonly notificationLinkBaseUrl = (process.env.NOTIFICATION_LINK_BASE_URL ?? this.webAppUrl).replace(/\/$/, '');
  readonly outboxPollIntervalMs = Math.max(50, num(process.env.OUTBOX_POLL_INTERVAL_MS, 750));
  readonly redisUrl = process.env.REDIS_URL || null;

  readonly email: {
    apiKey: string | null;
    from: string;
    smtp: {
      host: string | null;
      port: number;
      user: string | null;
      pass: string | null;
      secure: boolean;
    };
  } = {
    apiKey: process.env.EMAIL_PROVIDER_API_KEY || null,
    from: process.env.EMAIL_FROM || 'QueueLess <no-reply@queueless.app>',
    smtp: {
      host: process.env.SMTP_HOST || null,
      port: num(process.env.SMTP_PORT, 587),
      user: process.env.SMTP_USER || null,
      pass: process.env.SMTP_PASS || null,
      secure: bool(process.env.SMTP_SECURE, false),
    },
  };
  readonly whatsapp = {
    accessToken: process.env.WHATSAPP_ACCESS_TOKEN || null,
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || null,
    templateLang: process.env.WHATSAPP_TEMPLATE_LANG || 'en',
  };
  readonly sms = {
    apiKey: process.env.SMS_PROVIDER_API_KEY || null,
    url: process.env.SMS_PROVIDER_URL || null,
    senderId: process.env.SMS_SENDER_ID || 'QLESS',
  };
  readonly razorpay = {
    keyId: process.env.RAZORPAY_KEY_ID || null,
    keySecret: process.env.RAZORPAY_KEY_SECRET || null,
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || null,
  };
  readonly paymentsTestMode =
    bool(process.env.PAYMENTS_TEST_MODE, true) || !process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET;

  validate(): void {
    if (!this.databaseUrl) {
      throw new Error('DATABASE_URL is not configured');
    }
    if (this.isProduction) {
      if (!process.env.JWT_SECRET || this.jwtSecret.length < 32) {
        throw new Error('JWT_SECRET must be set to a strong secret (32+ characters) in production');
      }
      if (!process.env.SESSION_SECRET || this.sessionSecret.length < 32) {
        throw new Error('SESSION_SECRET must be set to a strong secret (32+ characters) in production');
      }
    }
    if (!this.jwtSecret) {
      throw new Error('JWT_SECRET is not configured');
    }
    if (!this.sessionSecret) {
      throw new Error('SESSION_SECRET is not configured');
    }
  }
}
