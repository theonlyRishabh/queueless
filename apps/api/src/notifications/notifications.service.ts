import { Injectable, Logger } from '@nestjs/common';
import type { NotificationDelivery, Organization, Prisma, Tx } from '@queueless/database';
import {
  CUSTOMER_CHANNELS,
  DEFAULT_NOTIFICATION_PREFERENCES,
  DEFAULT_NOTIFICATION_TEMPLATES,
  renderTemplate,
  type CustomerChannel,
  type NotificationDeliveryDto,
  type NotificationDto,
  type NotificationEventKey,
  type NotificationNewPayload,
  type NotificationPrefsDto,
  type Paginated,
} from '@queueless/shared';
import { AppException } from '../common/app-exception';
import { AppConfigService } from '../core/config.service';
import { CryptoService } from '../core/crypto.service';
import { DatabaseService } from '../core/database.service';
import { RealtimeService } from '../realtime/realtime.service';
import { MailerService, emailLayout } from './mailer.service';

export interface NotifyUserInput {
  organizationId: string;
  userId: string;
  title: string;
  body: string;
  type: string;
  link?: string | null;
}

export interface EnqueueTokenEventParams {
  organizationId: string;
  org: Organization;
  eventKey: NotificationEventKey;
  token: {
    id: string;
    publicId: string;
    customerName: string;
    customerPhone: string | null;
    customerEmail: string | null;
  };
  vars?: Record<string, string | number | null | undefined>;
  idempotencySuffix?: string;
}

