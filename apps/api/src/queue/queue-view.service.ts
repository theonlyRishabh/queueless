import { Injectable } from '@nestjs/common';
import type { Organization, Tx } from '@queueless/database';
import {
  compareQueueOrder,
  serviceDateValue,
  type DisplayView,
  type OrgSettingsDto,
  type PublicTicketView,
  type QueueCounterInfo,
  type QueueListItem,
  type QueueStatusValue,
  type StaffQueueSnapshot,
  type StaffQueueToken,
  type TokenStatusValue,
} from '@queueless/shared';
import { AppException } from '../common/app-exception';
import { DatabaseService } from '../core/database.service';
import { WaitTimeService } from './wait-time.service';
import type { CounterWithRelations, QueueBoard, QueueContext, TokenRow, WaitingEntry } from './queue.types';

const DEFAULT_BRAND_COLOR = '#635BFF';

@Injectable()
export class QueueViewService {
  constructor(
    private readonly wait: WaitTimeService,
    private readonly db: DatabaseService,
  ) {}

  // -------------------------------------------------------------------------
  // Loading helpers
  // -------------------------------------------------------------------------

  async loadQueueContext(tx: Tx, organizationId: string, queueId: string): Promise<QueueContext> {
    const queue = await tx.queue.findFirst({
      where: { id: queueId, organizationId },
      include: { service: true, branch: true },
    });
    if (!queue) throw new AppException('QUEUE_NOT_FOUND', 'Queue not found.', 404);
    const org = await tx.organization.findFirst({ where: { id: organizationId } });
    if (!org) throw new AppException('ORG_NOT_FOUND', 'Organization not found.', 404);
    return {
      queue,
      service: queue.service,
      branch: queue.branch,
      org,
      timezone: queue.branch.timezone || org.timezone || 'Asia/Kolkata',
    };
  }

  async loadActiveCounters(tx: Tx, organizationId: string, branchId: string): Promise<CounterWithRelations[]> {
    return tx.counter.findMany({
      where: { organizationId, branchId, isActive: true, deletedAt: null },
      include: {
        services: { select: { serviceId: true } },
        assignments: { include: { membership: { include: { user: { select: { name: true } } } } } },
      },
      orderBy: [{ name: 'asc' }],
    });
  }

  settings(org: Organization): OrgSettingsDto {
    const raw = (org.settings ?? {}) as Partial<OrgSettingsDto>;
    return {
      brandColor: raw.brandColor || DEFAULT_BRAND_COLOR,
      tagline: raw.tagline ?? '',
      allowGuestJoin: raw.allowGuestJoin ?? true,
      requirePhone: raw.requirePhone ?? true,
      notifications: raw.notifications ?? {},
      display: raw.display ?? { showNextCount: 5, audioEnabled: true, theme: 'dark' },
    };
  }

  brandColor(org: Organization): string {
    return this.settings(org).brandColor || DEFAULT_BRAND_COLOR;
  }

  effectivePolicy(queue: { priorityPolicy: string }, service: { priorityEnabled: boolean }): 'PRIORITY' | 'FCFS' {
    return queue.priorityPolicy === 'PRIORITY' || service.priorityEnabled ? 'PRIORITY' : 'FCFS';
  }

  iso(value: Date | null | undefined): string | null {
    return value ? value.toISOString() : null;
  }

  // -------------------------------------------------------------------------
  // Board computation (single source of truth for positions / ETAs / stats)
  // -------------------------------------------------------------------------

