import { Injectable } from '@nestjs/common';
import { Prisma } from '@queueless/database';
import { serviceDateValue, type DisplayView, type DisplayDeviceDto } from '@queueless/shared';
import type { createDisplaySchema } from '@queueless/validation';
import type { z } from 'zod';
import { AppException } from '../common/app-exception';
import { allowedBranchIds, assertBranchInScope, type RequestOrg } from '../common/request.types';
import { AuditService, type AuditLogInput } from '../core/audit.service';
import { CryptoService } from '../core/crypto.service';
import { DatabaseService } from '../core/database.service';
import { readOrgSettings } from '../organizations/org-settings';

type AuditMeta = Pick<AuditLogInput, 'actorUserId' | 'actorName' | 'ip' | 'userAgent'>;
type CreateDisplayBody = z.infer<typeof createDisplaySchema>;
type UpdateDisplayBody = {
  name?: string;
  queueId?: string;
  layout?: 'CLASSIC' | 'GRID' | 'COMPACT';
  theme?: 'dark' | 'light';
  showNextCount?: number;
  audioEnabled?: boolean;
  isActive?: boolean;
};

const displayInclude = {
  branch: { select: { name: true } },
  queue: { select: { name: true } },
} satisfies Prisma.DisplayDeviceInclude;

type DisplayRow = Prisma.DisplayDeviceGetPayload<{ include: typeof displayInclude }>;

