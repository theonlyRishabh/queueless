import { Injectable } from '@nestjs/common';
import { Prisma, type Tx } from '@queueless/database';
import {
  formatTokenNumber,
  normalizePhone,
  serviceDateValue,
  type PublicTicketView,
  type StaffQueueSnapshot,
  type StaffQueueToken,
} from '@queueless/shared';
import { AppException } from '../common/app-exception';
import { CryptoService } from '../core/crypto.service';
import { DatabaseService } from '../core/database.service';
import { OutboxService } from '../core/outbox.service';
import { PlanLimitsService } from '../organizations/plan-limits.service';
import { QueueViewService } from './queue-view.service';
import type { TokenRow } from './queue.types';

export interface CreateTokenInput {
  customerName: string;
  customerPhone?: string | null;
  customerEmail?: string | null;
  priority?: boolean;
  priorityReason?: string | null;
  notes?: string | null;
  source: 'QR' | 'WALK_IN' | 'APPOINTMENT';
  sendNotification?: boolean;
  appointmentId?: string | null;
  idempotencyKey?: string | null;
  consent?: boolean;
  whatsappConsent?: boolean;
  isDemo?: boolean;
  requirePhone?: boolean;
}

export interface CreateTokenParams {
  organizationId: string;
  queueId: string;
  input: CreateTokenInput;
  actor: { type: 'USER' | 'CUSTOMER' | 'SYSTEM'; id?: string | null; name?: string | null; membershipId?: string | null };
  branchScope?: string[] | null;
  includeTicket?: boolean;
}

export interface CreateTokenResult {
  organizationId: string;
  queueId: string;
  branchId: string;
  tokenId: string;
  publicId: string;
  tokenNumber: string;
  token: StaffQueueToken;
  snapshot: StaffQueueSnapshot;
  accessKey?: string;
  ticket?: PublicTicketView;
  replay: boolean;
}

@Injectable()
export class TokenService {
  constructor(
    private readonly db: DatabaseService,
    private readonly crypto: CryptoService,
    private readonly outbox: OutboxService,
    private readonly view: QueueViewService,
    private readonly planLimits: PlanLimitsService,
  ) {}

