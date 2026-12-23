import { Injectable } from '@nestjs/common';
import { Prisma } from '@queueless/database';
import type { CounterDto } from '@queueless/shared';
import type { CreateCounterInput } from '@queueless/validation';
import { AppException } from '../common/app-exception';
import { allowedBranchIds, assertBranchInScope, type RequestOrg } from '../common/request.types';
import { AuditService, type AuditLogInput } from '../core/audit.service';
import { DatabaseService } from '../core/database.service';
import { PlanLimitsService } from '../organizations/plan-limits.service';

type AuditMeta = Pick<AuditLogInput, 'actorUserId' | 'actorName' | 'ip' | 'userAgent'>;
type UpdateCounterBody = {
  name?: string;
  description?: string;
  isActive?: boolean;
  serviceIds?: string[];
  staffIds?: string[];
};

const counterInclude = {
  branch: { select: { name: true } },
  services: { include: { service: { select: { id: true, name: true, deletedAt: true } } } },
  assignments: { include: { membership: { include: { user: { select: { name: true } } } } } },
} satisfies Prisma.CounterInclude;

type CounterRow = Prisma.CounterGetPayload<{ include: typeof counterInclude }>;

function unique(ids: string[] | undefined): string[] {
  return Array.from(new Set(ids ?? []));
}