  async computeBoard(tx: Tx, ctx: QueueContext, serviceDate: Date, now: Date): Promise<QueueBoard> {
    const serviceDateStr = serviceDate.toISOString().slice(0, 10);
    const tokensRaw: TokenRow[] = await tx.queueToken.findMany({
      where: { queueId: ctx.queue.id, serviceDate },
      include: { counter: { select: { name: true } } },
      orderBy: [{ joinedAt: 'asc' }, { sequence: 'asc' }],
    });
    const counters = await this.loadActiveCounters(tx, ctx.org.id, ctx.branch.id);
    const stats = await this.wait.getServiceStats(tx, ctx.org.id, ctx.service.id);
    const { avgMinutes, sampleSize } = this.wait.resolveAverage(ctx.service.avgDurationMinutes, stats);
    const policy = this.effectivePolicy(ctx.queue, ctx.service);

    const linked = counters.filter((c) => c.services.some((s) => s.serviceId === ctx.service.id));
    const unlinked = counters.filter((c) => c.services.length === 0);
    const capacityCandidates = linked.length > 0 ? linked : unlinked;
    const capacity = Math.max(1, capacityCandidates.length);

    const waitingRows = tokensRaw
      .filter((t) => t.status === 'WAITING')
      .sort((a, b) => compareQueueOrder(policy, a, b));
    const inProgress = tokensRaw
      .filter((t) => t.status === 'CALLED' || t.status === 'SERVING')
      .sort((a, b) => {
        const ta = (a.calledAt ?? a.joinedAt).getTime();
        const tb = (b.calledAt ?? b.joinedAt).getTime();
        if (ta !== tb) return ta - tb;
        return a.sequence - b.sequence;
      });
    const skipped = tokensRaw
      .filter((t) => t.status === 'SKIPPED')
      .sort((a, b) => (b.skippedAt?.getTime() ?? 0) - (a.skippedAt?.getTime() ?? 0));

    const paused = ctx.queue.status !== 'OPEN';
    const waiting: WaitingEntry[] = waitingRows.map((token, index) => ({
      token,
      position: index + 1,
      eta: this.wait.estimateAtPosition({
        waitingOrdered: waitingRows,
        positionIndex: index,
        inProgress,
        capacity,
        avgMinutes,
        sampleSize,
        paused,
        now,
      }),
    }));
    const newJoinerEta = this.wait.estimateAtPosition({
      waitingOrdered: waitingRows,
      positionIndex: waitingRows.length,
      inProgress,
      capacity,
      avgMinutes,
      sampleSize,
      paused,
      now,
    });

    const waitingById = new Map(waiting.map((e) => [e.token.id, e]));
    const tokensById = new Map<string, StaffQueueToken>();
    for (const token of tokensRaw) {
      const entry = waitingById.get(token.id);
      tokensById.set(
        token.id,
        this.mapToken(token, now, {
          position: entry?.position ?? null,
          eta: entry ? { minMinutes: entry.eta.minMinutes, maxMinutes: entry.eta.maxMinutes } : null,
        }),
      );
    }

    const queueInfo = this.snapshotQueueInfo(ctx, serviceDateStr);
    const snapshot: StaffQueueSnapshot = {
      queue: queueInfo,
      nowServing: inProgress.map((t) => tokensById.get(t.id)!),
      waiting: waiting.map((e) => tokensById.get(e.token.id)!),
      skipped: skipped.map((t) => tokensById.get(t.id)!),
      stats: this.computeStats(tokensRaw, now),
      counters: counters.map<QueueCounterInfo>((c) => ({
        id: c.id,
        name: c.name,
        isActive: c.isActive,
        serviceIds: c.services.map((s) => s.serviceId),
        staffNames: c.assignments.map((a) => a.membership.user.name),
      })),
      eta: newJoinerEta,
      serverTime: now.toISOString(),
    };

    return {
      ctx,
      serviceDate,
      serviceDateStr,
      now,
      policy,
      avgMinutes,
      sampleSize,
      capacity,
      counters,
      tokensRaw,
      rawById: new Map(tokensRaw.map((t) => [t.id, t])),
      waiting,
      inProgress,
      skipped,
      tokensById,
      newJoinerEta,
      snapshot,
    };
  }

  private snapshotQueueInfo(ctx: QueueContext, serviceDateStr: string): StaffQueueSnapshot['queue'] {
    const settings = this.settings(ctx.org);
    return {
      id: ctx.queue.id,
      name: ctx.queue.name,
      publicId: ctx.queue.publicId,
      prefix: ctx.service.prefix || ctx.queue.prefix,
      status: ctx.queue.status as QueueStatusValue,
      priorityPolicy: ctx.queue.priorityPolicy,
      organizationId: ctx.org.id,
      organizationName: ctx.org.name,
      organizationLogoUrl: ctx.org.logoUrl,
      brandColor: settings.brandColor,
      branchId: ctx.branch.id,
      branchName: ctx.branch.name,
      branchCity: ctx.branch.city,
      branchTimezone: ctx.timezone,
      serviceId: ctx.service.id,
      serviceName: ctx.service.name,
      avgDurationMinutes: ctx.service.avgDurationMinutes,
      priorityEnabled: ctx.service.priorityEnabled,
      serviceDate: serviceDateStr,
      lastCalledAt: this.iso(ctx.queue.lastCalledAt),
    };
  }