  /**
   * Create a new token in a queue. Serialized per queue by locking the queue row,
   * so daily sequence allocation and duplicate checks are race-free.
   */
  async createToken(params: CreateTokenParams): Promise<CreateTokenResult> {
    const { organizationId, queueId, input } = params;
    const now = new Date();

    const result = await this.db.withTenant(organizationId, async (tx): Promise<CreateTokenResult> => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM queues WHERE id = ${queueId}::uuid AND organization_id = ${organizationId}::uuid FOR UPDATE
      `;
      if (!locked.length) throw new AppException('QUEUE_NOT_FOUND', 'Queue not found.', 404);

      const ctx = await this.view.loadQueueContext(tx, organizationId, queueId);
      if (ctx.org.deletedAt || ctx.org.status !== 'ACTIVE') {
        throw new AppException('QUEUE_NOT_FOUND', 'This queue is no longer available.', 404);
      }
      if (ctx.branch.deletedAt || !ctx.branch.isActive) {
        throw new AppException('QUEUE_NOT_FOUND', 'This queue is no longer available.', 404);
      }
      if (ctx.service.deletedAt || !ctx.service.isActive) {
        throw new AppException('SERVICE_UNAVAILABLE', 'This service is not currently accepting tokens.', 409);
      }
      if (params.branchScope !== null && params.branchScope !== undefined && !params.branchScope.includes(ctx.branch.id)) {
        throw new AppException('BRANCH_ACCESS_DENIED', 'You do not have access to this branch.', 403);
      }
      if (ctx.queue.status !== 'OPEN') {
        const paused = ctx.queue.status === 'PAUSED';
        throw new AppException(
          'QUEUE_NOT_OPEN',
          paused ? 'This queue is temporarily paused. Please try again shortly.' : 'This queue is currently closed.',
          409,
          { queueStatus: ctx.queue.status },
        );
      }

      // ---- Input normalisation ----
      const rawPhone = input.customerPhone?.trim() || null;
      const phone = rawPhone ? normalizePhone(rawPhone) : null;
      if (rawPhone && !phone) {
        throw new AppException('VALIDATION_ERROR', 'Enter a valid phone number.', 400, {
          issues: [{ path: 'customerPhone', message: 'Enter a valid phone number.' }],
        });
      }
      const email = input.customerEmail?.trim().toLowerCase() || null;
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new AppException('VALIDATION_ERROR', 'Enter a valid email address.', 400, {
          issues: [{ path: 'customerEmail', message: 'Enter a valid email address.' }],
        });
      }
      const name = input.customerName.trim();
      const settings = this.view.settings(ctx.org);
      const requirePhone = input.requirePhone ?? settings.requirePhone;
      if (requirePhone && !phone) {
        throw new AppException('PHONE_REQUIRED', 'Please enter your mobile number to join this queue.', 400);
      }
      if (settings.allowGuestJoin === false && !phone && !email) {
        throw new AppException('CONTACT_REQUIRED', 'Please provide a mobile number or email address to join this queue.', 400);
      }

      // ---- Entitlements ----
      await this.planLimits.assertCanCreateToken(tx, ctx.org);
      const serviceDate = serviceDateValue(now, ctx.timezone);
      const serviceDateStr = serviceDate.toISOString().slice(0, 10);
      if (ctx.service.maxDailyTokens !== null) {
        const counter = await tx.dailyTokenCounter.findUnique({
          where: { queueId_serviceDate: { queueId, serviceDate } },
          select: { lastSequence: true },
        });
        if ((counter?.lastSequence ?? 0) >= ctx.service.maxDailyTokens) {
          throw new AppException(
            'DAILY_LIMIT_REACHED',
            `${ctx.service.name} has reached its daily token limit. Please try again tomorrow.`,
            409,
          );
        }
      }

      // ---- Idempotency (public retries, walk-in / API retries) ----
      // Must run before the duplicate-phone check: a retried request with the same
      // idempotency key should replay the original token, not be rejected as a duplicate.
      const scope = `token:${queueId}`;
      if (input.idempotencyKey) {
        const inserted = await tx.$queryRaw<Array<{ id: string }>>`
          INSERT INTO idempotency_keys (id, organization_id, scope, key, ref_public_id)
          VALUES (gen_random_uuid(), ${organizationId}::uuid, ${scope}, ${input.idempotencyKey}, NULL)
          ON CONFLICT (scope, key) DO NOTHING
          RETURNING id
        `;
        if (!inserted.length) {
          const record = await tx.idempotencyKey.findUnique({
            where: { scope_key: { scope, key: input.idempotencyKey } },
            select: { refPublicId: true },
          });
          const existing = record?.refPublicId
            ? await tx.queueToken.findUnique({
                where: { publicId: record.refPublicId },
                include: { counter: { select: { name: true } } },
              })
            : null;
          if (existing && existing.organizationId === organizationId) {
            const board = await this.view.computeBoard(tx, ctx, serviceDateValue(now, ctx.timezone), now);
            const dto = board.tokensById.get(existing.id) ?? this.view.mapToken(existing as TokenRow, now, { position: null, eta: null });
            return {
              organizationId,
              queueId: existing.queueId,
              branchId: existing.branchId,
              tokenId: existing.id,
              publicId: existing.publicId,
              tokenNumber: existing.tokenNumber,
              token: dto,
              snapshot: board.snapshot,
              replay: true,
            };
          }
          throw new AppException('ALREADY_IN_QUEUE', 'This request was already submitted. You already have a token in this queue.', 409);
        }
      }

      // ---- Duplicate active phone ----
      if (phone) {
        const dup = await tx.queueToken.findFirst({
          where: { queueId, customerPhone: phone, status: { in: ['WAITING', 'CALLED', 'SERVING'] } },
          select: { tokenNumber: true },
        });
        if (dup) {
          throw new AppException(
            'ALREADY_IN_QUEUE',
            `You already have an active token (${dup.tokenNumber}) in this queue.`,
            409,
            { tokenNumber: dup.tokenNumber },
          );
        }
      }

      // ---- Estimated wait at join (computed before this token joins) ----
      const preBoard = await this.view.computeBoard(tx, ctx, serviceDate, now);
      const estimatedWaitAtJoin = Math.round((preBoard.newJoinerEta.minMinutes + preBoard.newJoinerEta.maxMinutes) / 2);

      // ---- Daily sequence (atomic upsert on the daily counter) ----
      const counterRows = await tx.$queryRaw<Array<{ last_sequence: number }>>`
        INSERT INTO daily_token_counters (id, organization_id, branch_id, queue_id, service_date, last_sequence, updated_at)
        VALUES (gen_random_uuid(), ${organizationId}::uuid, ${ctx.branch.id}::uuid, ${queueId}::uuid, ${serviceDateStr}::date, 1, now())
        ON CONFLICT (queue_id, service_date)
        DO UPDATE SET last_sequence = daily_token_counters.last_sequence + 1, updated_at = now()
        RETURNING last_sequence
      `;
      const sequence = counterRows[0]!.last_sequence;
      const tokenNumber = formatTokenNumber(ctx.service.prefix || ctx.queue.prefix, sequence);

      // ---- Public id & access key ----
      let publicId = '';
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const candidate = this.crypto.randomId(12);
        const exists = await tx.queueToken.findUnique({ where: { publicId: candidate }, select: { id: true } });
        if (!exists) {
          publicId = candidate;
          break;
        }
      }
      if (!publicId) publicId = this.crypto.randomId(20);
      const accessKey = this.crypto.randomToken(24);
      const accessKeyHash = this.crypto.sha256(accessKey);

      // ---- Customer profile & consent ----
      let customerProfileId: string | null = null;
      if (phone) {
        const profile = await tx.customerProfile.upsert({
          where: { organizationId_phone: { organizationId, phone } },
          create: { organizationId, name, phone, email, totalVisits: 1, lastVisitAt: now },
          update: { name, ...(email ? { email } : {}), totalVisits: { increment: 1 }, lastVisitAt: now },
        });
        customerProfileId = profile.id;
        if (input.source === 'QR' && input.consent !== undefined) {
          await tx.customerConsent.create({
            data: {
              organizationId,
              customerProfileId: profile.id,
              customerPhone: phone,
              channel: input.whatsappConsent ? 'WHATSAPP' : 'SMS',
              purpose: 'QUEUE_UPDATES',
              granted: Boolean(input.consent),
              source: input.source,
            },
          });
        }
      }

      // ---- Create the token ----
      const priorityFlag = Boolean(input.priority);
      let token: TokenRow;
      try {
        token = await tx.queueToken.create({
          data: {
            organizationId,
            branchId: ctx.branch.id,
            queueId,
            serviceId: ctx.service.id,
            serviceDate,
            sequence,
            tokenNumber,
            publicId,
            accessKeyHash,
            customerName: name,
            customerPhone: phone,
            customerEmail: email,
            customerProfileId,
            notes: input.notes?.trim() || null,
            priority: priorityFlag ? 1 : 0,
            priorityReason: priorityFlag ? input.priorityReason?.trim() || 'Priority' : null,
            status: 'WAITING',
            source: input.source,
            isDemo: Boolean(input.isDemo),
            joinedAt: now,
            estimatedWaitAtJoin,
            appointmentId: input.appointmentId ?? null,
            idempotencyKey: input.idempotencyKey ?? null,
            createdById: params.actor.type === 'USER' ? params.actor.id ?? null : null,
          },
          include: { counter: { select: { name: true } } },
        });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          const target = String(err.meta?.target ?? '');
          if (target.includes('phone') || target.includes('queue_tokens_active') || target.includes('customer_phone')) {
            throw new AppException('ALREADY_IN_QUEUE', 'You already have an active token in this queue.', 409);
          }
          throw new AppException('CONFLICT', 'The token could not be created. Please try again.', 409);
        }
        throw err;
      }

      if (input.idempotencyKey) {
        await tx.idempotencyKey.update({
          where: { scope_key: { scope, key: input.idempotencyKey } },
          data: { refPublicId: publicId },
        });
      }

      await tx.queueSession.upsert({
        where: { queueId_serviceDate: { queueId, serviceDate } },
        create: {
          organizationId,
          branchId: ctx.branch.id,
          queueId,
          serviceDate,
          status: ctx.queue.status,
          openedAt: now,
          openedById: params.actor.type === 'USER' ? params.actor.id ?? null : null,
        },
        update: {},
      });

      await tx.queueEvent.create({
        data: {
          organizationId,
          branchId: ctx.branch.id,
          queueId,
          tokenId: token.id,
          type: 'TOKEN_CREATED',
          actorType: params.actor.type,
          actorId: params.actor.id ?? null,
          actorName: params.actor.name ?? null,
          metadata: { tokenNumber, source: input.source, priority: token.priority },
        },
      });

      await this.outbox.enqueue(tx, {
        organizationId,
        queueId,
        eventType: 'TOKEN_CREATED',
        payload: {
          queueId,
          tokenId: token.id,
          publicId,
          tokenNumber,
          serviceId: ctx.service.id,
          source: input.source,
          sendNotification: input.sendNotification ?? input.source === 'QR',
        },
      });

      const board = await this.view.computeBoard(tx, ctx, serviceDate, now);
      const tokenDto = board.tokensById.get(token.id)!;
      const ticket = params.includeTicket ? this.view.buildTicketViewFromBoard(ctx, board, token, { canCancel: true }) : undefined;

      return {
        organizationId,
        queueId,
        branchId: ctx.branch.id,
        tokenId: token.id,
        publicId,
        tokenNumber,
        token: tokenDto,
        snapshot: board.snapshot,
        ...(params.includeTicket ? { accessKey, ticket } : {}),
        replay: false,
      };
    });

    this.outbox.kick();
    return result;
  }
}
