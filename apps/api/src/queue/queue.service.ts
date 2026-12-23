import { Injectable } from '@nestjs/common';
import type { Prisma, Tx } from '@queueless/database';
import {
  serviceDateValue,
  type Paginated,
  type QueueListItem,
  type QueueStatusValue,
  type StaffQueueSnapshot,
  type StaffQueueToken,
  type TokenStatusValue,
} from '@queueless/shared';
import { AppException } from '../common/app-exception';
import { allowedBranchIds, assertBranchInScope, type RequestOrg } from '../common/request.types';
import { DatabaseService } from '../core/database.service';
import { QueueViewService } from './queue-view.service';
import type { QueueContext } from './queue.types';

export interface QueueTokenListRow extends StaffQueueToken {
  queueId: string;
  branchId: string;
  serviceId: string;
  queueName: string | null;
  branchName: string | null;
  serviceName: string | null;
}

export interface TokenTimelineEntry {
  id: string;
  type: string;
  actorType: string;
  actorName: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface TokenDetail {
  token: QueueTokenListRow;
  timeline: TokenTimelineEntry[];
}

const TOKEN_INCLUDE = {
  counter: { select: { name: true } },
  queue: { select: { name: true } },
  branch: { select: { name: true } },
  service: { select: { name: true } },
} satisfies Prisma.QueueTokenInclude;

@Injectable()
export class QueueService {
  constructor(
    private readonly db: DatabaseService,
    private readonly view: QueueViewService,
  ) {}

  private async tenantTimezone(tx: Tx, organizationId: string): Promise<string> {
    const org = await tx.organization.findFirst({ where: { id: organizationId }, select: { timezone: true } });
    return org?.timezone || 'Asia/Kolkata';
  }

  private toListRow(
    row: Prisma.QueueTokenGetPayload<{ include: typeof TOKEN_INCLUDE }>,
    now: Date,
    extras: { position?: number | null; eta?: { minMinutes: number; maxMinutes: number } | null } = {},
  ): QueueTokenListRow {
    const dto = this.view.mapToken(row, now, { position: extras.position ?? null, eta: extras.eta ?? null });
    return {
      ...dto,
      queueId: row.queueId,
      branchId: row.branchId,
      serviceId: row.serviceId,
      queueName: row.queue?.name ?? null,
      branchName: row.branch?.name ?? null,
      serviceName: row.service?.name ?? null,
    };
  }

  // -------------------------------------------------------------------------
  // Queues
  // -------------------------------------------------------------------------

  async listQueues(
    organizationId: string,
    org: RequestOrg,
    query: { branchId?: string; status?: 'OPEN' | 'PAUSED' | 'CLOSED' },
  ): Promise<QueueListItem[]> {
    const scope = allowedBranchIds(org);
    if (query.branchId) assertBranchInScope(scope, query.branchId);
    return this.db.withTenant(organizationId, async (tx) => {
      const queues = await tx.queue.findMany({
        where: {
          organizationId,
          ...(query.branchId ? { branchId: query.branchId } : scope !== null ? { branchId: { in: scope } } : {}),
          ...(query.status ? { status: query.status } : {}),
          branch: { deletedAt: null },
          service: { deletedAt: null },
        },
        select: { id: true, branchId: true },
        orderBy: [{ createdAt: 'asc' }],
      });
      const now = new Date();
      const items: QueueListItem[] = [];
      for (const q of queues) {
        const ctx = await this.view.loadQueueContext(tx, organizationId, q.id);
        const board = await this.view.computeBoard(tx, ctx, serviceDateValue(now, ctx.timezone), now);
        items.push(this.view.buildQueueListItem(board));
      }
      return items;
    });
  }

  async getQueueSnapshot(organizationId: string, queueId: string, org: RequestOrg): Promise<StaffQueueSnapshot> {
    const scope = allowedBranchIds(org);
    return this.db.withTenant(organizationId, async (tx) => {
      const ctx = await this.view.loadQueueContext(tx, organizationId, queueId);
      assertBranchInScope(scope, ctx.branch.id);
      const now = new Date();
      const board = await this.view.computeBoard(tx, ctx, serviceDateValue(now, ctx.timezone), now);
      return board.snapshot;
    });
  }

  /** Load a queue context and verify branch scope. */
  async scopedQueueContext(organizationId: string, queueId: string, org: RequestOrg): Promise<QueueContext> {
    const scope = allowedBranchIds(org);
    return this.db.withTenant(organizationId, async (tx) => {
      const ctx = await this.view.loadQueueContext(tx, organizationId, queueId);
      assertBranchInScope(scope, ctx.branch.id);
      return ctx;
    });
  }

  // -------------------------------------------------------------------------
  // Queue tokens
  // -------------------------------------------------------------------------

