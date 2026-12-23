import { Injectable } from '@nestjs/common';
import { Prisma } from '@queueless/database';
import type { BranchDto, OperatingHourDto } from '@queueless/shared';
import type { CreateBranchInput, UpdateBranchInput } from '@queueless/validation';
import { AppException } from '../common/app-exception';
import { allowedBranchIds, assertBranchInScope, type RequestOrg } from '../common/request.types';
import { AuditService, type AuditLogInput } from '../core/audit.service';
import { CryptoService } from '../core/crypto.service';
import { DatabaseService } from '../core/database.service';
import { PlanLimitsService } from '../organizations/plan-limits.service';

type OperatingHourInputShape = { dayOfWeek: number; openTime: string; closeTime: string; isClosed: boolean };
type AuditMeta = Pick<AuditLogInput, 'actorUserId' | 'actorName' | 'ip' | 'userAgent'>;

const branchInclude = {
  operatingHours: { orderBy: { dayOfWeek: 'asc' } },
  _count: {
    select: {
      services: { where: { deletedAt: null } },
      counters: { where: { deletedAt: null } },
      staffAssignments: true,
    },
  },
} satisfies Prisma.BranchInclude;

type BranchRow = Prisma.BranchGetPayload<{ include: typeof branchInclude }>;

export function defaultOperatingHours(): OperatingHourInputShape[] {
  return [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
    dayOfWeek,
    openTime: '09:00',
    closeTime: '18:00',
    isClosed: dayOfWeek === 0,
  }));
}

function toHourDto(h: { dayOfWeek: number; openTime: string; closeTime: string; isClosed: boolean }): OperatingHourDto {
  return { dayOfWeek: h.dayOfWeek, openTime: h.openTime, closeTime: h.closeTime, isClosed: h.isClosed };
}

function sortHours<T extends { dayOfWeek: number }>(hours: T[]): T[] {
  return [...hours].sort((a, b) => a.dayOfWeek - b.dayOfWeek);
}