type ChannelPrefs = Record<string, CustomerChannel[]>;

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger('NotificationsService');

  constructor(
    private readonly db: DatabaseService,
    private readonly config: AppConfigService,
    private readonly crypto: CryptoService,
    private readonly mailer: MailerService,
    private readonly realtime: RealtimeService,
  ) {}

  // -------------------------------------------------------------------------
  // Preferences & templates
  // -------------------------------------------------------------------------

  prefsFor(org: Pick<Organization, 'settings'>): ChannelPrefs {
    const raw = ((org.settings ?? {}) as Record<string, unknown>).notifications as Record<string, unknown> | undefined;
    const prefs: ChannelPrefs = { ...DEFAULT_NOTIFICATION_PREFERENCES };
    if (raw && typeof raw === 'object') {
      for (const key of Object.keys(DEFAULT_NOTIFICATION_PREFERENCES)) {
        const value = raw[key];
        if (Array.isArray(value)) {
          prefs[key] = value.filter((v): v is CustomerChannel => typeof v === 'string' && (CUSTOMER_CHANNELS as readonly string[]).includes(v));
        }
      }
    }
    return prefs;
  }

  channelStatus(): Array<{ channel: string; configured: boolean; mode: 'live' | 'test' }> {
    const emailLive = Boolean(this.config.email.apiKey);
    const whatsappLive = Boolean(this.config.whatsapp.accessToken && this.config.whatsapp.phoneNumberId);
    const smsLive = Boolean(this.config.sms.url && this.config.sms.apiKey);
    return [
      { channel: 'EMAIL', configured: emailLive, mode: emailLive ? 'live' : 'test' },
      { channel: 'WHATSAPP', configured: whatsappLive, mode: whatsappLive ? 'live' : 'test' },
      { channel: 'SMS', configured: smsLive, mode: smsLive ? 'live' : 'test' },
    ];
  }

  async getPrefsAndTemplates(organizationId: string, org: Organization): Promise<NotificationPrefsDto> {
    const templates = await this.db.withTenant(organizationId, (tx) =>
      tx.notificationTemplate.findMany({ where: { organizationId }, orderBy: [{ key: 'asc' }, { channel: 'asc' }] }),
    );
    return {
      prefs: this.prefsFor(org),
      templates: templates.map((t) => ({
        id: t.id,
        key: t.key,
        channel: t.channel as NotificationTemplateDtoChannel,
        subject: t.subject,
        body: t.body,
        providerTemplateName: t.providerTemplateName,
        isActive: t.isActive,
      })),
      channels: this.channelStatus(),
    };
  }

  // -------------------------------------------------------------------------
  // In-app notifications
  // -------------------------------------------------------------------------

  async notifyUser(input: NotifyUserInput): Promise<NotificationDto> {
    const notification = await this.db.withSystem((tx) =>
      tx.notification.create({
        data: {
          organizationId: input.organizationId,
          userId: input.userId,
          title: input.title,
          body: input.body,
          type: input.type,
          link: input.link ?? null,
        },
      }),
    );
    const payload: NotificationNewPayload = {
      eventId: notification.id,
      notification: {
        id: notification.id,
        title: notification.title,
        body: notification.body,
        type: notification.type,
        link: notification.link,
        createdAt: notification.createdAt.toISOString(),
      },
    };
    this.realtime.emitNotification(input.userId, payload);
    return this.toNotificationDto(notification);
  }

  private toNotificationDto(n: {
    id: string;
    title: string;
    body: string;
    type: string;
    link: string | null;
    readAt: Date | null;
    createdAt: Date;
  }): NotificationDto {
    return {
      id: n.id,
      title: n.title,
      body: n.body,
      type: n.type,
      link: n.link,
      readAt: n.readAt ? n.readAt.toISOString() : null,
      createdAt: n.createdAt.toISOString(),
    };
  }

  async listForUser(
    userId: string,
    organizationId: string | null,
    query: { page: number; pageSize: number; unreadOnly?: boolean },
  ): Promise<Paginated<NotificationDto>> {
    const where: Prisma.NotificationWhereInput = {
      userId,
      ...(organizationId ? { organizationId } : {}),
      ...(query.unreadOnly ? { readAt: null } : {}),
    };
    const [total, rows] = await this.db.withSystem((tx) =>
      Promise.all([
        tx.notification.count({ where }),
        tx.notification.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]),
    );
    return {
      items: rows.map((n) => this.toNotificationDto(n)),
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
  }

  async unreadCount(userId: string, organizationId: string | null): Promise<number> {
    return this.db.withSystem((tx) =>
      tx.notification.count({
        where: { userId, readAt: null, ...(organizationId ? { organizationId } : {}) },
      }),
    );
  }

  async markRead(userId: string, notificationId: string): Promise<{ ok: true }> {
    const updated = await this.db.withSystem((tx) =>
      tx.notification.updateMany({
        where: { id: notificationId, userId, readAt: null },
        data: { readAt: new Date() },
      }),
    );
    if (updated.count === 0) {
      const exists = await this.db.withSystem((tx) =>
        tx.notification.findFirst({ where: { id: notificationId, userId }, select: { id: true } }),
      );
      if (!exists) throw new AppException('NOTIFICATION_NOT_FOUND', 'Notification not found.', 404);
    }
    return { ok: true };
  }

  async markAllRead(userId: string, organizationId: string | null): Promise<{ ok: true; updated: number }> {
    const result = await this.db.withSystem((tx) =>
      tx.notification.updateMany({
        where: { userId, readAt: null, ...(organizationId ? { organizationId } : {}) },
        data: { readAt: new Date() },
      }),
    );
    return { ok: true, updated: result.count };
  }

  // -------------------------------------------------------------------------
  // Customer notification deliveries (enqueued inside outbox processing)
  // -------------------------------------------------------------------------

  ticketLink(publicId: string): string {
    const token = this.crypto.ticketViewToken(publicId);
    return `${this.config.notificationLinkBaseUrl}/ticket/${publicId}?k=${token}`;
  }

  /**
   * Enqueue customer notifications for a token event based on organization preferences.
   * Idempotent: unique idempotency keys prevent duplicate deliveries.
   */
  async enqueueTokenEvent(tx: Tx, params: EnqueueTokenEventParams): Promise<number> {
    const { organizationId, org, eventKey, token } = params;
    const prefs = this.prefsFor(org);
    const channels = (prefs[eventKey] ?? []).filter((c): c is CustomerChannel => (CUSTOMER_CHANNELS as readonly string[]).includes(c));
    if (channels.length === 0) return 0;

    const templates = await tx.notificationTemplate.findMany({ where: { organizationId, key: eventKey } });
    const byChannel = new Map(templates.map((t) => [t.channel as string, t]));

    const vars: Record<string, string | number | null | undefined> = {
      organizationName: org.name,
      customerName: token.customerName,
      tokenNumber: '',
      counterName: 'the counter',
      peopleAhead: 0,
      etaRange: '',
      ticketUrl: this.ticketLink(token.publicId),
      ...(params.vars ?? {}),
    };

    const rows: Prisma.NotificationDeliveryCreateManyInput[] = [];
    for (const channel of channels) {
      const recipient = channel === 'EMAIL' ? token.customerEmail : token.customerPhone;
      if (!recipient) continue;
      const row = byChannel.get(channel);
      if (row && !row.isActive) continue;
      const fallback = DEFAULT_NOTIFICATION_TEMPLATES.find((t) => t.key === eventKey && t.channel === channel);
      const bodyTemplate = row?.body ?? fallback?.body;
      if (!bodyTemplate) continue;
      const subjectTemplate = row?.subject ?? fallback?.subject ?? null;
      const body = renderTemplate(bodyTemplate, vars);
      const subject = subjectTemplate ? renderTemplate(subjectTemplate, vars) : null;
      rows.push({
        organizationId,
        tokenId: token.id,
        eventKey,
        channel,
        recipient,
        subject,
        body,
        providerTemplateName: row?.providerTemplateName ?? fallback?.providerTemplateName ?? null,
        status: 'PENDING',
        idempotencyKey: `${token.id}:${eventKey}:${channel}${params.idempotencySuffix ? `:${params.idempotencySuffix}` : ''}`,
      });
    }
    if (rows.length === 0) return 0;
    const result = await tx.notificationDelivery.createMany({ data: rows, skipDuplicates: true });
    return result.count;
  }

  // -------------------------------------------------------------------------
  // Delivery worker
  // -------------------------------------------------------------------------

  async processPendingDeliveries(limit = 20): Promise<number> {
    const claimed = await this.db.withSystem((tx) =>
      tx.$queryRaw<Array<{ id: string }>>`
        UPDATE notification_deliveries
        SET status = 'PROCESSING', attempts = attempts + 1, updated_at = now()
        WHERE id IN (
          SELECT id FROM notification_deliveries
          WHERE status = 'PENDING' AND scheduled_at <= now()
          ORDER BY scheduled_at ASC
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
        )
        RETURNING id
      `,
    );
    let processed = 0;
    for (const row of claimed) {
      const delivery = await this.db.withSystem((tx) => tx.notificationDelivery.findUnique({ where: { id: row.id } }));
      if (!delivery || delivery.status !== 'PROCESSING') continue;
      processed += 1;
      try {
        const outcome = await this.sendViaProvider(delivery);
        await this.db.withSystem((tx) =>
          tx.notificationDelivery.update({
            where: { id: delivery.id },
            data: {
              status: outcome.status,
              providerMessageId: outcome.providerMessageId,
              sentAt: new Date(),
              error: null,
            },
          }),
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const exhausted = delivery.attempts >= delivery.maxAttempts;
        await this.db.withSystem((tx) =>
          tx.notificationDelivery.update({
            where: { id: delivery.id },
            data: exhausted
              ? { status: 'FAILED', error: message.slice(0, 500) }
              : {
                  status: 'PENDING',
                  error: message.slice(0, 500),
                  scheduledAt: new Date(Date.now() + Math.min(60, Math.max(1, delivery.attempts) * 5) * 1000),
                },
          }),
        );
      }
    }
    return processed;
  }

  private async sendViaProvider(
    delivery: NotificationDelivery,
  ): Promise<{ status: 'SENT' | 'SIMULATED'; providerMessageId: string | null }> {
    switch (delivery.channel) {
      case 'EMAIL': {
        const subject = delivery.subject || 'Update from QueueLess';
        const result = await this.mailer.send({
          to: delivery.recipient,
          subject,
          text: delivery.body,
          html: emailLayout({ title: subject, intro: delivery.body }),
          tag: `token_${delivery.eventKey.toLowerCase()}`,
        });
        if (result.id === 'failed') throw new Error('Email provider rejected the message');
        return { status: result.simulated ? 'SIMULATED' : 'SENT', providerMessageId: result.id };
      }
      case 'WHATSAPP': {
        const { accessToken, phoneNumberId } = this.config.whatsapp;
        if (!accessToken || !phoneNumberId) {
          const id = `sim_wa_${this.crypto.randomId(10)}`;
          this.logger.log(`[whatsapp:simulated] to=${delivery.recipient} event=${delivery.eventKey}`);
          return { status: 'SIMULATED', providerMessageId: id };
        }
        const to = this.whatsappNumber(delivery.recipient);
        const res = await fetch(`https://graph.facebook.com/v20.0/${phoneNumberId}/messages`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { body: delivery.body } }),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new Error(`WhatsApp provider responded ${res.status}: ${text.slice(0, 200)}`);
        }
        const json = (await res.json().catch(() => ({}))) as { messages?: Array<{ id?: string }> };
        return { status: 'SENT', providerMessageId: json.messages?.[0]?.id ?? null };
      }
      case 'SMS': {
        const { url, apiKey, senderId } = this.config.sms;
        if (!url || !apiKey) {
          const id = `sim_sms_${this.crypto.randomId(10)}`;
          this.logger.log(`[sms:simulated] to=${delivery.recipient} event=${delivery.eventKey}`);
          return { status: 'SIMULATED', providerMessageId: id };
        }
        const res = await fetch(url, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ to: delivery.recipient, sender: senderId, message: delivery.body }),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new Error(`SMS provider responded ${res.status}: ${text.slice(0, 200)}`);
        }
        const json = (await res.json().catch(() => ({}))) as { id?: string; messageId?: string };
        return { status: 'SENT', providerMessageId: json.id ?? json.messageId ?? null };
      }
      default:
        throw new Error(`Unsupported delivery channel: ${delivery.channel}`);
    }
  }

  private whatsappNumber(recipient: string): string {
    const digits = recipient.replace(/[^\d]/g, '');
    if (recipient.startsWith('+')) return digits;
    if (digits.length === 10) return `91${digits}`;
    return digits;
  }

  async listDeliveries(
    organizationId: string,
    query: { page: number; pageSize: number; status?: string },
  ): Promise<Paginated<NotificationDeliveryDto>> {
    return this.db.withTenant(organizationId, async (tx) => {
      const where: Prisma.NotificationDeliveryWhereInput = {
        organizationId,
        ...(query.status ? { status: query.status as NotificationDeliveryDto['status'] } : {}),
      };
      const [total, rows] = await Promise.all([
        tx.notificationDelivery.count({ where }),
        tx.notificationDelivery.findMany({
          where,
          include: { token: { select: { tokenNumber: true } } },
          orderBy: { createdAt: 'desc' },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);
      return {
        items: rows.map((d) => ({
          id: d.id,
          tokenId: d.tokenId,
          tokenNumber: d.token?.tokenNumber ?? null,
          eventKey: d.eventKey,
          channel: d.channel as NotificationDeliveryDto['channel'],
          recipient: d.recipient,
          subject: d.subject,
          status: d.status as NotificationDeliveryDto['status'],
          attempts: d.attempts,
          error: d.error,
          sentAt: d.sentAt ? d.sentAt.toISOString() : null,
          createdAt: d.createdAt.toISOString(),
        })),
        total,
        page: query.page,
        pageSize: query.pageSize,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      };
    });
  }
}

type NotificationTemplateDtoChannel = 'EMAIL' | 'SMS' | 'WHATSAPP' | 'IN_APP';