  mapToken(
    token: TokenRow,
    now: Date,
    extras: { position: number | null; eta: { minMinutes: number; maxMinutes: number } | null },
  ): StaffQueueToken {
    let waitMinutes: number | null = null;
    if (token.calledAt) {
      waitMinutes = Math.max(0, Math.round((token.calledAt.getTime() - token.joinedAt.getTime()) / 60_000));
    } else if (token.status === 'WAITING') {
      waitMinutes = Math.max(0, Math.round((now.getTime() - token.joinedAt.getTime()) / 60_000));
    }
    return {
      id: token.id,
      tokenNumber: token.tokenNumber,
      publicId: token.publicId,
      status: token.status as TokenStatusValue,
      customerName: token.customerName,
      customerPhone: token.customerPhone,
      customerEmail: token.customerEmail,
      priority: token.priority,
      priorityReason: token.priorityReason,
      source: token.source,
      joinedAt: token.joinedAt.toISOString(),
      calledAt: this.iso(token.calledAt),
      servingStartedAt: this.iso(token.servingStartedAt),
      completedAt: this.iso(token.completedAt),
      skippedAt: this.iso(token.skippedAt),
      cancelledAt: this.iso(token.cancelledAt),
      noShowAt: this.iso(token.noShowAt),
      counterId: token.counterId,
      counterName: token.counter?.name ?? null,
      position: extras.position,
      eta: extras.eta,
      waitMinutes,
      isDemo: token.isDemo,
      notes: token.notes,
      estimatedWaitAtJoin: token.estimatedWaitAtJoin,
      actualServiceSeconds: token.actualServiceSeconds,
      appointmentId: token.appointmentId,
    };
  }

  private computeStats(tokensRaw: TokenRow[], now: Date): StaffQueueSnapshot['stats'] {
    const counts = {
      waiting: 0,
      called: 0,
      serving: 0,
      completed: 0,
      cancelled: 0,
      noShow: 0,
      skipped: 0,
    };
    const waitDurations: number[] = [];
    const serviceDurations: number[] = [];
    for (const t of tokensRaw) {
      switch (t.status) {
        case 'WAITING':
          counts.waiting += 1;
          break;
        case 'CALLED':
          counts.called += 1;
          break;
        case 'SERVING':
          counts.serving += 1;
          break;
        case 'COMPLETED':
          counts.completed += 1;
          break;
        case 'CANCELLED':
        case 'EXPIRED':
          counts.cancelled += 1;
          break;
        case 'NO_SHOW':
          counts.noShow += 1;
          break;
        case 'SKIPPED':
          counts.skipped += 1;
          break;
        default:
          break;
      }
      if (t.calledAt) {
        waitDurations.push(Math.max(0, (t.calledAt.getTime() - t.joinedAt.getTime()) / 60_000));
      }
      if (t.actualServiceSeconds !== null && t.actualServiceSeconds !== undefined) {
        serviceDurations.push(t.actualServiceSeconds / 60);
      }
    }
    const avg = (values: number[]): number | null =>
      values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : null;
    void now;
    return {
      waiting: counts.waiting,
      called: counts.called,
      serving: counts.serving,
      completedToday: counts.completed,
      cancelledToday: counts.cancelled,
      noShowToday: counts.noShow,
      skippedToday: counts.skipped,
      totalToday: tokensRaw.length,
      avgWaitMinutes: avg(waitDurations),
      avgServiceMinutes: avg(serviceDurations),
    };
  }

  // -------------------------------------------------------------------------
  // Public builders
  // -------------------------------------------------------------------------

  async getBoard(organizationId: string, queueId: string, now = new Date()): Promise<QueueBoard> {
    return this.db.withTenant(organizationId, async (tx) => {
      const ctx = await this.loadQueueContext(tx, organizationId, queueId);
      return this.computeBoard(tx, ctx, serviceDateValue(now, ctx.timezone), now);
    });
  }