  async listQueueTokens(
    organizationId: string,
    queueId: string,
    org: RequestOrg,
    query: {
      date?: string;
      status?: TokenStatusValue;
      search?: string;
      page: number;
      pageSize: number;
    },
  ): Promise<Paginated<QueueTokenListRow>> {
    const scope = allowedBranchIds(org);
    return this.db.withTenant(organizationId, async (tx) => {
      const ctx = await this.view.loadQueueContext(tx, organizationId, queueId);
      assertBranchInScope(scope, ctx.branch.id);
      const now = new Date();
      const serviceDate = query.date ? new Date(`${query.date}T00:00:00.000Z`) : serviceDateValue(now, ctx.timezone);
      const where: Prisma.QueueTokenWhereInput = {
        organizationId,
        queueId,
        serviceDate,
        ...(query.status ? { status: query.status } : {}),
        ...(query.search
          ? {
              OR: [
                { tokenNumber: { contains: query.search, mode: 'insensitive' } },
                { customerName: { contains: query.search, mode: 'insensitive' } },
                { customerPhone: { contains: query.search, mode: 'insensitive' } },
                { publicId: { contains: query.search, mode: 'insensitive' } },
              ],
            }
          : {}),
      };
      const [total, rows] = await Promise.all([
        tx.queueToken.count({ where }),
        tx.queueToken.findMany({
          where,
          include: TOKEN_INCLUDE,
          orderBy: [{ joinedAt: 'desc' }, { sequence: 'desc' }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);
      // Compute displayed positions for waiting tokens from the live board.
      const board = await this.view.computeBoard(tx, ctx, serviceDate, now);
      const items = rows.map((row) => {
        const waitingEntry = board.waiting.find((w) => w.token.id === row.id);
        return this.toListRow(row, now, {
          position: waitingEntry?.position ?? null,
          eta: waitingEntry ? { minMinutes: waitingEntry.eta.minMinutes, maxMinutes: waitingEntry.eta.maxMinutes } : null,
        });
      });
      return {
        items,
        total,
        page: query.page,
        pageSize: query.pageSize,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      };
    });
  }

  // -------------------------------------------------------------------------
  // Tokens across queues
  // -------------------------------------------------------------------------

  async listTokens(
    organizationId: string,
    org: RequestOrg,
    query: {
      date?: string;
      branchId?: string;
      queueId?: string;
      status?: TokenStatusValue;
      search?: string;
      page: number;
      pageSize: number;
    },
  ): Promise<Paginated<QueueTokenListRow>> {
    const scope = allowedBranchIds(org);
    if (query.branchId) assertBranchInScope(scope, query.branchId);
    return this.db.withTenant(organizationId, async (tx) => {
      const now = new Date();
      let serviceDate: Date;
      if (query.date) {
        serviceDate = new Date(`${query.date}T00:00:00.000Z`);
      } else if (query.queueId) {
        const ctx = await this.view.loadQueueContext(tx, organizationId, query.queueId);
        assertBranchInScope(scope, ctx.branch.id);
        serviceDate = serviceDateValue(now, ctx.timezone);
      } else {
        serviceDate = serviceDateValue(now, await this.tenantTimezone(tx, organizationId));
      }
      const where: Prisma.QueueTokenWhereInput = {
        organizationId,
        serviceDate,
        ...(query.queueId ? { queueId: query.queueId } : {}),
        ...(query.branchId
          ? { branchId: query.branchId }
          : scope !== null
            ? { branchId: { in: scope } }
            : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.search
          ? {
              OR: [
                { tokenNumber: { contains: query.search, mode: 'insensitive' } },
                { customerName: { contains: query.search, mode: 'insensitive' } },
                { customerPhone: { contains: query.search, mode: 'insensitive' } },
                { publicId: { contains: query.search, mode: 'insensitive' } },
              ],
            }
          : {}),
      };
      const [total, rows] = await Promise.all([
        tx.queueToken.count({ where }),
        tx.queueToken.findMany({
          where,
          include: TOKEN_INCLUDE,
          orderBy: [{ joinedAt: 'desc' }, { sequence: 'desc' }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);
      return {
        items: rows.map((row) => this.toListRow(row, now)),
        total,
        page: query.page,
        pageSize: query.pageSize,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      };
    });
  }

  async getTokenDetail(organizationId: string, tokenId: string, org: RequestOrg): Promise<TokenDetail> {
    const scope = allowedBranchIds(org);
    return this.db.withTenant(organizationId, async (tx) => {
      const row = await tx.queueToken.findFirst({
        where: { id: tokenId, organizationId },
        include: TOKEN_INCLUDE,
      });
      if (!row) throw new AppException('TOKEN_NOT_FOUND', 'Token not found.', 404);
      assertBranchInScope(scope, row.branchId);
      const events = await tx.queueEvent.findMany({
        where: { organizationId, tokenId },
        orderBy: { createdAt: 'asc' },
        take: 100,
      });
      return {
        token: this.toListRow(row, new Date()),
        timeline: events.map((e) => ({
          id: e.id,
          type: e.type,
          actorType: e.actorType,
          actorName: e.actorName,
          metadata: (e.metadata ?? {}) as Record<string, unknown>,
          createdAt: e.createdAt.toISOString(),
        })),
      };
    });
  }
}