@Injectable()
export class CountersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly planLimits: PlanLimitsService,
  ) {}

  private toDto(row: CounterRow): CounterDto {
    const services = row.services
      .filter((cs) => cs.service.deletedAt === null)
      .map((cs) => ({ id: cs.service.id, name: cs.service.name }));
    const staff = row.assignments
      .filter((a) => a.membership.status === 'ACTIVE' || a.membership.status === 'INVITED')
      .map((a) => ({ membershipId: a.membershipId, name: a.membership.user.name }));
    return {
      id: row.id,
      branchId: row.branchId,
      branchName: row.branch.name,
      name: row.name,
      description: row.description,
      isActive: row.isActive,
      serviceIds: services.map((s) => s.id),
      services,
      staffIds: staff.map((s) => s.membershipId),
      staff,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async validateServices(
    tx: Prisma.TransactionClient,
    organizationId: string,
    branchId: string,
    serviceIds: string[],
  ): Promise<string[]> {
    const ids = unique(serviceIds);
    if (ids.length === 0) return [];
    const found = await tx.service.findMany({
      where: { id: { in: ids }, organizationId, branchId, deletedAt: null },
      select: { id: true },
    });
    if (found.length !== ids.length) {
      throw new AppException(
        'VALIDATION_ERROR',
        'One or more selected services are invalid for this branch.',
        400,
        { field: 'serviceIds' },
      );
    }
    return ids;
  }

  private async validateStaff(
    tx: Prisma.TransactionClient,
    organizationId: string,
    staffIds: string[],
  ): Promise<string[]> {
    const ids = unique(staffIds);
    if (ids.length === 0) return [];
    const found = await tx.organizationMembership.findMany({
      where: { id: { in: ids }, organizationId, status: { in: ['ACTIVE', 'INVITED'] } },
      select: { id: true },
    });
    if (found.length !== ids.length) {
      throw new AppException('VALIDATION_ERROR', 'One or more selected staff members are invalid.', 400, {
        field: 'staffIds',
      });
    }
    return ids;
  }

  async listCounters(org: RequestOrg, filter: { branchId?: string } = {}): Promise<CounterDto[]> {
    const scope = allowedBranchIds(org);
    if (filter.branchId) assertBranchInScope(scope, filter.branchId);
    return this.db.withTenant(org.organizationId, async (tx) => {
      const rows = await tx.counter.findMany({
        where: {
          organizationId: org.organizationId,
          deletedAt: null,
          ...(scope !== null ? { branchId: { in: scope } } : {}),
          ...(filter.branchId ? { branchId: filter.branchId } : {}),
        },
        include: counterInclude,
        orderBy: [{ createdAt: 'asc' }],
      });
      return rows.map((row) => this.toDto(row));
    });
  }

  async createCounter(org: RequestOrg, input: CreateCounterInput, meta: AuditMeta): Promise<CounterDto> {
    const scope = allowedBranchIds(org);
    assertBranchInScope(scope, input.branchId);
    return this.db.withTenant(org.organizationId, async (tx) => {
      const branch = await tx.branch.findFirst({
        where: { id: input.branchId, organizationId: org.organizationId, deletedAt: null },
        select: { id: true },
      });
      if (!branch) throw new AppException('BRANCH_NOT_FOUND', 'Branch not found.', 404);

      await this.planLimits.assertCanAddCounter(tx, org.organizationId);

      const serviceIds = await this.validateServices(tx, org.organizationId, input.branchId, input.serviceIds ?? []);
      const staffIds = await this.validateStaff(tx, org.organizationId, input.staffIds ?? []);

      const counter = await tx.counter.create({
        data: {
          organizationId: org.organizationId,
          branchId: input.branchId,
          name: input.name,
          description: input.description?.trim() || null,
          services: {
            create: serviceIds.map((serviceId) => ({ organizationId: org.organizationId, serviceId })),
          },
          assignments: {
            create: staffIds.map((membershipId) => ({ organizationId: org.organizationId, membershipId })),
          },
        },
        include: counterInclude,
      });

      await this.audit.log({
        tx,
        organizationId: org.organizationId,
        actorUserId: meta.actorUserId,
        actorName: meta.actorName,
        action: 'counter.created',
        entityType: 'counter',
        entityId: counter.id,
        metadata: { name: counter.name },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });

      return this.toDto(counter);
    });
  }

  async updateCounter(org: RequestOrg, counterId: string, input: UpdateCounterBody, meta: AuditMeta): Promise<CounterDto> {
    const scope = allowedBranchIds(org);
    return this.db.withTenant(org.organizationId, async (tx) => {
      const existing = await tx.counter.findFirst({
        where: { id: counterId, organizationId: org.organizationId, deletedAt: null },
        select: { id: true, branchId: true },
      });
      if (!existing) throw new AppException('COUNTER_NOT_FOUND', 'Counter not found.', 404);
      assertBranchInScope(scope, existing.branchId);

      const data: Prisma.CounterUpdateInput = {};
      if (input.name !== undefined) data.name = input.name;
      if (input.description !== undefined) data.description = input.description.trim() || null;
      if (input.isActive !== undefined) data.isActive = input.isActive;
      if (Object.keys(data).length > 0) {
        await tx.counter.update({ where: { id: counterId }, data });
      }

      if (input.serviceIds !== undefined) {
        const serviceIds = await this.validateServices(tx, org.organizationId, existing.branchId, input.serviceIds);
        await tx.counterService.deleteMany({ where: { counterId } });
        if (serviceIds.length > 0) {
          await tx.counterService.createMany({
            data: serviceIds.map((serviceId) => ({ organizationId: org.organizationId, counterId, serviceId })),
            skipDuplicates: true,
          });
        }
      }

      if (input.staffIds !== undefined) {
        const staffIds = await this.validateStaff(tx, org.organizationId, input.staffIds);
        await tx.counterAssignment.deleteMany({ where: { counterId } });
        if (staffIds.length > 0) {
          await tx.counterAssignment.createMany({
            data: staffIds.map((membershipId) => ({ organizationId: org.organizationId, counterId, membershipId })),
            skipDuplicates: true,
          });
        }
      }

      const updated = await tx.counter.findUniqueOrThrow({ where: { id: counterId }, include: counterInclude });

      await this.audit.log({
        tx,
        organizationId: org.organizationId,
        actorUserId: meta.actorUserId,
        actorName: meta.actorName,
        action: 'counter.updated',
        entityType: 'counter',
        entityId: counterId,
        metadata: { fields: Object.keys(input) },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });

      return this.toDto(updated);
    });
  }

  async deleteCounter(org: RequestOrg, counterId: string, meta: AuditMeta): Promise<{ ok: true }> {
    const scope = allowedBranchIds(org);
    return this.db.withTenant(org.organizationId, async (tx) => {
      const existing = await tx.counter.findFirst({
        where: { id: counterId, organizationId: org.organizationId, deletedAt: null },
        select: { id: true, branchId: true, name: true },
      });
      if (!existing) throw new AppException('COUNTER_NOT_FOUND', 'Counter not found.', 404);
      assertBranchInScope(scope, existing.branchId);

      const activeTokens = await tx.queueToken.count({
        where: { organizationId: org.organizationId, counterId, status: { in: ['CALLED', 'SERVING'] } },
      });
      if (activeTokens > 0) {
        throw new AppException(
          'COUNTER_HAS_ACTIVE_TOKENS',
          'This counter is currently serving customers. Complete or transfer them before deleting the counter.',
          409,
          { activeTokens },
        );
      }

      await tx.counter.update({
        where: { id: counterId },
        data: { deletedAt: new Date(), isActive: false },
      });
      await tx.counterAssignment.deleteMany({ where: { counterId } });

      await this.audit.log({
        tx,
        organizationId: org.organizationId,
        actorUserId: meta.actorUserId,
        actorName: meta.actorName,
        action: 'counter.deleted',
        entityType: 'counter',
        entityId: counterId,
        metadata: { name: existing.name },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });

      return { ok: true as const };
    });
  }
}