  buildQueueListItem(board: QueueBoard): QueueListItem {
    const ctx = board.ctx;
    const linked = board.counters.filter((c) => c.services.some((s) => s.serviceId === ctx.service.id));
    const unlinked = board.counters.filter((c) => c.services.length === 0);
    const servingCounters = linked.length > 0 ? linked.length : unlinked.length;
    return {
      id: ctx.queue.id,
      name: ctx.queue.name,
      publicId: ctx.queue.publicId,
      status: ctx.queue.status as QueueStatusValue,
      priorityPolicy: ctx.queue.priorityPolicy,
      branchId: ctx.branch.id,
      branchName: ctx.branch.name,
      serviceId: ctx.service.id,
      serviceName: ctx.service.name,
      prefix: ctx.service.prefix || ctx.queue.prefix,
      avgDurationMinutes: ctx.service.avgDurationMinutes,
      waiting: board.snapshot.stats.waiting,
      serving: board.snapshot.stats.called + board.snapshot.stats.serving,
      completedToday: board.snapshot.stats.completedToday,
      eta: {
        minMinutes: board.newJoinerEta.minMinutes,
        maxMinutes: board.newJoinerEta.maxMinutes,
        confidence: board.newJoinerEta.confidence,
      },
      counters: servingCounters,
    };
  }

  buildTicketViewFromBoard(
    ctx: QueueContext,
    board: QueueBoard,
    token: TokenRow,
    opts: { canCancel: boolean },
  ): PublicTicketView {
    const fresh = board.rawById.get(token.id) ?? token;
    const entry = board.waiting.find((e) => e.token.id === fresh.id);
    let position: number | null = null;
    let peopleAhead = 0;
    let eta: PublicTicketView['eta'] = null;
    if (fresh.status === 'WAITING') {
      if (entry) {
        position = entry.position;
        peopleAhead = entry.position - 1 + board.inProgress.length;
        eta = {
          minMinutes: entry.eta.minMinutes,
          maxMinutes: entry.eta.maxMinutes,
          confidence: entry.eta.confidence,
          updatedAt: entry.eta.updatedAt,
        };
      } else {
        peopleAhead = board.inProgress.length;
      }
    }
    const nowServing = board.inProgress.slice(0, 12).map((t) => ({
      tokenNumber: t.tokenNumber,
      counterName: t.counter?.name ?? null,
      status: t.status === 'CALLED' ? ('CALLED' as const) : ('SERVING' as const),
    }));
    const canCancel = opts.canCancel && (fresh.status === 'WAITING' || fresh.status === 'CALLED');
    return {
      publicId: fresh.publicId,
      tokenNumber: fresh.tokenNumber,
      status: fresh.status as TokenStatusValue,
      customerName: fresh.customerName,
      serviceName: ctx.service.name,
      branchName: ctx.branch.name,
      branchAddress: [ctx.branch.addressLine, ctx.branch.city, ctx.branch.state, ctx.branch.postalCode]
        .filter(Boolean)
        .join(', '),
      branchPhone: ctx.branch.phone,
      organizationName: ctx.org.name,
      organizationLogoUrl: ctx.org.logoUrl,
      brandColor: this.brandColor(ctx.org),
      queueStatus: ctx.queue.status as QueueStatusValue,
      queuePublicId: ctx.queue.publicId,
      serviceDate: board.serviceDateStr,
      joinedAt: fresh.joinedAt.toISOString(),
      calledAt: this.iso(fresh.calledAt),
      servingStartedAt: this.iso(fresh.servingStartedAt),
      completedAt: this.iso(fresh.completedAt),
      cancelledAt: this.iso(fresh.cancelledAt),
      counterName: fresh.counter?.name ?? null,
      peopleAhead,
      position,
      nowServing,
      eta,
      canCancel,
      estimatedWaitAtJoin: fresh.estimatedWaitAtJoin,
      isDemo: fresh.isDemo,
      serverTime: board.now.toISOString(),
    };
  }

  buildActiveTicketViews(ctx: QueueContext, board: QueueBoard): PublicTicketView[] {
    const views: PublicTicketView[] = [];
    for (const token of board.tokensRaw) {
      if (token.status === 'WAITING' || token.status === 'CALLED' || token.status === 'SERVING') {
        views.push(this.buildTicketViewFromBoard(ctx, board, token, { canCancel: false }));
      }
    }
    return views;
  }

