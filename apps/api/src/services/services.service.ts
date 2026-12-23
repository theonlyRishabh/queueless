import { Injectable } from '@nestjs/common';
import { Prisma } from '@queueless/database';
import type { QueueStatusValue, ServiceDto } from '@queueless/shared';
import type { CreateServiceInput } from '@queueless/validation';
import { AppException } from '../common/app-exception';
import { allowedBranchIds, assertBranchInScope, type RequestOrg } from '../common/request.types';
import { AuditService, type AuditLogInput } from '../core/audit.service';
import { CryptoService } from '../core/crypto.service';
import { DatabaseService } from '../core/database.service';

type AuditMeta = Pick<AuditLogInput, 'actorUserId' | 'actorName' | 'ip' | 'userAgent'>;
type UpdateServiceBody = {
  name?: string;
  description?: string;
  prefix?: string;
  color?: string;
  avgDurationMinutes?: number;
  priorityEnabled?: boolean;
  maxDailyTokens?: number | null;
  isActive?: boolean;
};

const serviceInclude = {
  branch: { select: { id: true, name: true } },
  queue: { select: { id: true, name: true, publicId: true, status: true, priorityPolicy: true } },
} satisfies Prisma.ServiceInclude;

type ServiceRow = Prisma.ServiceGetPayload<{ include: typeof serviceInclude }>;

