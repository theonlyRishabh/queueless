import { Injectable, Logger } from '@nestjs/common';
import type { Prisma, QueueToken } from '@queueless/database';
import type {
  PublicJoinInfo,
  PublicJoinService,
  PublicTicketSummary,
  PublicTicketView,
  QueueStatusValue,
  TokenStatusValue,
} from '@queueless/shared';
import type { ContactInput, PublicJoinInput } from '@queueless/validation';
import { AppException } from '../common/app-exception';
import { AppConfigService } from '../core/config.service';
import { CryptoService } from '../core/crypto.service';
import { DatabaseService } from '../core/database.service';
import { MailerService, emailLayout } from '../notifications/mailer.service';
import { readOrgSettings } from '../organizations/org-settings';
import { QueueEngineService } from '../queue/queue-engine.service';
import { QueueViewService } from '../queue/queue-view.service';
import type { TokenRow } from '../queue/queue.types';
import { TokenService } from '../queue/token.service';

type PublicTokenLookup = Pick<
  QueueToken,
  'id' | 'organizationId' | 'queueId' | 'accessKeyHash' | 'status' | 'customerName' | 'serviceDate'
>;

function localTimeParts(now: Date, timeZone: string): { dayOfWeek: number; minutes: number } {
  try {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = dtf.formatToParts(now);
    const map: Record<string, string> = {};
    for (const p of parts) if (p.type !== 'literal') map[p.type] = p.value;
    const dayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    const hour = Number(map.hour) === 24 ? 0 : Number(map.hour);
    return { dayOfWeek: dayMap[map.weekday] ?? 0, minutes: hour * 60 + Number(map.minute) };
  } catch {
    const utc = now;
    return { dayOfWeek: utc.getUTCDay(), minutes: utc.getUTCHours() * 60 + utc.getUTCMinutes() };
  }
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

@Injectable()
export class PublicService {
  private readonly logger = new Logger('PublicService');

  constructor(
    private readonly db: DatabaseService,
    private readonly config: AppConfigService,
    private readonly crypto: CryptoService,
    private readonly view: QueueViewService,
    private readonly tokens: TokenService,
    private readonly engine: QueueEngineService,
    private readonly mailer: MailerService,
  ) {}

  // -------------------------------------------------------------------------
  // Join page
  // -------------------------------------------------------------------------

  async getJoinInfoByBranch(branchPublicId: string): Promise<PublicJoinInfo> {
    const now = new Date();
    const data = await this.db.withSystem(async (tx) => {
      const branch = await tx.branch.findUnique({
        where: { publicId: branchPublicId },
        include: {
          organization: true,
          operatingHours: { orderBy: { dayOfWeek: 'asc' } },
          services: {
            where: { deletedAt: null, isActive: true },
            include: { queue: true },
            orderBy: { createdAt: 'asc' },
          },
        },
      });
      if (
        !branch ||
        branch.deletedAt ||
        !branch.isActive ||
        !branch.organization ||
        branch.organization.deletedAt ||
        branch.organization.status !== 'ACTIVE'
      ) {
        throw new AppException('BRANCH_NOT_FOUND', 'This queue page is not available right now.', 404);
      }
      const services = branch.services.filter((s) => s.queue !== null);
      return { branch, org: branch.organization, services };
    });

    const { branch, org } = data;
    const { dayOfWeek, minutes } = localTimeParts(now, branch.timezone);
    const today = branch.operatingHours.find((h) => h.dayOfWeek === dayOfWeek) ?? null;
    const isOpenNow = Boolean(today && !today.isClosed && minutes >= toMinutes(today.openTime) && minutes < toMinutes(today.closeTime));
    const settings = readOrgSettings(org.settings);

    const services: PublicJoinService[] = [];
    for (const service of data.services) {
      const queue = service.queue;
      if (!queue) continue;
      let waitingCount = 0;
      let eta: PublicJoinService['eta'] = { minMinutes: 0, maxMinutes: 0, confidence: 'none' };
      try {
        const board = await this.view.getBoard(org.id, queue.id, now);
        waitingCount = board.snapshot.stats.waiting;
        eta = {
          minMinutes: board.newJoinerEta.minMinutes,
          maxMinutes: board.newJoinerEta.maxMinutes,
          confidence: board.newJoinerEta.confidence,
        };
      } catch (err) {
        this.logger.warn(`Failed to compute board for queue ${queue.id}: ${err instanceof Error ? err.message : String(err)}`);
      }
      services.push({
        serviceId: service.id,
        queuePublicId: queue.publicId,
        name: service.name,
        description: service.description,
        color: service.color,
        avgDurationMinutes: service.avgDurationMinutes,
        queueStatus: queue.status as QueueStatusValue,
        priorityEnabled: service.priorityEnabled,
        waitingCount,
        eta,
      });
    }

    return {
      organization: { name: org.name, logoUrl: org.logoUrl, brandColor: settings.brandColor, category: org.category },
      branch: {
        publicId: branch.publicId,
        name: branch.name,
        addressLine: branch.addressLine,
        city: branch.city,
        state: branch.state,
        postalCode: branch.postalCode,
        phone: branch.phone,
        timezone: branch.timezone,
        isOpenNow,
        todayHours: today ? { openTime: today.openTime, closeTime: today.closeTime, isClosed: today.isClosed } : null,
      },
      services,
      requirePhone: settings.requirePhone,
      allowGuestJoin: settings.allowGuestJoin,
    };
  }

  async getJoinInfoByQueue(queuePublicId: string): Promise<PublicJoinInfo> {
    const branchPublicId = await this.db.withSystem(async (tx) => {
      const queue = await tx.queue.findUnique({
        where: { publicId: queuePublicId },
        select: { branch: { select: { publicId: true } } },
      });
      if (!queue) throw new AppException('QUEUE_NOT_FOUND', 'This queue page is not available right now.', 404);
      return queue.branch.publicId;
    });
    return this.getJoinInfoByBranch(branchPublicId);
  }

  async joinQueue(
    queuePublicId: string,
    input: PublicJoinInput,
  ): Promise<{ publicId: string; tokenNumber: string; accessKey?: string; ticket?: PublicTicketView }> {
    const queue = await this.db.withSystem((tx) =>
      tx.queue.findUnique({ where: { publicId: queuePublicId }, select: { id: true, organizationId: true } }),
    );
    if (!queue) throw new AppException('QUEUE_NOT_FOUND', 'This queue is not available right now.', 404);

    const result = await this.tokens.createToken({
      organizationId: queue.organizationId,
      queueId: queue.id,
      branchScope: null,
      includeTicket: true,
      actor: { type: 'CUSTOMER', name: input.customerName.trim() },
      input: {
        customerName: input.customerName,
        customerPhone: input.customerPhone || null,
        customerEmail: input.customerEmail || null,
        source: 'QR',
        consent: input.consent,
        whatsappConsent: input.whatsappConsent,
        idempotencyKey: input.idempotencyKey ?? null,
      },
    });

    return {
      publicId: result.publicId,
      tokenNumber: result.tokenNumber,
      ...(result.accessKey ? { accessKey: result.accessKey } : {}),
      ...(result.ticket ? { ticket: result.ticket } : {}),
    };
  }

  // -------------------------------------------------------------------------
  // Tickets
  // -------------------------------------------------------------------------

  private async findTokenForAuth(publicId: string): Promise<PublicTokenLookup> {
    const token = await this.db.withSystem((tx) =>
      tx.queueToken.findUnique({
        where: { publicId },
        select: {
          id: true,
          organizationId: true,
          queueId: true,
          accessKeyHash: true,
          status: true,
          customerName: true,
          serviceDate: true,
        },
      }),
    );
    if (!token) throw new AppException('TICKET_NOT_FOUND', 'Ticket not found.', 404);
    return token;
  }

  async getTicket(publicId: string, credentials: { key?: string | null; k?: string | null }): Promise<PublicTicketView> {
    const token = await this.db.withSystem((tx) =>
      tx.queueToken.findUnique({
        where: { publicId },
        select: {
          id: true,
          organizationId: true,
          queueId: true,
          accessKeyHash: true,
          status: true,
          customerName: true,
          serviceDate: true,
        },
      }),
    );
    if (!token) throw new AppException('TICKET_NOT_FOUND', 'Ticket not found.', 404);
    if (credentials.key) {
      if (!this.crypto.safeEqual(this.crypto.sha256(credentials.key), token.accessKeyHash)) {
        throw new AppException('TICKET_ACCESS_DENIED', 'This ticket link is invalid or has expired.', 403);
      }
    } else if (credentials.k) {
      if (!this.crypto.verifyTicketViewToken(publicId, credentials.k)) {
        throw new AppException('TICKET_ACCESS_DENIED', 'This ticket link is invalid or has expired.', 403);
      }
    } else {
      throw new AppException('TICKET_ACCESS_DENIED', 'This ticket link is invalid or has expired.', 403);
    }
    return this.buildTicketView(token);
  }

  private async buildTicketView(token: PublicTokenLookup): Promise<PublicTicketView> {
    const now = new Date();
    return this.db.withTenant(token.organizationId, async (tx) => {
      const ctx = await this.view.loadQueueContext(tx, token.organizationId, token.queueId);
      const row = await tx.queueToken.findFirst({
        where: { id: token.id, organizationId: token.organizationId },
        include: { counter: { select: { name: true } } },
      });
      if (!row) throw new AppException('TICKET_NOT_FOUND', 'Ticket not found.', 404);
      const board = await this.view.computeBoard(tx, ctx, row.serviceDate, now);
      return this.view.buildTicketViewFromBoard(ctx, board, row as TokenRow, { canCancel: true });
    });
  }

  async cancelTicket(
    publicId: string,
    input: { key?: string; k?: string | null; reason?: string },
  ): Promise<{ ok: true; ticket: PublicTicketView }> {
    const token = await this.db.withSystem((tx) =>
      tx.queueToken.findUnique({
        where: { publicId },
        select: {
          id: true,
          organizationId: true,
          queueId: true,
          accessKeyHash: true,
          status: true,
          customerName: true,
          serviceDate: true,
        },
      }),
    );
    if (!token) throw new AppException('TICKET_NOT_FOUND', 'Ticket not found.', 404);
    if (input.key) {
      if (!this.crypto.safeEqual(this.crypto.sha256(input.key), token.accessKeyHash)) {
        throw new AppException('TICKET_ACCESS_DENIED', 'This ticket link is invalid or has expired.', 403);
      }
    } else if (input.k) {
      if (!this.crypto.verifyTicketViewToken(publicId, input.k)) {
        throw new AppException('TICKET_ACCESS_DENIED', 'This ticket link is invalid or has expired.', 403);
      }
    } else {
      throw new AppException('TICKET_ACCESS_DENIED', 'This ticket link is invalid or has expired.', 403);
    }
    if (token.status !== 'WAITING' && token.status !== 'CALLED') {
      throw new AppException('TOKEN_NOT_CANCELLABLE', 'This ticket can no longer be cancelled.', 409, { status: token.status });
    }

    await this.engine.cancelToken(
      token.organizationId,
      token.id,
      { reason: input.reason?.trim() || 'Cancelled by customer' },
      { type: 'CUSTOMER', name: token.customerName },
      null,
      { byCustomer: true },
    );

    const ticket = await this.buildTicketView(token);
    return { ok: true as const, ticket };
  }

  async lookupTickets(tickets: Array<{ publicId: string; key: string }>): Promise<PublicTicketSummary[]> {
    if (tickets.length === 0) return [];
    const publicIds = Array.from(new Set(tickets.map((t) => t.publicId)));
    const rows = await this.db.withSystem((tx) =>
      tx.queueToken.findMany({
        where: { publicId: { in: publicIds } },
        include: {
          queue: { include: { service: { select: { name: true } } } },
          branch: { select: { name: true } },
          organization: { select: { name: true, settings: true, deletedAt: true } },
        },
      }),
    );
    const byPublicId = new Map(rows.map((r) => [r.publicId, r]));
    const summaries: PublicTicketSummary[] = [];
    for (const entry of tickets) {
      const row = byPublicId.get(entry.publicId);
      if (!row || row.organization.deletedAt) continue;
      if (!this.crypto.safeEqual(this.crypto.sha256(entry.key), row.accessKeyHash)) continue;
      const settings = readOrgSettings(row.organization.settings);
      const canCancel = row.status === 'WAITING' || row.status === 'CALLED';
      summaries.push({
        publicId: row.publicId,
        tokenNumber: row.tokenNumber,
        status: row.status as TokenStatusValue,
        customerName: row.customerName,
        serviceName: row.queue?.service?.name ?? row.queue?.name ?? '',
        branchName: row.branch.name,
        organizationName: row.organization.name,
        brandColor: settings.brandColor,
        joinedAt: row.joinedAt.toISOString(),
        serviceDate: row.serviceDate.toISOString().slice(0, 10),
        canCancel,
      });
    }
    return summaries;
  }

  // -------------------------------------------------------------------------
  // Contact / sales
  // -------------------------------------------------------------------------

  async submitContact(input: ContactInput): Promise<{ ok: true }> {
    const lines = [
      `Name: ${input.name}`,
      `Email: ${input.email}`,
      `Phone: ${input.phone || '-'}`,
      `Business: ${input.businessName || '-'}`,
      `Source: ${input.source}`,
      '',
      input.message,
    ];
    try {
      await this.mailer.send({
        to: this.config.email.from,
        subject: `[${input.source}] New enquiry from ${input.name}`,
        text: lines.join('\n'),
        html: emailLayout({
          title: `New ${input.source.toLowerCase()} enquiry`,
          intro: lines.join('\n'),
          footnote: 'Reply directly to the sender to follow up.',
        }),
        tag: 'contact',
      });
    } catch (err) {
      this.logger.error('Failed to send contact email', err instanceof Error ? err.message : String(err));
    }
    await this.db
      .withSystem((tx) =>
        tx.auditLog.create({
          data: {
            organizationId: null,
            actorUserId: null,
            actorType: 'CUSTOMER',
            actorName: input.name,
            action: 'contact.submitted',
            entityType: 'contact',
            entityId: null,
            metadata: {
              email: input.email,
              phone: input.phone || null,
              businessName: input.businessName || null,
              source: input.source,
              message: input.message.slice(0, 1000),
            } as Prisma.InputJsonValue,
          },
        }),
      )
      .catch(() => undefined);
    return { ok: true as const };
  }
}
