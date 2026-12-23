import { Injectable } from '@nestjs/common';
import type { QueueToken, Tx } from '@queueless/database';
import {
  APPROACHING_THRESHOLD,
  canPerformAction,
  formatTokenNumber,
  serviceDateValue,
  TOKEN_STATUS_LABELS,
  TOKEN_TRANSITIONS,
  type StaffQueueSnapshot,
  type StaffQueueToken,
  type TokenAction,
  type TokenStatusValue,
} from '@queueless/shared';
import { AppException } from '../common/app-exception';
import { DatabaseService } from '../core/database.service';
import { OutboxService } from '../core/outbox.service';
import { QueueViewService } from './queue-view.service';
import type { QueueContext, TokenRow } from './queue.types';

export interface EngineActor {
  type: 'USER' | 'CUSTOMER' | 'SYSTEM';
  userId?: string | null;
  name?: string | null;
  membershipId?: string | null;
}

export interface EngineResult {
  organizationId: string;
  queueId: string;
  branchId: string;
  snapshot: StaffQueueSnapshot;
  token: StaffQueueToken | null;
  autoCalled: StaffQueueToken | null;
  message: string | null;
}

function toStatus(value: string): TokenStatusValue {
  return value as TokenStatusValue;
}

@Injectable()
export class QueueEngineService {
  constructor(
    private readonly db: DatabaseService,
    private readonly view: QueueViewService,
    private readonly outbox: OutboxService,
  ) {}

  // -------------------------------------------------------------------------
  // Locking helpers
  // -------------------------------------------------------------------------