@Injectable()
export class ServicesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
  ) {}

  private toDto(row: ServiceRow): ServiceDto {
    if (!row.queue) {
      throw new AppException('QUEUE_NOT_FOUND', 'The queue for this service could not be found.', 409);
    }
    return {
      id: row.id,
      branchId: row.branchId,
      branchName: row.branch.name,
      name: row.name,
      description: row.description,
      prefix: row.prefix,
      color: row.color,
      avgDurationMinutes: row.avgDurationMinutes,
      priorityEnabled: row.priorityEnabled,
      maxDailyTokens: row.maxDailyTokens,
      isActive: row.isActive,
      queue: {
        id: row.queue.id,
        name: row.queue.name,
        publicId: row.queue.publicId,
        status: row.queue.status as QueueStatusValue,
        priorityPolicy: row.queue.priorityPolicy,
      },
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listServices(org: RequestOrg, filter: { branchId?: string } = {}): Promise<ServiceDto[]> {
    const scope = allowedBranchIds(org);
    if (filter.branchId) assertBranchInScope(scope, filter.branchId);
    return this.db.withTenant(org.organizationId, async (tx) => {
      const rows = await tx.service.findMany({
        where: {
          organizationId: org.organizationId,
          deletedAt: null,
          ...(scope !== null ? { branchId: { in: scope } } : {}),
          ...(filter.branchId ? { branchId: filter.branchId } : {}),
        },
        include: serviceInclude,
        orderBy: [{ createdAt: 'asc' }],
      });
      return rows.map((row) => this.toDto(row));
    });
  }

  async createService(org: RequestOrg, input: CreateServiceInput, meta: AuditMeta): Promise<ServiceDto> {
    const scope = allowedBranchIds(org);
    assertBranchInScope(scope, input.branchId);
    return this.db.withTenant(org.organizationId, async (tx) => {
      const branch = await tx.branch.findFirst({
        where: { id: input.branchId, organizationId: org.organizationId, deletedAt: null },
        select: { id: true, name: true },
      });
      if (!branch) throw new AppException('BRANCH_NOT_FOUND', 'Branch not found.', 404);

      let queuePublicId = '';
      for (let attempt = 0; attempt < 5; attempt++) {
        const candidate = `q_${this.crypto.randomId(10)}`;
        const exists = await tx.queue.findUnique({ where: { publicId: candidate }, select: { id: true } });
        if (!exists) {
          queuePublicId = candidate;
          break;
        }
      }
      if (!queuePublicId) throw new AppException('CONFLICT', 'Could not allocate a queue identifier. Please try again.', 409);

      const priorityEnabled = input.priorityEnabled ?? false;
      const created = await tx.service.create({
        data: {
          organizationId: org.organizationId,
          branchId: input.branchId,
          name: input.name,
          description: input.description?.trim() || null,
          prefix: input.prefix || 'Q',
          color: input.color ?? null,
          avgDurationMinutes: input.avgDurationMinutes ?? 10,
          priorityEnabled,
          maxDailyTokens: input.maxDailyTokens ?? null,
          isActive: true,
        },
      });
      await tx.queue.create({
        data: {
          organizationId: org.organizationId,
          branchId: input.branchId,
          serviceId: created.id,
          name: input.name,
          publicId: queuePublicId,
          prefix: input.prefix || 'Q',
          status: 'OPEN',
          priorityPolicy: priorityEnabled ? 'PRIORITY' : 'FCFS',
          settings: { autoCallNext: true },
        },
      });
      const row = await tx.service.findUniqueOrThrow({ where: { id: created.id }, include: serviceInclude });

      await this.audit.log({
        tx,
        organizationId: org.organizationId,
        actorUserId: meta.actorUserId,
        actorName: meta.actorName,
        action: 'service.created',
        entityType: 'service',
        entityId: created.id,
        metadata: { name: created.name, branchName: branch.name },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });

      return this.toDto(row);
    });
  }

  async updateService(org: RequestOrg, serviceId: string, input: UpdateServiceBody, meta: AuditMeta): Promise<ServiceDto> {
    const scope = allowedBranchIds(org);
    return this.db.withTenant(org.organizationId, async (tx) => {
      const existing = await tx.service.findFirst({
        where: { id: serviceId, organizationId: org.organizationId, deletedAt: null },
        select: { id: true, branchId: true },
      });
      if (!existing) throw new AppException('SERVICE_NOT_FOUND', 'Service not found.', 404);
      assertBranchInScope(scope, existing.branchId);

      const data: Prisma.ServiceUpdateInput = {};
      if (input.name !== undefined) data.name = input.name;
      if (input.description !== undefined) data.description = input.description.trim() || null;
      if (input.prefix !== undefined) data.prefix = input.prefix;
      if (input.color !== undefined) data.color = input.color;
      if (input.avgDurationMinutes !== undefined) data.avgDurationMinutes = input.avgDurationMinutes;
      if (input.priorityEnabled !== undefined) data.priorityEnabled = input.priorityEnabled;
      if (input.maxDailyTokens !== undefined) data.maxDailyTokens = input.maxDailyTokens;
      if (input.isActive !== undefined) data.isActive = input.isActive;

      if (Object.keys(data).length > 0) {
        await tx.service.update({ where: { id: serviceId }, data });
      }

      const queueData: Prisma.QueueUpdateManyMutationInput = {};
      if (input.name !== undefined) queueData.name = input.name;
      if (input.prefix !== undefined) queueData.prefix = input.prefix;
      if (input.priorityEnabled !== undefined) queueData.priorityPolicy = input.priorityEnabled ? 'PRIORITY' : 'FCFS';
      if (Object.keys(queueData).length > 0) {
        await tx.queue.updateMany({ where: { organizationId: org.organizationId, serviceId }, data: queueData });
      }

      const row = await tx.service.findUniqueOrThrow({ where: { id: serviceId }, include: serviceInclude });

      await this.audit.log({
        tx,
        organizationId: org.organizationId,
        actorUserId: meta.actorUserId,
        actorName: meta.actorName,
        action: 'service.updated',
        entityType: 'service',
        entityId: serviceId,
        metadata: { fields: Object.keys(input) },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });

      return this.toDto(row);
    });
  }

  async deleteService(org: RequestOrg, serviceId: string, meta: AuditMeta): Promise<{ ok: true }> {
    const scope = allowedBranchIds(org);
    return this.db.withTenant(org.organizationId, async (tx) => {
      const existing = await tx.service.findFirst({
        where: { id: serviceId, organizationId: org.organizationId, deletedAt: null },
        select: { id: true, branchId: true, name: true },
      });
      if (!existing) throw new AppException('SERVICE_NOT_FOUND', 'Service not found.', 404);
      assertBranchInScope(scope, existing.branchId);

      const activeTokens = await tx.queueToken.count({
        where: { organizationId: org.organizationId, serviceId, status: { in: ['WAITING', 'CALLED', 'SERVING'] } },
      });
      if (activeTokens > 0) {
        throw new AppException(
          'SERVICE_HAS_ACTIVE_TOKENS',
          'This service still has active tokens. Complete or cancel them before deleting the service.',
          409,
          { activeTokens },
        );
      }

      const now = new Date();
      await tx.service.update({ where: { id: serviceId }, data: { deletedAt: now, isActive: false } });
      await tx.queue.updateMany({
        where: { organizationId: org.organizationId, serviceId },
        data: { status: 'CLOSED', closedAt: now },
      });
      await tx.counterService.deleteMany({ where: { organizationId: org.organizationId, serviceId } });

      await this.audit.log({
        tx,
        organizationId: org.organizationId,
        actorUserId: meta.actorUserId,
        actorName: meta.actorName,
        action: 'service.deleted',
        entityType: 'service',
        entityId: serviceId,
        metadata: { name: existing.name },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });

      return { ok: true as const };
    });
  }
}