@Injectable()
export class BranchesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly planLimits: PlanLimitsService,
  ) {}

  private toDto(row: BranchRow): BranchDto {
    return {
      id: row.id,
      name: row.name,
      code: row.code,
      addressLine: row.addressLine,
      city: row.city,
      state: row.state,
      country: row.country,
      postalCode: row.postalCode,
      phone: row.phone,
      email: row.email,
      timezone: row.timezone,
      publicId: row.publicId,
      isActive: row.isActive,
      operatingHours: sortHours(row.operatingHours).map(toHourDto),
      serviceCount: row._count.services,
      counterCount: row._count.counters,
      staffCount: row._count.staffAssignments,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listBranches(org: RequestOrg): Promise<BranchDto[]> {
    const scope = allowedBranchIds(org);
    return this.db.withTenant(org.organizationId, async (tx) => {
      const rows = await tx.branch.findMany({
        where: {
          organizationId: org.organizationId,
          deletedAt: null,
          ...(scope !== null ? { id: { in: scope } } : {}),
        },
        include: branchInclude,
        orderBy: [{ createdAt: 'asc' }],
      });
      return rows.map((row) => this.toDto(row));
    });
  }

  async getBranch(org: RequestOrg, branchId: string): Promise<BranchDto> {
    const scope = allowedBranchIds(org);
    assertBranchInScope(scope, branchId);
    return this.db.withTenant(org.organizationId, async (tx) => {
      const row = await tx.branch.findFirst({
        where: { id: branchId, organizationId: org.organizationId, deletedAt: null },
        include: branchInclude,
      });
      if (!row) throw new AppException('BRANCH_NOT_FOUND', 'Branch not found.', 404);
      return this.toDto(row);
    });
  }

  async createBranch(org: RequestOrg, input: CreateBranchInput, meta: AuditMeta): Promise<BranchDto> {
    const scope = allowedBranchIds(org);
    if (scope !== null) {
      throw new AppException('BRANCH_ACCESS_DENIED', 'Only the business owner can create branches.', 403);
    }
    return this.db.withTenant(org.organizationId, async (tx) => {
      await this.planLimits.assertCanAddBranch(tx, org.organizationId);
      const organization = await tx.organization.findFirst({ where: { id: org.organizationId, deletedAt: null } });
      if (!organization) throw new AppException('ORG_NOT_FOUND', 'Organization not found.', 404);

      let publicId = '';
      for (let attempt = 0; attempt < 5; attempt++) {
        const candidate = `br_${this.crypto.randomId(10)}`;
        const exists = await tx.branch.findUnique({ where: { publicId: candidate }, select: { id: true } });
        if (!exists) {
          publicId = candidate;
          break;
        }
      }
      if (!publicId) throw new AppException('CONFLICT', 'Could not allocate a branch identifier. Please try again.', 409);

      const hours: OperatingHourInputShape[] = input.operatingHours?.length === 7 ? input.operatingHours : defaultOperatingHours();
      const branch = await tx.branch.create({
        data: {
          organizationId: org.organizationId,
          name: input.name,
          code: input.code?.trim() ? input.code.trim().toUpperCase() : null,
          addressLine: input.addressLine,
          city: input.city,
          state: input.state,
          country: input.country || 'India',
          postalCode: input.postalCode?.trim() || null,
          phone: input.phone?.trim() || null,
          email: input.email?.trim() || null,
          timezone: input.timezone ?? organization.timezone,
          publicId,
          operatingHours: {
            create: hours.map((h) => ({ organizationId: org.organizationId, ...h })),
          },
        },
        include: branchInclude,
      });

      await this.audit.log({
        tx,
        organizationId: org.organizationId,
        actorUserId: meta.actorUserId,
        actorName: meta.actorName,
        action: 'branch.created',
        entityType: 'branch',
        entityId: branch.id,
        metadata: { name: branch.name },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });

      return this.toDto(branch);
    });
  }

  async updateBranch(org: RequestOrg, branchId: string, input: UpdateBranchInput, meta: AuditMeta): Promise<BranchDto> {
    const scope = allowedBranchIds(org);
    assertBranchInScope(scope, branchId);
    return this.db.withTenant(org.organizationId, async (tx) => {
      const existing = await tx.branch.findFirst({
        where: { id: branchId, organizationId: org.organizationId, deletedAt: null },
        include: { operatingHours: true },
      });
      if (!existing) throw new AppException('BRANCH_NOT_FOUND', 'Branch not found.', 404);

      const data: Prisma.BranchUpdateInput = {};
      if (input.name !== undefined) data.name = input.name;
      if (input.code !== undefined) data.code = input.code.trim() ? input.code.trim().toUpperCase() : null;
      if (input.addressLine !== undefined) data.addressLine = input.addressLine;
      if (input.city !== undefined) data.city = input.city;
      if (input.state !== undefined) data.state = input.state;
      if (input.country !== undefined) data.country = input.country || existing.country;
      if (input.postalCode !== undefined) data.postalCode = input.postalCode.trim() || null;
      if (input.phone !== undefined) data.phone = input.phone.trim() || null;
      if (input.email !== undefined) data.email = input.email.trim() || null;
      if (input.timezone !== undefined) data.timezone = input.timezone;
      if (input.isActive !== undefined) data.isActive = input.isActive;

      if (Object.keys(data).length > 0) {
        await tx.branch.update({ where: { id: branchId }, data });
      }

      if (input.operatingHours !== undefined) {
        await this.replaceOperatingHours(tx, org.organizationId, branchId, input.operatingHours);
      }

      const updated = await tx.branch.findUniqueOrThrow({ where: { id: branchId }, include: branchInclude });

      await this.audit.log({
        tx,
        organizationId: org.organizationId,
        actorUserId: meta.actorUserId,
        actorName: meta.actorName,
        action: 'branch.updated',
        entityType: 'branch',
        entityId: branchId,
        metadata: { fields: Object.keys(input) },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });

      return this.toDto(updated);
    });
  }

  private async replaceOperatingHours(
    tx: Prisma.TransactionClient,
    organizationId: string,
    branchId: string,
    hours: OperatingHourInputShape[],
  ): Promise<void> {
    await tx.operatingHours.deleteMany({ where: { branchId } });
    const valid = sortHours(hours);
    if (valid.length !== 7) {
      throw new AppException('VALIDATION_ERROR', 'Operating hours must include all 7 days of the week.', 400);
    }
    await tx.operatingHours.createMany({
      data: valid.map((h) => ({
        organizationId,
        branchId,
        dayOfWeek: h.dayOfWeek,
        openTime: h.openTime,
        closeTime: h.closeTime,
        isClosed: h.isClosed,
      })),
    });
  }

  async setOperatingHours(
    org: RequestOrg,
    branchId: string,
    hours: OperatingHourInputShape[],
    meta: AuditMeta,
  ): Promise<BranchDto> {
    const scope = allowedBranchIds(org);
    assertBranchInScope(scope, branchId);
    return this.db.withTenant(org.organizationId, async (tx) => {
      const existing = await tx.branch.findFirst({
        where: { id: branchId, organizationId: org.organizationId, deletedAt: null },
        select: { id: true },
      });
      if (!existing) throw new AppException('BRANCH_NOT_FOUND', 'Branch not found.', 404);
      const seen = new Set(hours.map((h) => h.dayOfWeek));
      if (hours.length !== 7 || seen.size !== 7) {
        throw new AppException('VALIDATION_ERROR', 'Operating hours must include each day of the week exactly once.', 400);
      }
      await this.replaceOperatingHours(tx, org.organizationId, branchId, hours);
      const updated = await tx.branch.findUniqueOrThrow({ where: { id: branchId }, include: branchInclude });
      await this.audit.log({
        tx,
        organizationId: org.organizationId,
        actorUserId: meta.actorUserId,
        actorName: meta.actorName,
        action: 'branch.operating_hours_updated',
        entityType: 'branch',
        entityId: branchId,
        metadata: {},
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
      return this.toDto(updated);
    });
  }

  async deleteBranch(org: RequestOrg, branchId: string, meta: AuditMeta): Promise<{ ok: true }> {
    const scope = allowedBranchIds(org);
    assertBranchInScope(scope, branchId);
    return this.db.withTenant(org.organizationId, async (tx) => {
      const existing = await tx.branch.findFirst({
        where: { id: branchId, organizationId: org.organizationId, deletedAt: null },
        select: { id: true, name: true },
      });
      if (!existing) throw new AppException('BRANCH_NOT_FOUND', 'Branch not found.', 404);

      const activeTokens = await tx.queueToken.count({
        where: { organizationId: org.organizationId, branchId, status: { in: ['WAITING', 'CALLED', 'SERVING'] } },
      });
      if (activeTokens > 0) {
        throw new AppException(
          'BRANCH_HAS_ACTIVE_TOKENS',
          'This branch still has active tokens. Complete or cancel them before deleting the branch.',
          409,
          { activeTokens },
        );
      }

      const now = new Date();
      await tx.branch.update({ where: { id: branchId }, data: { deletedAt: now, isActive: false } });
      await tx.service.updateMany({
        where: { organizationId: org.organizationId, branchId, deletedAt: null },
        data: { deletedAt: now, isActive: false },
      });
      await tx.counter.updateMany({
        where: { organizationId: org.organizationId, branchId, deletedAt: null },
        data: { deletedAt: now, isActive: false },
      });
      await tx.queue.updateMany({
        where: { organizationId: org.organizationId, branchId, status: { not: 'CLOSED' } },
        data: { status: 'CLOSED', closedAt: now },
      });
      await tx.staffAssignment.deleteMany({ where: { organizationId: org.organizationId, branchId } });

      await this.audit.log({
        tx,
        organizationId: org.organizationId,
        actorUserId: meta.actorUserId,
        actorName: meta.actorName,
        action: 'branch.deleted',
        entityType: 'branch',
        entityId: branchId,
        metadata: { name: existing.name },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });

      return { ok: true as const };
    });
  }
}