  buildDisplayViewFromBoard(
    ctx: QueueContext,
    board: QueueBoard,
    display: {
      id: string;
      name: string;
      layout: 'CLASSIC' | 'GRID' | 'COMPACT';
      theme: string;
      audioEnabled: boolean;
      showNextCount: number;
    },
    opts: { announcement: DisplayView['announcement']; at: string },
  ): DisplayView {
    const nowServing = board.inProgress.slice(0, 24).map((t) => ({
      tokenNumber: t.tokenNumber,
      counterName: t.counter?.name ?? null,
      status: t.status === 'CALLED' ? ('CALLED' as const) : ('SERVING' as const),
    }));
    return {
      displayId: display.id,
      displayName: display.name,
      layout: display.layout,
      theme: display.theme,
      audioEnabled: display.audioEnabled,
      showNextCount: display.showNextCount,
      organizationName: ctx.org.name,
      organizationLogoUrl: ctx.org.logoUrl,
      brandColor: this.brandColor(ctx.org),
      branchName: ctx.branch.name,
      queueId: ctx.queue.id,
      queueName: ctx.queue.name,
      serviceName: ctx.service.name,
      queueStatus: ctx.queue.status as QueueStatusValue,
      nowServing,
      nextTokens: board.waiting.slice(0, display.showNextCount).map((e) => e.token.tokenNumber),
      lastUpdatedAt: opts.at,
      announcement: opts.announcement,
    };
  }

  // -------------------------------------------------------------------------
  // Counter assignment for calling tokens
  // -------------------------------------------------------------------------

  async resolveCounterForCall(
    tx: Tx,
    ctx: QueueContext,
    params: { counterId?: string | null; serviceId: string; membershipId?: string | null; excludeTokenId?: string | null },
  ): Promise<CounterWithRelations | null> {
    const counters = await this.loadActiveCounters(tx, ctx.org.id, ctx.branch.id);
    const today = serviceDateValue(new Date(), ctx.timezone);
    const busyRows = await tx.queueToken.findMany({
      where: {
        organizationId: ctx.org.id,
        branchId: ctx.branch.id,
        serviceDate: today,
        status: { in: ['CALLED', 'SERVING'] },
        counterId: { not: null },
      },
      select: { id: true, counterId: true },
    });
    const busy = new Set(
      busyRows.filter((r) => r.counterId && r.id !== params.excludeTokenId).map((r) => r.counterId as string),
    );
    const compatible = (c: CounterWithRelations) =>
      c.services.length === 0 || c.services.some((s) => s.serviceId === params.serviceId);

    if (params.counterId) {
      const counter = counters.find((c) => c.id === params.counterId);
      if (!counter) throw new AppException('COUNTER_NOT_FOUND', 'The selected counter was not found in this branch.', 404);
      if (!compatible(counter)) {
        throw new AppException('COUNTER_SERVICE_MISMATCH', `${counter.name} is not configured for this service.`, 409);
      }
      if (busy.has(counter.id)) {
        throw new AppException(
          'COUNTER_BUSY',
          `${counter.name} is currently serving another customer. Complete or skip that token first.`,
          409,
        );
      }
      return counter;
    }

    const candidates = counters.filter((c) => compatible(c) && !busy.has(c.id));
    if (candidates.length === 0) return null;
    if (params.membershipId) {
      const assigned = candidates.find((c) => c.assignments.some((a) => a.membershipId === params.membershipId));
      if (assigned) return assigned;
    }
    const linked = candidates.filter((c) => c.services.some((s) => s.serviceId === params.serviceId));
    return linked[0] ?? candidates[0] ?? null;
  }

  /** Raw rows of tokens currently occupying a counter (any queue in the branch, today). */
  async busyCounterIds(tx: Tx, organizationId: string, branchId: string, timezone: string, excludeTokenId?: string): Promise<Set<string>> {
    const today = serviceDateValue(new Date(), timezone);
    const rows: Array<{ counterId: string | null; id: string }> = await tx.queueToken.findMany({
      where: {
        organizationId,
        branchId,
        serviceDate: today,
        status: { in: ['CALLED', 'SERVING'] },
        counterId: { not: null },
      },
      select: { id: true, counterId: true },
    });
    return new Set(rows.filter((r) => r.counterId && r.id !== excludeTokenId).map((r) => r.counterId as string));
  }
}