  private async withLockedQueue<T>(
    organizationId: string,
    queueId: string,
    fn: (tx: Tx, ctx: QueueContext) => Promise<T>,
  ): Promise<T> {
    return this.db.withTenant(organizationId, async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM queues WHERE id = ${queueId}::uuid AND organization_id = ${organizationId}::uuid FOR UPDATE
      `;
      if (!rows.length) throw new AppException('QUEUE_NOT_FOUND', 'Queue not found.', 404);
      const ctx = await this.view.loadQueueContext(tx, organizationId, queueId);
      return fn(tx, ctx);
    });
  }

  private async withLockedToken<T>(
    organizationId: string,
    tokenId: string,
    fn: (tx: Tx, ctx: QueueContext, token: TokenRow) => Promise<T>,
  ): Promise<T> {
    return this.db.withTenant(organizationId, async (tx) => {
      const found = await tx.queueToken.findFirst({
        where: { id: tokenId, organizationId },
        select: { id: true, queueId: true },
      });
      if (!found) throw new AppException('TOKEN_NOT_FOUND', 'Token not found.', 404);
      // Always lock the owning queue first, then the token (consistent lock order).
      const q = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM queues WHERE id = ${found.queueId}::uuid AND organization_id = ${organizationId}::uuid FOR UPDATE
      `;
      if (!q.length) throw new AppException('QUEUE_NOT_FOUND', 'Queue not found.', 404);
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM queue_tokens WHERE id = ${tokenId}::uuid AND organization_id = ${organizationId}::uuid FOR UPDATE
      `;
      if (!locked.length) throw new AppException('TOKEN_NOT_FOUND', 'Token not found.', 404);
      const token = await tx.queueToken.findUnique({
        where: { id: tokenId },
        include: { counter: { select: { name: true } } },
      });
      if (!token) throw new AppException('TOKEN_NOT_FOUND', 'Token not found.', 404);
      const ctx = await this.view.loadQueueContext(tx, organizationId, token.queueId);
      return fn(tx, ctx, token);
    });
  }

  private assertScope(scope: string[] | null, branchId: string): void {
    if (scope !== null && !scope.includes(branchId)) {
      throw new AppException('BRANCH_ACCESS_DENIED', 'You do not have access to this branch.', 403);
    }
  }

  private assertTransition(token: Pick<QueueToken, 'status'>, action: TokenAction): void {
    const status = toStatus(token.status);
    if (!canPerformAction(status, action)) {
      throw new AppException(
        'INVALID_TRANSITION',
        `Cannot ${TOKEN_TRANSITIONS[action].label.toLowerCase()} a token that is ${TOKEN_STATUS_LABELS[status]}.`,
        409,
        { status, action },
      );
    }
  }

  private async settle(
    tx: Tx,
    ctx: QueueContext,
    now: Date,
    result: { token?: TokenRow | null; autoCalled?: TokenRow | null; message?: string | null },
    serviceDate?: Date,
  ): Promise<EngineResult> {
    const date = serviceDate ?? serviceDateValue(now, ctx.timezone);
    const board = await this.view.computeBoard(tx, ctx, date, now);
    const pick = (row: TokenRow | null | undefined): StaffQueueToken | null => {
      if (!row) return null;
      return board.tokensById.get(row.id) ?? this.view.mapToken(row, now, { position: null, eta: null });
    };
    return {
      organizationId: ctx.org.id,
      queueId: ctx.queue.id,
      branchId: ctx.branch.id,
      snapshot: board.snapshot,
      token: pick(result.token),
      autoCalled: pick(result.autoCalled),
      message: result.message ?? null,
    };
  }

  private async findNextWaiting(tx: Tx, ctx: QueueContext, now: Date): Promise<TokenRow | null> {
    const dateStr = serviceDateValue(now, ctx.timezone).toISOString().slice(0, 10);
    const usePriority = this.view.effectivePolicy(ctx.queue, ctx.service) === 'PRIORITY';
    const rows = usePriority
      ? await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM queue_tokens
          WHERE organization_id = ${ctx.org.id}::uuid AND queue_id = ${ctx.queue.id}::uuid
            AND service_date = ${dateStr}::date AND status = 'WAITING'
          ORDER BY priority DESC, joined_at ASC, sequence ASC
          LIMIT 1 FOR UPDATE SKIP LOCKED
        `
      : await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM queue_tokens
          WHERE organization_id = ${ctx.org.id}::uuid AND queue_id = ${ctx.queue.id}::uuid
            AND service_date = ${dateStr}::date AND status = 'WAITING'
          ORDER BY joined_at ASC, sequence ASC
          LIMIT 1 FOR UPDATE SKIP LOCKED
        `;
    if (!rows.length) return null;
    return tx.queueToken.findUnique({ where: { id: rows[0]!.id }, include: { counter: { select: { name: true } } } });
  }

  // -------------------------------------------------------------------------
  // Internal transitions
  // -------------------------------------------------------------------------

  private async callInternal(
    tx: Tx,
    ctx: QueueContext,
    token: TokenRow,
    opts: { counterId?: string | null; actor: EngineActor; now: Date },
  ): Promise<TokenRow> {
    this.assertTransition(token, 'CALL');
    if (ctx.queue.status === 'CLOSED') {
      throw new AppException('QUEUE_CLOSED', 'This queue is closed. Reopen it before calling customers.', 409);
    }
    if (ctx.queue.status === 'PAUSED') {
      throw new AppException('QUEUE_PAUSED', 'This queue is paused. Resume it before calling the next customer.', 409);
    }
    const counter = await this.view.resolveCounterForCall(tx, ctx, {
      counterId: opts.counterId,
      serviceId: token.serviceId,
      membershipId: opts.actor.membershipId,
      excludeTokenId: token.id,
    });
    const counterId = counter?.id ?? null;
    const counterName = counter?.name ?? null;
    const updated = await tx.queueToken.update({
      where: { id: token.id },
      data: {
        status: 'CALLED',
        calledAt: opts.now,
        counterId,
        calledById: opts.actor.type === 'USER' ? opts.actor.userId ?? null : null,
      },
      include: { counter: { select: { name: true } } },
    });
    await tx.queue.update({ where: { id: ctx.queue.id }, data: { lastCalledAt: opts.now } });
    await tx.queueEvent.create({
      data: {
        organizationId: ctx.org.id,
        branchId: ctx.branch.id,
        queueId: ctx.queue.id,
        tokenId: token.id,
        type: 'TOKEN_CALLED',
        actorType: opts.actor.type,
        actorId: opts.actor.userId ?? null,
        actorName: opts.actor.name ?? null,
        metadata: { tokenNumber: token.tokenNumber, counterId, counterName },
      },
    });
    await this.outbox.enqueue(tx, {
      organizationId: ctx.org.id,
      queueId: ctx.queue.id,
      eventType: 'TOKEN_CALLED',
      payload: {
        queueId: ctx.queue.id,
        tokenId: token.id,
        publicId: token.publicId,
        tokenNumber: token.tokenNumber,
        counterId,
        counterName,
      },
    });
    ctx.queue.lastCalledAt = opts.now;
    return updated;
  }

  private async completeInternal(
    tx: Tx,
    ctx: QueueContext,
    token: TokenRow,
    opts: { actor: EngineActor; now: Date },
  ): Promise<{ updated: TokenRow; autoCalled: TokenRow | null }> {
    this.assertTransition(token, 'COMPLETE');
    const started = token.servingStartedAt ?? token.calledAt ?? opts.now;
    const actualServiceSeconds = Math.max(1, Math.round((opts.now.getTime() - started.getTime()) / 1000));
    const updated = await tx.queueToken.update({
      where: { id: token.id },
      data: {
        status: 'COMPLETED',
        completedAt: opts.now,
        completedById: opts.actor.type === 'USER' ? opts.actor.userId ?? null : null,
        actualServiceSeconds,
      },
      include: { counter: { select: { name: true } } },
    });
    await tx.queueEvent.create({
      data: {
        organizationId: ctx.org.id,
        branchId: ctx.branch.id,
        queueId: ctx.queue.id,
        tokenId: token.id,
        type: 'SERVICE_COMPLETED',
        actorType: opts.actor.type,
        actorId: opts.actor.userId ?? null,
        actorName: opts.actor.name ?? null,
        metadata: {
          tokenNumber: token.tokenNumber,
          actualServiceSeconds,
          counterId: token.counterId,
          counterName: token.counter?.name ?? null,
        },
      },
    });
    await this.outbox.enqueue(tx, {
      organizationId: ctx.org.id,
      queueId: ctx.queue.id,
      eventType: 'SERVICE_COMPLETED',
      payload: {
        queueId: ctx.queue.id,
        tokenId: token.id,
        publicId: token.publicId,
        tokenNumber: token.tokenNumber,
        actualServiceSeconds,
      },
    });

    // Auto-call the next waiting customer at the same counter when enabled.
    let autoCalled: TokenRow | null = null;
    const settings = (ctx.queue.settings ?? {}) as Record<string, unknown>;
    if (ctx.queue.status === 'OPEN' && settings.autoCallNext !== false) {
      const next = await this.findNextWaiting(tx, ctx, opts.now);
      if (next) {
        try {
          autoCalled = await this.callInternal(tx, ctx, next, {
            counterId: updated.counterId ?? undefined,
            actor: { type: 'SYSTEM', name: 'Auto call' },
            now: opts.now,
          });
        } catch (err) {
          // eslint-disable-next-line no-console
          console.error('[queue] auto-call after completion failed', err);
          autoCalled = null;
        }
      }
    }
    return { updated, autoCalled };
  }

  // -------------------------------------------------------------------------
  // Public engine operations
  // -------------------------------------------------------------------------

  async callNext(
    organizationId: string,
    queueId: string,
    input: { counterId?: string },
    actor: EngineActor,
    branchScope: string[] | null,
  ): Promise<EngineResult> {
    const result = await this.withLockedQueue(organizationId, queueId, async (tx, ctx) => {
      this.assertScope(branchScope, ctx.branch.id);
      if (ctx.queue.status === 'PAUSED') {
        throw new AppException('QUEUE_PAUSED', 'This queue is paused. Resume it before calling the next customer.', 409);
      }
      if (ctx.queue.status === 'CLOSED') {
        throw new AppException('QUEUE_CLOSED', 'This queue is closed. Reopen it before calling customers.', 409);
      }
      const now = new Date();
      const next = await this.findNextWaiting(tx, ctx, now);
      if (!next) {
        return this.settle(tx, ctx, now, { message: 'No customers are waiting right now.' });
      }
      const called = await this.callInternal(tx, ctx, next, { counterId: input.counterId, actor, now });
      return this.settle(tx, ctx, now, { token: called });
    });
    this.outbox.kick();
    return result;
  }

  async callToken(
    organizationId: string,
    tokenId: string,
    input: { counterId?: string },
    actor: EngineActor,
    branchScope: string[] | null,
  ): Promise<EngineResult> {
    const result = await this.withLockedToken(organizationId, tokenId, async (tx, ctx, token) => {
      this.assertScope(branchScope, token.branchId);
      const now = new Date();
      const called = await this.callInternal(tx, ctx, token, { counterId: input.counterId, actor, now });
      return this.settle(tx, ctx, now, { token: called });
    });
    this.outbox.kick();
    return result;
  }

  async recallToken(
    organizationId: string,
    tokenId: string,
    input: { counterId?: string },
    actor: EngineActor,
    branchScope: string[] | null,
  ): Promise<EngineResult> {
    const result = await this.withLockedToken(organizationId, tokenId, async (tx, ctx, token) => {
      this.assertScope(branchScope, token.branchId);
      this.assertTransition(token, 'RECALL');
      const now = new Date();
      let counterId = token.counterId;
      let counterName = token.counter?.name ?? null;
      if (input.counterId && input.counterId !== token.counterId) {
        const counter = await this.view.resolveCounterForCall(tx, ctx, {
          counterId: input.counterId,
          serviceId: token.serviceId,
          membershipId: actor.membershipId,
          excludeTokenId: token.id,
        });
        counterId = counter?.id ?? null;
        counterName = counter?.name ?? null;
      }
      const updated = await tx.queueToken.update({
        where: { id: token.id },
        data: { calledAt: now, counterId },
        include: { counter: { select: { name: true } } },
      });
      await tx.queue.update({ where: { id: ctx.queue.id }, data: { lastCalledAt: now } });
      await tx.queueEvent.create({
        data: {
          organizationId: ctx.org.id,
          branchId: ctx.branch.id,
          queueId: ctx.queue.id,
          tokenId: token.id,
          type: 'TOKEN_RECALLED',
          actorType: actor.type,
          actorId: actor.userId ?? null,
          actorName: actor.name ?? null,
          metadata: { tokenNumber: token.tokenNumber, counterId, counterName },
        },
      });
      await this.outbox.enqueue(tx, {
        organizationId: ctx.org.id,
        queueId: ctx.queue.id,
        eventType: 'TOKEN_RECALLED',
        payload: {
          queueId: ctx.queue.id,
          tokenId: token.id,
          publicId: token.publicId,
          tokenNumber: token.tokenNumber,
          counterId,
          counterName,
        },
      });
      ctx.queue.lastCalledAt = now;
      return this.settle(tx, ctx, now, { token: updated });
    });
    this.outbox.kick();
    return result;
  }

  async startToken(
    organizationId: string,
    tokenId: string,
    input: { counterId?: string },
    actor: EngineActor,
    branchScope: string[] | null,
  ): Promise<EngineResult> {
    const result = await this.withLockedToken(organizationId, tokenId, async (tx, ctx, token) => {
      this.assertScope(branchScope, token.branchId);
      this.assertTransition(token, 'START');
      const now = new Date();
      let counterId = token.counterId;
      let counterName = token.counter?.name ?? null;
      if (input.counterId && input.counterId !== token.counterId) {
        const counter = await this.view.resolveCounterForCall(tx, ctx, {
          counterId: input.counterId,
          serviceId: token.serviceId,
          membershipId: actor.membershipId,
          excludeTokenId: token.id,
        });
        counterId = counter?.id ?? null;
        counterName = counter?.name ?? null;
      }
      const updated = await tx.queueToken.update({
        where: { id: token.id },
        data: { status: 'SERVING', servingStartedAt: now, counterId },
        include: { counter: { select: { name: true } } },
      });
      await tx.queueEvent.create({
        data: {
          organizationId: ctx.org.id,
          branchId: ctx.branch.id,
          queueId: ctx.queue.id,
          tokenId: token.id,
          type: 'SERVICE_STARTED',
          actorType: actor.type,
          actorId: actor.userId ?? null,
          actorName: actor.name ?? null,
          metadata: { tokenNumber: token.tokenNumber, counterId, counterName },
        },
      });
      await this.outbox.enqueue(tx, {
        organizationId: ctx.org.id,
        queueId: ctx.queue.id,
        eventType: 'SERVICE_STARTED',
        payload: {
          queueId: ctx.queue.id,
          tokenId: token.id,
          publicId: token.publicId,
          tokenNumber: token.tokenNumber,
          counterId,
          counterName,
        },
      });
      return this.settle(tx, ctx, now, { token: updated });
    });
    this.outbox.kick();
    return result;
  }

  async completeToken(
    organizationId: string,
    tokenId: string,
    actor: EngineActor,
    branchScope: string[] | null,
  ): Promise<EngineResult> {
    const result = await this.withLockedToken(organizationId, tokenId, async (tx, ctx, token) => {
      this.assertScope(branchScope, token.branchId);
      const now = new Date();
      const { updated, autoCalled } = await this.completeInternal(tx, ctx, token, { actor, now });
      let message: string | null = null;
      if (autoCalled) message = `Completed. ${autoCalled.tokenNumber} was called automatically.`;
      return this.settle(tx, ctx, now, { token: updated, autoCalled, message });
    });
    this.outbox.kick();
    return result;
  }

  /** Internal completion used by public self-cancel? Not exposed; token actions only. */
  async skipToken(
    organizationId: string,
    tokenId: string,
    input: { reason?: string },
    actor: EngineActor,
    branchScope: string[] | null,
  ): Promise<EngineResult> {
    const result = await this.withLockedToken(organizationId, tokenId, async (tx, ctx, token) => {
      this.assertScope(branchScope, token.branchId);
      this.assertTransition(token, 'SKIP');
      const now = new Date();
      const previousStatus = token.status as TokenStatusValue;
      const updated = await tx.queueToken.update({
        where: { id: token.id },
        data: { status: 'SKIPPED', skippedAt: now, counterId: null },
        include: { counter: { select: { name: true } } },
      });
      await tx.queueEvent.create({
        data: {
          organizationId: ctx.org.id,
          branchId: ctx.branch.id,
          queueId: ctx.queue.id,
          tokenId: token.id,
          type: 'TOKEN_SKIPPED',
          actorType: actor.type,
          actorId: actor.userId ?? null,
          actorName: actor.name ?? null,
          metadata: {
            tokenNumber: token.tokenNumber,
            reason: input.reason ?? null,
            previousStatus,
            counterId: token.counterId,
            counterName: token.counter?.name ?? null,
          },
        },
      });
      await this.outbox.enqueue(tx, {
        organizationId: ctx.org.id,
        queueId: ctx.queue.id,
        eventType: 'TOKEN_SKIPPED',
        payload: {
          queueId: ctx.queue.id,
          tokenId: token.id,
          publicId: token.publicId,
          tokenNumber: token.tokenNumber,
          reason: input.reason ?? null,
        },
      });
      return this.settle(tx, ctx, now, { token: updated });
    });
    this.outbox.kick();
    return result;
  }

  async noShowToken(
    organizationId: string,
    tokenId: string,
    input: { reason?: string },
    actor: EngineActor,
    branchScope: string[] | null,
  ): Promise<EngineResult> {
    const result = await this.withLockedToken(organizationId, tokenId, async (tx, ctx, token) => {
      this.assertScope(branchScope, token.branchId);
      this.assertTransition(token, 'NO_SHOW');
      const now = new Date();
      const updated = await tx.queueToken.update({
        where: { id: token.id },
        data: { status: 'NO_SHOW', noShowAt: now, counterId: null },
        include: { counter: { select: { name: true } } },
      });
      await tx.queueEvent.create({
        data: {
          organizationId: ctx.org.id,
          branchId: ctx.branch.id,
          queueId: ctx.queue.id,
          tokenId: token.id,
          type: 'TOKEN_NO_SHOW',
          actorType: actor.type,
          actorId: actor.userId ?? null,
          actorName: actor.name ?? null,
          metadata: {
            tokenNumber: token.tokenNumber,
            reason: input.reason ?? null,
            counterId: token.counterId,
            counterName: token.counter?.name ?? null,
          },
        },
      });
      await this.outbox.enqueue(tx, {
        organizationId: ctx.org.id,
        queueId: ctx.queue.id,
        eventType: 'TOKEN_NO_SHOW',
        payload: {
          queueId: ctx.queue.id,
          tokenId: token.id,
          publicId: token.publicId,
          tokenNumber: token.tokenNumber,
          reason: input.reason ?? null,
        },
      });
      return this.settle(tx, ctx, now, { token: updated });
    });
    this.outbox.kick();
    return result;
  }

  async cancelToken(
    organizationId: string,
    tokenId: string,
    input: { reason?: string },
    actor: EngineActor,
    branchScope: string[] | null,
    opts: { byCustomer?: boolean } = {},
  ): Promise<EngineResult> {
    const result = await this.withLockedToken(organizationId, tokenId, async (tx, ctx, token) => {
      this.assertScope(branchScope, token.branchId);
      this.assertTransition(token, 'CANCEL');
      const now = new Date();
      const previousStatus = token.status as TokenStatusValue;
      const byCustomer = Boolean(opts.byCustomer);
      const cancelledBy = byCustomer ? 'CUSTOMER' : actor.type === 'USER' ? `USER:${actor.userId ?? ''}` : actor.type;
      const updated = await tx.queueToken.update({
        where: { id: token.id },
        data: {
          status: 'CANCELLED',
          cancelledAt: now,
          cancelledBy,
          cancellationReason: input.reason?.trim() || (byCustomer ? 'Cancelled by customer' : null),
          counterId: null,
        },
        include: { counter: { select: { name: true } } },
      });
      await tx.queueEvent.create({
        data: {
          organizationId: ctx.org.id,
          branchId: ctx.branch.id,
          queueId: ctx.queue.id,
          tokenId: token.id,
          type: 'TOKEN_CANCELLED',
          actorType: actor.type,
          actorId: actor.userId ?? null,
          actorName: actor.name ?? null,
          metadata: {
            tokenNumber: token.tokenNumber,
            reason: input.reason ?? null,
            byCustomer,
            previousStatus,
            counterId: token.counterId,
            counterName: token.counter?.name ?? null,
          },
        },
      });
      await this.outbox.enqueue(tx, {
        organizationId: ctx.org.id,
        queueId: ctx.queue.id,
        eventType: 'TOKEN_CANCELLED',
        payload: {
          queueId: ctx.queue.id,
          tokenId: token.id,
          publicId: token.publicId,
          tokenNumber: token.tokenNumber,
          byCustomer,
        },
      });
      return this.settle(tx, ctx, now, { token: updated });
    });
    this.outbox.kick();
    return result;
  }

  async reinsertToken(
    organizationId: string,
    tokenId: string,
    input: { priority?: boolean; priorityReason?: string },
    actor: EngineActor,
    branchScope: string[] | null,
  ): Promise<EngineResult> {
    const result = await this.withLockedToken(organizationId, tokenId, async (tx, ctx, token) => {
      this.assertScope(branchScope, token.branchId);
      this.assertTransition(token, 'REINSERT');
      if (ctx.queue.status !== 'OPEN') {
        throw new AppException(
          'QUEUE_NOT_OPEN',
          ctx.queue.status === 'PAUSED'
            ? 'This queue is paused. Resume it before reinserting skipped tokens.'
            : 'This queue is closed. Reopen it before reinserting skipped tokens.',
          409,
        );
      }
      const now = new Date();
      const grantPriority = input.priority === true;
      const updated = await tx.queueToken.update({
        where: { id: token.id },
        data: {
          status: 'WAITING',
          skippedAt: null,
          joinedAt: now,
          counterId: null,
          priority: grantPriority ? 1 : token.priority,
          priorityReason: grantPriority ? input.priorityReason?.trim() || token.priorityReason || 'Priority' : token.priorityReason,
        },
        include: { counter: { select: { name: true } } },
      });
      await tx.queueEvent.create({
        data: {
          organizationId: ctx.org.id,
          branchId: ctx.branch.id,
          queueId: ctx.queue.id,
          tokenId: token.id,
          type: 'TOKEN_REINSERTED',
          actorType: actor.type,
          actorId: actor.userId ?? null,
          actorName: actor.name ?? null,
          metadata: { tokenNumber: token.tokenNumber, priority: updated.priority },
        },
      });
      await this.outbox.enqueue(tx, {
        organizationId: ctx.org.id,
        queueId: ctx.queue.id,
        eventType: 'TOKEN_REINSERTED',
        payload: { queueId: ctx.queue.id, tokenId: token.id, publicId: token.publicId, tokenNumber: token.tokenNumber },
      });
      return this.settle(tx, ctx, now, { token: updated });
    });
    this.outbox.kick();
    return result;
  }

  async transferToken(
    organizationId: string,
    tokenId: string,
    input: { targetQueueId: string; reason?: string },
    actor: EngineActor,
    branchScope: string[] | null,
  ): Promise<EngineResult> {
    const result = await this.withLockedToken(organizationId, tokenId, async (tx, ctx, token) => {
      this.assertScope(branchScope, token.branchId);
      const status = toStatus(token.status);
      if (status !== 'WAITING' && status !== 'CALLED') {
        throw new AppException(
          'INVALID_TRANSITION',
          `Cannot transfer a token that is ${TOKEN_STATUS_LABELS[status]}.`,
          409,
          { status, action: 'TRANSFER' },
        );
      }
      if (input.targetQueueId === token.queueId) {
        throw new AppException('TRANSFER_SAME_QUEUE', 'Choose a different queue to transfer this token to.', 400);
      }
      const now = new Date();
      const targetLock = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM queues WHERE id = ${input.targetQueueId}::uuid AND organization_id = ${organizationId}::uuid FOR UPDATE
      `;
      if (!targetLock.length) throw new AppException('TARGET_QUEUE_NOT_FOUND', 'The destination queue was not found.', 404);
      const target = await this.view.loadQueueContext(tx, organizationId, input.targetQueueId);
      this.assertScope(branchScope, target.branch.id);
      if (target.branch.deletedAt || !target.branch.isActive || target.service.deletedAt || !target.service.isActive) {
        throw new AppException('TARGET_QUEUE_UNAVAILABLE', 'The destination queue is not available.', 409);
      }
      if (target.queue.status !== 'OPEN') {
        throw new AppException('QUEUE_NOT_OPEN', 'The destination queue is not accepting tokens right now.', 409);
      }
      if (token.customerPhone) {
        const dup = await tx.queueToken.findFirst({
          where: {
            queueId: target.queue.id,
            customerPhone: token.customerPhone,
            status: { in: ['WAITING', 'CALLED', 'SERVING'] },
            id: { not: token.id },
          },
          select: { tokenNumber: true },
        });
        if (dup) {
          throw new AppException(
            'ALREADY_IN_QUEUE',
            `This customer already has an active token (${dup.tokenNumber}) in the destination queue.`,
            409,
          );
        }
      }

      const targetDate = serviceDateValue(now, target.timezone);
      const targetDateStr = targetDate.toISOString().slice(0, 10);
      const preBoard = await this.view.computeBoard(tx, target, targetDate, now);
      const estimatedWaitAtJoin = Math.round((preBoard.newJoinerEta.minMinutes + preBoard.newJoinerEta.maxMinutes) / 2);
      const counterRows = await tx.$queryRaw<Array<{ last_sequence: number }>>`
        INSERT INTO daily_token_counters (id, organization_id, branch_id, queue_id, service_date, last_sequence, updated_at)
        VALUES (gen_random_uuid(), ${organizationId}::uuid, ${target.branch.id}::uuid, ${target.queue.id}::uuid, ${targetDateStr}::date, 1, now())
        ON CONFLICT (queue_id, service_date)
        DO UPDATE SET last_sequence = daily_token_counters.last_sequence + 1, updated_at = now()
        RETURNING last_sequence
      `;
      const sequence = counterRows[0]!.last_sequence;
      const newTokenNumber = formatTokenNumber(target.service.prefix || target.queue.prefix, sequence);

      const oldQueueId = token.queueId;
      const oldServiceId = token.serviceId;
      const oldTokenNumber = token.tokenNumber;
      const updated = await tx.queueToken.update({
        where: { id: token.id },
        data: {
          branchId: target.branch.id,
          queueId: target.queue.id,
          serviceId: target.service.id,
          serviceDate: targetDate,
          sequence,
          tokenNumber: newTokenNumber,
          status: 'WAITING',
          joinedAt: now,
          calledAt: null,
          servingStartedAt: null,
          counterId: null,
          calledById: null,
          priority: 0,
          priorityReason: null,
          estimatedWaitAtJoin,
          idempotencyKey: null,
        },
        include: { counter: { select: { name: true } } },
      });

      await tx.queueSession.upsert({
        where: { queueId_serviceDate: { queueId: target.queue.id, serviceDate: targetDate } },
        create: {
          organizationId,
          branchId: target.branch.id,
          queueId: target.queue.id,
          serviceDate: targetDate,
          status: 'OPEN',
          openedAt: now,
        },
        update: {},
      });

      await tx.queueEvent.create({
        data: {
          organizationId,
          branchId: target.branch.id,
          queueId: target.queue.id,
          tokenId: token.id,
          type: 'TOKEN_TRANSFERRED',
          actorType: actor.type,
          actorId: actor.userId ?? null,
          actorName: actor.name ?? null,
          metadata: {
            fromQueueId: oldQueueId,
            fromServiceId: oldServiceId,
            fromTokenNumber: oldTokenNumber,
            toTokenNumber: newTokenNumber,
            reason: input.reason ?? null,
          },
        },
      });
      await this.outbox.enqueue(tx, {
        organizationId,
        queueId: target.queue.id,
        eventType: 'TOKEN_TRANSFERRED',
        payload: {
          queueId: target.queue.id,
          tokenId: token.id,
          publicId: token.publicId,
          tokenNumber: newTokenNumber,
          fromQueueId: oldQueueId,
        },
      });
      await this.outbox.enqueue(tx, {
        organizationId,
        queueId: oldQueueId,
        eventType: 'TOKEN_UPDATED',
        payload: { queueId: oldQueueId, tokenId: null, tokenNumber: oldTokenNumber, transferredTo: target.queue.id },
      });

      return this.settle(
        tx,
        target,
        now,
        {
          token: updated,
          message: `Token ${oldTokenNumber} transferred to ${target.service.name} as ${newTokenNumber}.`,
        },
        targetDate,
      );
    });
    this.outbox.kick();
    return result;
  }

  // -------------------------------------------------------------------------
  // Queue-level operations
  // -------------------------------------------------------------------------

  async pauseQueue(
    organizationId: string,
    queueId: string,
    opts: { reason?: string; actor: EngineActor; branchScope: string[] | null },
  ): Promise<EngineResult> {
    const result = await this.withLockedQueue(organizationId, queueId, async (tx, ctx) => {
      this.assertScope(opts.branchScope, ctx.branch.id);
      if (ctx.queue.status !== 'OPEN') {
        throw new AppException(
          'INVALID_QUEUE_TRANSITION',
          ctx.queue.status === 'PAUSED' ? 'This queue is already paused.' : 'A closed queue cannot be paused. Reopen it first.',
          409,
        );
      }
      const now = new Date();
      const today = serviceDateValue(now, ctx.timezone);
      await tx.queue.update({ where: { id: queueId }, data: { status: 'PAUSED', pausedAt: now } });
      await tx.queueSession.updateMany({
        where: { queueId, serviceDate: today, status: 'OPEN' },
        data: { status: 'PAUSED', pausedAt: now },
      });
      await tx.queueEvent.create({
        data: {
          organizationId,
          branchId: ctx.branch.id,
          queueId,
          type: 'QUEUE_PAUSED',
          actorType: opts.actor.type,
          actorId: opts.actor.userId ?? null,
          actorName: opts.actor.name ?? null,
          metadata: { reason: opts.reason ?? null },
        },
      });
      await this.outbox.enqueue(tx, {
        organizationId,
        queueId,
        eventType: 'QUEUE_PAUSED',
        payload: { queueId, reason: opts.reason ?? null },
      });
      ctx.queue.status = 'PAUSED';
      ctx.queue.pausedAt = now;
      return this.settle(tx, ctx, now, { message: 'Queue paused. New customers cannot join until you resume.' });
    });
    this.outbox.kick();
    return result;
  }

  async resumeQueue(
    organizationId: string,
    queueId: string,
    opts: { actor: EngineActor; branchScope: string[] | null },
  ): Promise<EngineResult> {
    const result = await this.withLockedQueue(organizationId, queueId, async (tx, ctx) => {
      this.assertScope(opts.branchScope, ctx.branch.id);
      if (ctx.queue.status !== 'PAUSED') {
        throw new AppException('INVALID_QUEUE_TRANSITION', 'Only a paused queue can be resumed.', 409);
      }
      const now = new Date();
      const today = serviceDateValue(now, ctx.timezone);
      await tx.queue.update({ where: { id: queueId }, data: { status: 'OPEN', pausedAt: null } });
      await tx.queueSession.updateMany({
        where: { queueId, serviceDate: today, status: 'PAUSED' },
        data: { status: 'OPEN', pausedAt: null },
      });
      await tx.queueEvent.create({
        data: {
          organizationId,
          branchId: ctx.branch.id,
          queueId,
          type: 'QUEUE_RESUMED',
          actorType: opts.actor.type,
          actorId: opts.actor.userId ?? null,
          actorName: opts.actor.name ?? null,
          metadata: {},
        },
      });
      await this.outbox.enqueue(tx, {
        organizationId,
        queueId,
        eventType: 'QUEUE_RESUMED',
        payload: { queueId },
      });
      ctx.queue.status = 'OPEN';
      ctx.queue.pausedAt = null;
      return this.settle(tx, ctx, now, { message: 'Queue resumed and accepting customers.' });
    });
    this.outbox.kick();
    return result;
  }

  async closeQueue(
    organizationId: string,
    queueId: string,
    opts: { reason?: string; actor: EngineActor; branchScope: string[] | null },
  ): Promise<EngineResult> {
    const result = await this.withLockedQueue(organizationId, queueId, async (tx, ctx) => {
      this.assertScope(opts.branchScope, ctx.branch.id);
      if (ctx.queue.status === 'CLOSED') {
        throw new AppException('INVALID_QUEUE_TRANSITION', 'This queue is already closed.', 409);
      }
      const now = new Date();
      const today = serviceDateValue(now, ctx.timezone);
      const waitingRows = await tx.queueToken.findMany({
        where: { queueId, serviceDate: today, status: 'WAITING' },
        select: { id: true, tokenNumber: true },
      });
      if (waitingRows.length > 0) {
        const ids = waitingRows.map((r) => r.id);
        await tx.queueToken.updateMany({
          where: { id: { in: ids } },
          data: {
            status: 'EXPIRED',
            cancelledAt: now,
            cancelledBy: 'SYSTEM',
            cancellationReason: opts.reason?.trim() || 'Queue closed',
            counterId: null,
          },
        });
        await tx.queueEvent.createMany({
          data: waitingRows.map((r) => ({
            organizationId,
            branchId: ctx.branch.id,
            queueId,
            tokenId: r.id,
            type: 'TOKEN_EXPIRED',
            actorType: 'SYSTEM' as const,
            actorName: opts.actor.name ?? 'Queue closed',
            metadata: { tokenNumber: r.tokenNumber, reason: opts.reason ?? 'Queue closed' },
          })),
        });
      }
      await tx.queue.update({ where: { id: queueId }, data: { status: 'CLOSED', closedAt: now } });
      await tx.queueSession.updateMany({
        where: { queueId, serviceDate: today },
        data: { status: 'CLOSED', closedAt: now, closedById: opts.actor.type === 'USER' ? opts.actor.userId ?? null : null },
      });
      await tx.queueEvent.create({
        data: {
          organizationId,
          branchId: ctx.branch.id,
          queueId,
          type: 'QUEUE_CLOSED',
          actorType: opts.actor.type,
          actorId: opts.actor.userId ?? null,
          actorName: opts.actor.name ?? null,
          metadata: { reason: opts.reason ?? null, expiredCount: waitingRows.length },
        },
      });
      await this.outbox.enqueue(tx, {
        organizationId,
        queueId,
        eventType: 'QUEUE_CLOSED',
        payload: {
          queueId,
          reason: opts.reason ?? null,
          expiredTokenIds: waitingRows.map((r) => r.id),
          expiredTokenNumbers: waitingRows.map((r) => r.tokenNumber),
        },
      });
      ctx.queue.status = 'CLOSED';
      ctx.queue.closedAt = now;
      return this.settle(tx, ctx, now, {
        message:
          waitingRows.length > 0
            ? `Queue closed. ${waitingRows.length} waiting token${waitingRows.length === 1 ? ' was' : 's were'} expired.`
            : 'Queue closed.',
      });
    });
    this.outbox.kick();
    return result;
  }

  async reopenQueue(
    organizationId: string,
    queueId: string,
    opts: { actor: EngineActor; branchScope: string[] | null },
  ): Promise<EngineResult> {
    const result = await this.withLockedQueue(organizationId, queueId, async (tx, ctx) => {
      this.assertScope(opts.branchScope, ctx.branch.id);
      if (ctx.queue.status !== 'CLOSED') {
        throw new AppException('INVALID_QUEUE_TRANSITION', 'Only a closed queue can be reopened.', 409);
      }
      const now = new Date();
      const today = serviceDateValue(now, ctx.timezone);
      await tx.queue.update({ where: { id: queueId }, data: { status: 'OPEN', closedAt: null, pausedAt: null } });
      await tx.queueSession.upsert({
        where: { queueId_serviceDate: { queueId, serviceDate: today } },
        create: {
          organizationId,
          branchId: ctx.branch.id,
          queueId,
          serviceDate: today,
          status: 'OPEN',
          openedAt: now,
          openedById: opts.actor.type === 'USER' ? opts.actor.userId ?? null : null,
        },
        update: { status: 'OPEN', closedAt: null, closedById: null, pausedAt: null },
      });
      await tx.queueEvent.create({
        data: {
          organizationId,
          branchId: ctx.branch.id,
          queueId,
          type: 'QUEUE_REOPENED',
          actorType: opts.actor.type,
          actorId: opts.actor.userId ?? null,
          actorName: opts.actor.name ?? null,
          metadata: {},
        },
      });
      await this.outbox.enqueue(tx, {
        organizationId,
        queueId,
        eventType: 'QUEUE_REOPENED',
        payload: { queueId },
      });
      ctx.queue.status = 'OPEN';
      ctx.queue.closedAt = null;
      ctx.queue.pausedAt = null;
      return this.settle(tx, ctx, now, { message: 'Queue reopened and accepting customers.' });
    });
    this.outbox.kick();
    return result;
  }

  async updateQueue(
    organizationId: string,
    queueId: string,
    input: { priorityPolicy?: 'FCFS' | 'PRIORITY'; name?: string },
    actor: EngineActor,
    branchScope: string[] | null,
  ): Promise<EngineResult> {
    const result = await this.withLockedQueue(organizationId, queueId, async (tx, ctx) => {
      this.assertScope(branchScope, ctx.branch.id);
      const now = new Date();
      const policy = input.priorityPolicy ?? ctx.queue.priorityPolicy;
      const name = input.name?.trim() || ctx.queue.name;
      await tx.queue.update({ where: { id: queueId }, data: { priorityPolicy: policy, ...(input.name ? { name } : {}) } });
      if (input.name && ctx.service.name !== name) {
        await tx.service.update({ where: { id: ctx.service.id }, data: { name } });
      }
      await tx.queueEvent.create({
        data: {
          organizationId,
          branchId: ctx.branch.id,
          queueId,
          type: 'QUEUE_UPDATED',
          actorType: actor.type,
          actorId: actor.userId ?? null,
          actorName: actor.name ?? null,
          metadata: { name, priorityPolicy: policy },
        },
      });
      await this.outbox.enqueue(tx, {
        organizationId,
        queueId,
        eventType: 'QUEUE_UPDATED',
        payload: { queueId, priorityPolicy: policy, name },
      });
      const fresh = await this.view.loadQueueContext(tx, organizationId, queueId);
      return this.settle(tx, fresh, now, { message: 'Queue settings updated.' });
    });
    this.outbox.kick();
    return result;
  }

  /** Tokens approaching their turn in the board (used by notifications and tests). */
  static approachingThreshold(): number {
    return APPROACHING_THRESHOLD;
  }
}
