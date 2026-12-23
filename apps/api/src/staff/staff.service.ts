import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@queueless/database';
import type { OrgRoleName, StaffMemberDto } from '@queueless/shared';
import type { InviteStaffInput } from '@queueless/validation';
import { AppException } from '../common/app-exception';
import { allowedBranchIds, type RequestOrg } from '../common/request.types';
import { AuditService, type AuditLogInput } from '../core/audit.service';
import { AppConfigService } from '../core/config.service';
import { CryptoService } from '../core/crypto.service';
import { DatabaseService } from '../core/database.service';
import { emailLayout, MailerService } from '../notifications/mailer.service';
import { PlanLimitsService } from '../organizations/plan-limits.service';
import { INVITE_TTL_MS } from '../auth/auth.service';

type AuditMeta = Pick<AuditLogInput, 'actorUserId' | 'actorName' | 'ip' | 'userAgent'>;
type UpdateStaffBody = {
  name?: string;
  phone?: string;
  role?: OrgRoleName;
  title?: string;
  status?: 'ACTIVE' | 'SUSPENDED';
  branchIds?: string[];
  counterIds?: string[];
};

const staffInclude = {
  user: { select: { id: true, name: true, email: true, phone: true, lastLoginAt: true } },
  branchAssignments: { select: { branchId: true } },
  counterAssignments: { select: { counterId: true } },
} satisfies Prisma.OrganizationMembershipInclude;

type StaffRow = Prisma.OrganizationMembershipGetPayload<{ include: typeof staffInclude }>;

function unique(ids: string[] | undefined): string[] {
  return Array.from(new Set(ids ?? []));
}