function toDto(row: DisplayRow): DisplayDeviceDto {
  return {
    id: row.id,
    branchId: row.branchId,
    branchName: row.branch.name,
    queueId: row.queueId,
    queueName: row.queue?.name ?? null,
    name: row.name,
    publicDisplayId: row.publicDisplayId,
    layout: row.layout as DisplayDeviceDto['layout'],
    theme: row.theme,
    showNextCount: row.showNextCount,
    audioEnabled: row.audioEnabled,
    isActive: row.isActive,
    lastSeenAt: row.lastSeenAt ? row.lastSeenAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class DisplaysService {
  constructor(
    private readonly db: DatabaseService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
  ) {}

  async listDisplays(org: RequestOrg): Promise<DisplayDeviceDto[]> {
    const scope = allowedBranchIds(org);
    return this.db.withTenant(org.organizationId, async (tx) => {
      const rows = await tx.displayDevice.findMany({
        where: {
          organizationId: org.organizationId,
          revokedAt: null,
          ...(scope !== null ? { branchId: { in: scope } } : {}),
        },
        include: displayInclude,
        orderBy: { createdAt: 'asc' },
      });
      return rows.map(toDto);
    });
  }

  private async resolveQueueForBranch(
    tx: Prisma.TransactionClient,
    organizationId: string,
    branchId: string,
    queueId: string,
  ): Promise<{ id: string }> {
    const queue = await tx.queue.findFirst({
      where: { id: queueId, organizationId, branchId },
      select: { id: true },
    });
    if (!queue) throw new AppException('QUEUE_NOT_FOUND', 'Queue not found in the selected branch.', 404);
    return queue;
  }

  async createDisplay(org: RequestOrg, input: CreateDisplayBody, meta: AuditMeta): Promise<DisplayDeviceDto> {
    const scope = allowedBranchIds(org);
    assertBranchInScope(scope, input.branchId);
    return this.db.withTenant(org.organizationId, async (tx) => {
      const branch = await tx.branch.findFirst({
        where: { id: input.branchId, organizationId: org.organizationId, deletedAt: null },
        select: { id: true, name: true },
      });
      if (!branch) throw new AppException('BRANCH_NOT_FOUND', 'Branch not found.', 404);
      await this.resolveQueueForBranch(tx, org.organizationId, input.branchId, input.queueId);

      let publicDisplayId = '';
      for (let attempt = 0; attempt < 5; attempt++) {
        const candidate = `disp_${this.crypto.randomId(12)}`;
        const exists = await tx.displayDevice.findUnique({ where: { publicDisplayId: candidate }, select: { id: true } });
        if (!exists) {
          publicDisplayId = candidate;
          break;
        }
      }
      if (!publicDisplayId) throw new AppException('CONFLICT', 'Could not allocate a display identifier. Please try again.', 409);

      const created = await tx.displayDevice.create({
        data: {
          organizationId: org.organizationId,
          branchId: input.branchId,
          queueId: input.queueId,
          name: input.name,
          publicDisplayId,
          layout: input.layout,
          theme: input.theme,
          showNextCount: input.showNextCount,
          audioEnabled: input.audioEnabled,
          isActive: true,
        },
        include: displayInclude,
      });

      await this.audit.log({
        tx,
        organizationId: org.organizationId,
        actorUserId: meta.actorUserId,
        actorName: meta.actorName,
        action: 'display.created',
        entityType: 'display_device',
        entityId: created.id,
        metadata: { name: created.name, branchName: branch.name },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });

      return toDto(created);
    });
  }

  async updateDisplay(org: RequestOrg, displayId: string, input: UpdateDisplayBody, meta: AuditMeta): Promise<DisplayDeviceDto> {
    const scope = allowedBranchIds(org);
    return this.db.withTenant(org.organizationId, async (tx) => {
      const existing = await tx.displayDevice.findFirst({
        where: { id: displayId, organizationId: org.organizationId, revokedAt: null },
      });
      if (!existing) throw new AppException('DISPLAY_NOT_FOUND', 'Display not found.', 404);
      assertBranchInScope(scope, existing.branchId);

      if (input.queueId !== undefined) {
        await this.resolveQueueForBranch(tx, org.organizationId, existing.branchId, input.queueId);
      }

      const data: Prisma.DisplayDeviceUpdateInput = {};
      if (input.name !== undefined) data.name = input.name;
      if (input.queueId !== undefined) data.queue = { connect: { id: input.queueId } };
      if (input.layout !== undefined) data.layout = input.layout;
      if (input.theme !== undefined) data.theme = input.theme;
      if (input.showNextCount !== undefined) data.showNextCount = input.showNextCount;
      if (input.audioEnabled !== undefined) data.audioEnabled = input.audioEnabled;
      if (input.isActive !== undefined) data.isActive = input.isActive;

      if (Object.keys(data).length > 0) {
        await tx.displayDevice.update({ where: { id: displayId }, data });
      }
      const updated = await tx.displayDevice.findUniqueOrThrow({ where: { id: displayId }, include: displayInclude });

      await this.audit.log({
        tx,
        organizationId: org.organizationId,
        actorUserId: meta.actorUserId,
        actorName: meta.actorName,
        action: 'display.updated',
        entityType: 'display_device',
        entityId: displayId,
        metadata: { fields: Object.keys(input) },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });

      return toDto(updated);
    });
  }

  async deleteDisplay(org: RequestOrg, displayId: string, meta: AuditMeta): Promise<{ ok: true }> {
    const scope = allowedBranchIds(org);
    return this.db.withTenant(org.organizationId, async (tx) => {
      const existing = await tx.displayDevice.findFirst({
        where: { id: displayId, organizationId: org.organizationId, revokedAt: null },
        select: { id: true, branchId: true, name: true },
      });
      if (!existing) throw new AppException('DISPLAY_NOT_FOUND', 'Display not found.', 404);
      assertBranchInScope(scope, existing.branchId);

      await tx.displayDevice.update({
        where: { id: displayId },
        data: { isActive: false, revokedAt: new Date() },
      });
      await this.audit.log({
        tx,
        organizationId: org.organizationId,
        actorUserId: meta.actorUserId,
        actorName: meta.actorName,
        action: 'display.deleted',
        entityType: 'display_device',
        entityId: displayId,
        metadata: { name: existing.name },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
      return { ok: true as const };
    });
  }

  // -------------------------------------------------------------------------
  // Public (unauthenticated) display player endpoints
  // -------------------------------------------------------------------------

  async getPublicDisplayView(publicDisplayId: string): Promise<DisplayView> {
    const now = new Date();
    const view = await this.db.withSystem(async (tx) => {
      const display = await tx.displayDevice.findUnique({
        where: { publicDisplayId },
        include: {
          organization: { select: { name: true, logoUrl: true, settings: true } },
          branch: { select: { name: true, timezone: true } },
          queue: { include: { service: { select: { name: true } } } },
        },
      });
      if (!display || display.revokedAt || !display.isActive) {
        throw new AppException('DISPLAY_NOT_FOUND', 'This display is not active. Please contact the business.', 404);
      }
      if (!display.queue) {
        throw new AppException('DISPLAY_NOT_CONFIGURED', 'This display is not linked to a queue yet.', 404);
      }
      const queue = display.queue;
      const serviceDate = serviceDateValue(now, display.branch.timezone);
      const activeTokens = await tx.queueToken.findMany({
        where: {
          organizationId: display.organizationId,
          queueId: queue.id,
          serviceDate,
          status: { in: ['CALLED', 'SERVING'] },
        },
        orderBy: [{ calledAt: 'asc' }],
        take: 12,
        include: { counter: { select: { name: true } } },
      });
      const waiting = await tx.queueToken.findMany({
        where: {
          organizationId: display.organizationId,
          queueId: queue.id,
          serviceDate,
          status: 'WAITING',
        },
        orderBy: [{ priority: 'desc' }, { joinedAt: 'asc' }],
        take: display.showNextCount,
        select: { tokenNumber: true },
      });
      return {
        displayId: display.id,
        displayName: display.name,
        layout: display.layout as DisplayView['layout'],
        theme: display.theme,
        audioEnabled: display.audioEnabled,
        showNextCount: display.showNextCount,
        organizationName: display.organization.name,
        organizationLogoUrl: display.organization.logoUrl,
        brandColor: readOrgSettings(display.organization.settings).brandColor,
        branchName: display.branch.name,
        queueId: queue.id,
        queueName: queue.name,
        serviceName: queue.service.name,
        queueStatus: queue.status as DisplayView['queueStatus'],
        nowServing: activeTokens.map((t) => ({
          tokenNumber: t.tokenNumber,
          counterName: t.counter?.name ?? null,
          status: t.status as 'CALLED' | 'SERVING',
        })),
        nextTokens: waiting.map((t) => t.tokenNumber),
        lastUpdatedAt: now.toISOString(),
        announcement: null,
      } satisfies DisplayView;
    });

    await this.db
      .withSystem((tx) =>
        tx.displayDevice.updateMany({
          where: { publicDisplayId, revokedAt: null },
          data: { lastSeenAt: now },
        }),
      )
      .catch(() => undefined);

    return view;
  }

  async heartbeat(publicDisplayId: string): Promise<{ ok: true; serverTime: string }> {
    const now = new Date();
    const updated = await this.db.withSystem((tx) =>
      tx.displayDevice.updateMany({
        where: { publicDisplayId, revokedAt: null, isActive: true },
        data: { lastSeenAt: now },
      }),
    );
    if (updated.count === 0) throw new AppException('DISPLAY_NOT_FOUND', 'This display is not active.', 404);
    return { ok: true as const, serverTime: now.toISOString() };
  }
}