function toStaffDto(row: StaffRow): StaffMemberDto {
  return {
    id: row.id,
    userId: row.userId,
    name: row.user.name,
    email: row.user.email,
    phone: row.user.phone,
    role: row.role as OrgRoleName,
    status: row.status as StaffMemberDto['status'],
    title: row.title,
    branchIds: row.branchAssignments.map((b) => b.branchId),
    counterIds: row.counterAssignments.map((c) => c.counterId),
    lastLoginAt: row.user.lastLoginAt ? row.user.lastLoginAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class StaffService {
  private readonly logger = new Logger('StaffService');

  constructor(
    private readonly db: DatabaseService,
    private readonly config: AppConfigService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly mailer: MailerService,
    private readonly planLimits: PlanLimitsService,
  ) {}

  private assertInScope(scope: string[] | null, branchIds: string[]): void {
    if (scope === null) return;
    if (branchIds.length === 0 || branchIds.some((id) => !scope.includes(id))) {
      throw new AppException('BRANCH_ACCESS_DENIED', 'You do not have access to this staff member or branch.', 403);
    }
  }

  private assertRequestedBranchesInScope(scope: string[] | null, branchIds: string[]): void {
    if (scope === null) return;
    if (branchIds.some((id) => !scope.includes(id))) {
      throw new AppException('BRANCH_ACCESS_DENIED', 'You can only assign staff to branches you manage.', 403);
    }
  }

  private async validateBranches(
    tx: Prisma.TransactionClient,
    organizationId: string,
    branchIds: string[],
  ): Promise<string[]> {
    const ids = unique(branchIds);
    if (ids.length === 0) {
      throw new AppException('VALIDATION_ERROR', 'Assign at least one branch.', 400, { field: 'branchIds' });
    }
    const found = await tx.branch.findMany({
      where: { id: { in: ids }, organizationId, deletedAt: null },
      select: { id: true },
    });
    if (found.length !== ids.length) {
      throw new AppException('VALIDATION_ERROR', 'One or more selected branches are invalid.', 400, { field: 'branchIds' });
    }
    return ids;
  }

  private async validateCounters(
    tx: Prisma.TransactionClient,
    organizationId: string,
    branchIds: string[],
    counterIds: string[],
  ): Promise<string[]> {
    const ids = unique(counterIds);
    if (ids.length === 0) return [];
    const found = await tx.counter.findMany({
      where: { id: { in: ids }, organizationId, deletedAt: null, branchId: { in: branchIds } },
      select: { id: true },
    });
    if (found.length !== ids.length) {
      throw new AppException('VALIDATION_ERROR', 'One or more selected counters are invalid for the assigned branches.', 400, {
        field: 'counterIds',
      });
    }
    return ids;
  }

  private async sendInviteEmail(input: {
    to: string;
    name: string;
    organizationName: string;
    role: string;
    token: string;
  }): Promise<void> {
    const url = `${this.config.webAppUrl}/invite/${input.token}`;
    try {
      await this.mailer.send({
        to: input.to,
        subject: `You're invited to join ${input.organizationName} on QueueLess`,
        text: `Hi ${input.name}, ${input.organizationName} invited you to join their team as ${input.role}. Accept your invitation: ${url} This link expires in 7 days.`,
        html: emailLayout({
          title: `Join ${input.organizationName}`,
          intro: `Hi ${input.name}, you have been invited to join ${input.organizationName} as ${input.role}. Click the button below to accept your invitation and set up your account.`,
          cta: { label: 'Accept invitation', url },
          footnote: 'This invitation link expires in 7 days. If you were not expecting this invitation, you can safely ignore this email.',
        }),
        tag: 'staff-invite',
      });
    } catch (err) {
      this.logger.error('Failed to send invite email', err instanceof Error ? err.message : String(err));
    }
  }

  async listStaff(org: RequestOrg): Promise<StaffMemberDto[]> {
    const scope = allowedBranchIds(org);
    return this.db.withTenant(org.organizationId, async (tx) => {
      const rows = await tx.organizationMembership.findMany({
        where: {
          organizationId: org.organizationId,
          ...(scope !== null ? { branchAssignments: { some: { branchId: { in: scope } } } } : {}),
        },
        include: staffInclude,
        orderBy: [{ createdAt: 'asc' }],
      });
      return rows.map(toStaffDto);
    });
  }

  async inviteStaff(
    org: RequestOrg,
    input: InviteStaffInput,
    meta: AuditMeta,
  ): Promise<{ member: StaffMemberDto; devInviteToken?: string }> {
    const scope = allowedBranchIds(org);
    this.assertRequestedBranchesInScope(scope, input.branchIds);
    const email = input.email.trim().toLowerCase();
    const token = this.crypto.randomToken(24);
    const tokenHash = this.crypto.sha256(token);
    const expiresAt = new Date(Date.now() + INVITE_TTL_MS);

    const result = await this.db.withTenant(org.organizationId, async (tx) => {
      const organization = await tx.organization.findFirst({
        where: { id: org.organizationId, deletedAt: null },
        select: { id: true, name: true },
      });
      if (!organization) throw new AppException('ORG_NOT_FOUND', 'Organization not found.', 404);

      const branchIds = await this.validateBranches(tx, org.organizationId, input.branchIds);
      const counterIds = await this.validateCounters(tx, org.organizationId, branchIds, input.counterIds ?? []);

      let user = await tx.user.findUnique({ where: { email } });
      if (user?.deletedAt) {
        throw new AppException('VALIDATION_ERROR', 'This email address cannot be invited.', 400);
      }

      let membership = user
        ? await tx.organizationMembership.findUnique({
            where: { organizationId_userId: { organizationId: org.organizationId, userId: user.id } },
          })
        : null;

      if (membership?.status === 'ACTIVE') {
        throw new AppException('ALREADY_MEMBER', 'This person is already a member of your team.', 409);
      }
      if (!membership) {
        await this.planLimits.assertCanAddStaff(tx, org.organizationId);
      }

      const phone = input.phone?.trim() || null;
      if (!user) {
        user = await tx.user.create({
          data: { email, name: input.name, phone, passwordHash: null },
        });
      } else {
        if (user.name !== input.name || (phone && user.phone !== phone)) {
          user = await tx.user.update({
            where: { id: user.id },
            data: { name: input.name, ...(phone ? { phone } : {}) },
          });
        }
      }

      if (membership) {
        membership = await tx.organizationMembership.update({
          where: { id: membership.id },
          data: {
            role: input.role,
            status: 'INVITED',
            title: input.title?.trim() || null,
            inviteTokenHash: tokenHash,
            inviteExpiresAt: expiresAt,
            invitedById: meta.actorUserId ?? null,
          },
        });
      } else {
        membership = await tx.organizationMembership.create({
          data: {
            organizationId: org.organizationId,
            userId: user.id,
            role: input.role,
            status: 'INVITED',
            title: input.title?.trim() || null,
            inviteTokenHash: tokenHash,
            inviteExpiresAt: expiresAt,
            invitedById: meta.actorUserId ?? null,
          },
        });
      }

      await tx.staffAssignment.deleteMany({ where: { membershipId: membership.id } });
      await tx.staffAssignment.createMany({
        data: branchIds.map((branchId) => ({ organizationId: org.organizationId, membershipId: membership!.id, branchId })),
        skipDuplicates: true,
      });
      await tx.counterAssignment.deleteMany({ where: { membershipId: membership.id } });
      if (counterIds.length > 0) {
        await tx.counterAssignment.createMany({
          data: counterIds.map((counterId) => ({ organizationId: org.organizationId, membershipId: membership!.id, counterId })),
          skipDuplicates: true,
        });
      }

      const row = await tx.organizationMembership.findUniqueOrThrow({
        where: { id: membership.id },
        include: staffInclude,
      });

      await this.audit.log({
        tx,
        organizationId: org.organizationId,
        actorUserId: meta.actorUserId,
        actorName: meta.actorName,
        action: 'staff.invited',
        entityType: 'organization_membership',
        entityId: membership.id,
        metadata: { email, role: input.role, branchIds },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });

      return { member: toStaffDto(row), organizationName: organization.name, token };
    });

    await this.sendInviteEmail({
      to: email,
      name: input.name,
      organizationName: result.organizationName,
      role: input.role,
      token,
    });

    return {
      member: result.member,
      ...(!this.config.isProduction ? { devInviteToken: result.token } : {}),
    };
  }

  async resendInvite(
    org: RequestOrg,
    membershipId: string,
    meta: AuditMeta,
  ): Promise<{ ok: true; devInviteToken?: string }> {
    const scope = allowedBranchIds(org);
    const token = this.crypto.randomToken(24);
    const tokenHash = this.crypto.sha256(token);
    const expiresAt = new Date(Date.now() + INVITE_TTL_MS);

    const info = await this.db.withTenant(org.organizationId, async (tx) => {
      const membership = await tx.organizationMembership.findFirst({
        where: { id: membershipId, organizationId: org.organizationId },
        include: { user: true, branchAssignments: true, organization: { select: { name: true } } },
      });
      if (!membership) throw new AppException('STAFF_NOT_FOUND', 'Staff member not found.', 404);
      this.assertInScope(scope, membership.branchAssignments.map((b) => b.branchId));
      if (membership.status !== 'INVITED') {
        throw new AppException('INVITE_NOT_PENDING', 'This invitation has already been accepted.', 409);
      }
      await tx.organizationMembership.update({
        where: { id: membership.id },
        data: { inviteTokenHash: tokenHash, inviteExpiresAt: expiresAt, invitedById: meta.actorUserId ?? null },
      });
      await this.audit.log({
        tx,
        organizationId: org.organizationId,
        actorUserId: meta.actorUserId,
        actorName: meta.actorName,
        action: 'staff.invite_resent',
        entityType: 'organization_membership',
        entityId: membership.id,
        metadata: { email: membership.user.email },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
      return { email: membership.user.email, name: membership.user.name, organizationName: membership.organization.name, role: membership.role };
    });

    await this.sendInviteEmail({ ...info, to: info.email, token });
    return { ok: true as const, ...(!this.config.isProduction ? { devInviteToken: token } : {}) };
  }

  async updateStaff(
    org: RequestOrg,
    membershipId: string,
    input: UpdateStaffBody,
    meta: AuditMeta,
  ): Promise<StaffMemberDto> {
    const scope = allowedBranchIds(org);
    if (input.branchIds !== undefined) this.assertRequestedBranchesInScope(scope, input.branchIds);

    const updated = await this.db.withTenant(org.organizationId, async (tx) => {
      const membership = await tx.organizationMembership.findFirst({
        where: { id: membershipId, organizationId: org.organizationId },
        include: { user: true, branchAssignments: true },
      });
      if (!membership) throw new AppException('STAFF_NOT_FOUND', 'Staff member not found.', 404);
      if (membership.role === 'OWNER') {
        throw new AppException('OWNER_PROTECTED', 'The organization owner cannot be modified here.', 403);
      }
      const existingBranchIds = membership.branchAssignments.map((b) => b.branchId);
      this.assertInScope(scope, existingBranchIds);

      let branchIds = existingBranchIds;
      let counterIds: string[] | undefined;
      if (input.branchIds !== undefined) {
        branchIds = await this.validateBranches(tx, org.organizationId, input.branchIds);
        if (scope !== null && branchIds.some((id) => !scope.includes(id))) {
          throw new AppException('BRANCH_ACCESS_DENIED', 'You can only assign staff to branches you manage.', 403);
        }
      }
      if (input.counterIds !== undefined) {
        counterIds = await this.validateCounters(tx, org.organizationId, branchIds, input.counterIds);
      }

      const userData: Prisma.UserUpdateInput = {};
      if (input.name !== undefined && input.name !== membership.user.name) userData.name = input.name;
      if (input.phone !== undefined) userData.phone = input.phone.trim() || null;
      if (Object.keys(userData).length > 0) {
        await tx.user.update({ where: { id: membership.userId }, data: userData });
      }

      const memberData: Prisma.OrganizationMembershipUpdateInput = {};
      if (input.role !== undefined) memberData.role = input.role;
      if (input.title !== undefined) memberData.title = input.title.trim() || null;
      if (input.status !== undefined && membership.status !== 'INVITED') memberData.status = input.status;
      if (Object.keys(memberData).length > 0) {
        await tx.organizationMembership.update({ where: { id: membership.id }, data: memberData });
      }

      if (input.branchIds !== undefined) {
        await tx.staffAssignment.deleteMany({ where: { membershipId: membership.id } });
        await tx.staffAssignment.createMany({
          data: branchIds.map((branchId) => ({ organizationId: org.organizationId, membershipId: membership.id, branchId })),
          skipDuplicates: true,
        });
      }
      if (counterIds !== undefined) {
        await tx.counterAssignment.deleteMany({ where: { membershipId: membership.id } });
        if (counterIds.length > 0) {
          await tx.counterAssignment.createMany({
            data: counterIds.map((counterId) => ({ organizationId: org.organizationId, membershipId: membership.id, counterId })),
            skipDuplicates: true,
          });
        }
      }

      const row = await tx.organizationMembership.findUniqueOrThrow({
        where: { id: membership.id },
        include: staffInclude,
      });

      await this.audit.log({
        tx,
        organizationId: org.organizationId,
        actorUserId: meta.actorUserId,
        actorName: meta.actorName,
        action: 'staff.updated',
        entityType: 'organization_membership',
        entityId: membership.id,
        metadata: { fields: Object.keys(input) },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });

      return row;
    });

    return toStaffDto(updated);
  }

  async removeStaff(org: RequestOrg, membershipId: string, meta: AuditMeta): Promise<{ ok: true }> {
    const scope = allowedBranchIds(org);
    return this.db.withTenant(org.organizationId, async (tx) => {
      const membership = await tx.organizationMembership.findFirst({
        where: { id: membershipId, organizationId: org.organizationId },
        include: { user: { select: { email: true, name: true } }, branchAssignments: true },
      });
      if (!membership) throw new AppException('STAFF_NOT_FOUND', 'Staff member not found.', 404);
      if (membership.role === 'OWNER') {
        throw new AppException('OWNER_PROTECTED', 'The organization owner cannot be removed.', 403);
      }
      this.assertInScope(scope, membership.branchAssignments.map((b) => b.branchId));

      await tx.organizationMembership.delete({ where: { id: membership.id } });
      await this.audit.log({
        tx,
        organizationId: org.organizationId,
        actorUserId: meta.actorUserId,
        actorName: meta.actorName,
        action: 'staff.removed',
        entityType: 'organization_membership',
        entityId: membership.id,
        metadata: { email: membership.user.email, role: membership.role },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });

      return { ok: true as const };
    });
  }
}
