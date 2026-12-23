import { Injectable } from '@nestjs/common';
import { Prisma, type Payment, type SupportMessage, type SupportTicket } from '@queueless/database';
import type {
  AuditLogDto,
  Paginated,
  PaymentDto,
  PlanDto,
  PlatformOrgDto,
  PlatformOverview,
  SupportMessageDto,
  SupportTicketDto,
} from '@queueless/shared';
import type {
  auditLogQuerySchema,
  createPlatformAdminSchema,
  CreatePlanInput,
  platformAnalyticsQuerySchema,
  platformOrgListQuerySchema,
  platformPaymentListQuerySchema,
  platformSubscriptionListQuerySchema,
  platformSupportListQuerySchema,
  platformUserListQuerySchema,
  updatePlatformOrgSchema,
  updatePlanSchema,
  updateSupportTicketSchema,
} from '@queueless/validation';
import type { z } from 'zod';
import { AppException } from '../common/app-exception';
import { CryptoService } from '../core/crypto.service';
import { DatabaseService } from '../core/database.service';
import { PlanLimitsService } from '../organizations/plan-limits.service';

type PlatformActor = { userId: string; name: string; ip?: string | null; userAgent?: string | null };

export interface PlatformUserDto {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  avatarUrl: string | null;
  emailVerified: boolean;
  isPlatformAdmin: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  memberships: Array<{
    organizationId: string;
    organizationName: string;
    role: string;
    status: string;
  }>;
}

export interface PlatformAdminDto {
  userId: string;
  name: string;
  email: string;
  createdAt: string;
}

export interface PlatformSubscriptionDto {
  id: string;
  organizationId: string;
  organizationName: string;
  planCode: string;
  planName: string;
  status: string;
  billingCycle: string;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  trialEndsAt: string | null;
  cancelAtPeriodEnd: boolean;
  createdAt: string;
}

export interface PlatformAnalyticsDto {
  days: number;
  range: { from: string; to: string };
  signupsByDay: Array<{ date: string; count: number }>;
  tokensByDay: Array<{ date: string; total: number; completed: number }>;
  revenueByMonth: Array<{ month: string; revenueInPaise: number }>;
  planDistribution: Array<{ planCode: string; planName: string; count: number; mrrInPaise: number }>;
  topOrganizations: Array<{ id: string; name: string; tokens: number }>;
}

const ACTIVE_SUB_STATUSES = ['ACTIVE', 'TRIALING', 'PAST_DUE'] as const;

function monthStartUtc(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

function dayStartUtc(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDaysUtc(base: Date, delta: number): Date {
  const d = new Date(base);
  d.setUTCDate(d.getUTCDate() + delta);
  return d;
}

function monthlyEquivalent(plan: { priceMonthlyInPaise: number; priceYearlyInPaise: number }, cycle: string): number {
  if (cycle === 'YEARLY') return Math.round(plan.priceYearlyInPaise / 12);
  return plan.priceMonthlyInPaise;
}

const orgInclude = {
  subscriptions: {
    where: { status: { in: [...ACTIVE_SUB_STATUSES] } },
    orderBy: { createdAt: 'desc' },
    take: 1,
    include: { plan: true },
  },
  memberships: {
    where: { role: 'OWNER' },
    take: 1,
    include: { user: { select: { name: true, email: true } } },
  },
  _count: {
    select: {
      branches: { where: { deletedAt: null } },
      counters: { where: { deletedAt: null } },
      memberships: { where: { role: { not: 'OWNER' }, status: { in: ['ACTIVE', 'INVITED'] } } },
      tokens: true,
    },
  },
} satisfies Prisma.OrganizationInclude;

type OrgRow = Prisma.OrganizationGetPayload<{ include: typeof orgInclude }>;

function orgToPlatformDto(org: OrgRow, tokensThisMonth: number): PlatformOrgDto {
  const sub = org.subscriptions[0] ?? null;
  const owner = org.memberships[0]?.user ?? null;
  return {
    id: org.id,
    name: org.name,
    slug: org.slug,
    category: org.category,
    city: org.city,
    country: org.country,
    status: org.status as PlatformOrgDto['status'],
    demoMode: org.demoMode,
    createdAt: org.createdAt.toISOString(),
    ownerName: owner?.name ?? null,
    ownerEmail: owner?.email ?? null,
    planCode: sub?.plan.code ?? null,
    planName: sub?.plan.name ?? null,
    subscriptionStatus: sub?.status ?? null,
    branches: org._count.branches,
    staff: org._count.memberships,
    counters: org._count.counters,
    tokensTotal: org._count.tokens,
    tokensThisMonth,
    mrrInPaise: sub ? monthlyEquivalent(sub.plan, sub.billingCycle) : 0,
  };
}

function toSupportMessageDto(m: SupportMessage): SupportMessageDto {
  return {
    id: m.id,
    authorName: m.authorName,
    authorId: m.authorId,
    isStaff: m.isStaff,
    body: m.body,
    createdAt: m.createdAt.toISOString(),
  };
}

function toSupportTicketDto(
  t: SupportTicket & { organization?: { name: string } | null },
  messages?: SupportMessage[],
): SupportTicketDto {
  return {
    id: t.id,
    ticketNumber: t.ticketNumber,
    organizationId: t.organizationId,
    organizationName: t.organization?.name ?? undefined,
    subject: t.subject,
    description: t.description,
    priority: t.priority as SupportTicketDto['priority'],
    status: t.status as SupportTicketDto['status'],
    assignedToId: t.assignedToId,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    ...(messages ? { messages: messages.map(toSupportMessageDto) } : {}),
  };
}

@Injectable()
export class PlatformService {
  constructor(
    private readonly db: DatabaseService,
    private readonly crypto: CryptoService,
    private readonly plans: PlanLimitsService,
  ) {}

  // -------------------------------------------------------------------------
  // Overview
  // -------------------------------------------------------------------------

  async getOverview(): Promise<PlatformOverview> {
    const now = new Date();
    const monthStart = monthStartUtc(now);
    const todayStart = dayStartUtc(now);

    return this.db.withSystem(async (tx) => {
      const [
        orgsTotal,
        orgsActive,
        orgsSuspended,
        orgsNew,
        usersTotal,
        usersNew,
        tokensTotal,
        tokensThisMonth,
        tokensToday,
        activeSubs,
        plansAll,
        paidPayments,
        recentLogs,
        recentOrgs,
      ] = await Promise.all([
        tx.organization.count({ where: { deletedAt: null } }),
        tx.organization.count({ where: { deletedAt: null, status: 'ACTIVE' } }),
        tx.organization.count({ where: { deletedAt: null, status: 'SUSPENDED' } }),
        tx.organization.count({ where: { deletedAt: null, createdAt: { gte: monthStart } } }),
        tx.user.count({ where: { deletedAt: null } }),
        tx.user.count({ where: { deletedAt: null, createdAt: { gte: monthStart } } }),
        tx.queueToken.count(),
        tx.queueToken.count({ where: { createdAt: { gte: monthStart } } }),
        tx.queueToken.count({ where: { createdAt: { gte: todayStart } } }),
        tx.subscription.findMany({
          where: { status: { in: [...ACTIVE_SUB_STATUSES] }, organization: { deletedAt: null } },
          include: { plan: true },
        }),
        tx.subscriptionPlan.findMany({ orderBy: { sortOrder: 'asc' } }),
        tx.payment.findMany({
          where: { status: 'PAID', paidAt: { gte: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1)) } },
          select: { paidAt: true, createdAt: true, amountInPaise: true },
        }),
        tx.auditLog.findMany({
          orderBy: { createdAt: 'desc' },
          take: 10,
          include: { organization: { select: { name: true } } },
        }),
        tx.organization.findMany({
          where: { deletedAt: null },
          orderBy: { createdAt: 'desc' },
          take: 6,
          include: {
            subscriptions: {
              where: { status: { in: [...ACTIVE_SUB_STATUSES] } },
              orderBy: { createdAt: 'desc' },
              take: 1,
              include: { plan: true },
            },
            _count: {
              select: {
                branches: { where: { deletedAt: null } },
                memberships: { where: { role: { not: 'OWNER' }, status: { in: ['ACTIVE', 'INVITED'] } } },
              },
            },
          },
        }),
      ]);

      const distributionMap = new Map<string, number>();
      let mrrInPaise = 0;
      for (const sub of activeSubs) {
        mrrInPaise += monthlyEquivalent(sub.plan, sub.billingCycle);
        distributionMap.set(sub.planId, (distributionMap.get(sub.planId) ?? 0) + 1);
      }
      const subscriptionDistribution = plansAll
        .filter((p) => distributionMap.has(p.id) || p.priceMonthlyInPaise > 0)
        .map((p) => ({
          planCode: p.code,
          planName: p.name,
          count: distributionMap.get(p.id) ?? 0,
          priceMonthlyInPaise: p.priceMonthlyInPaise,
        }));

      const revenueMap = new Map<string, number>();
      for (let i = 11; i >= 0; i--) {
        const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
        revenueMap.set(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`, 0);
      }
      for (const p of paidPayments) {
        const when = p.paidAt ?? p.createdAt;
        const key = `${when.getUTCFullYear()}-${String(when.getUTCMonth() + 1).padStart(2, '0')}`;
        if (revenueMap.has(key)) revenueMap.set(key, (revenueMap.get(key) ?? 0) + p.amountInPaise);
      }

      return {
        organizations: { total: orgsTotal, active: orgsActive, suspended: orgsSuspended, newThisMonth: orgsNew },
        users: { total: usersTotal, newThisMonth: usersNew },
        tokens: { total: tokensTotal, thisMonth: tokensThisMonth, today: tokensToday },
        mrrInPaise,
        arrInPaise: mrrInPaise * 12,
        subscriptionDistribution,
        revenueByMonth: Array.from(revenueMap.entries()).map(([month, revenueInPaise]) => ({ month, revenueInPaise })),
        recentActivity: recentLogs.map((l) => ({
          id: l.id,
          organizationId: l.organizationId,
          organizationName: l.organization?.name ?? null,
          actorUserId: l.actorUserId,
          actorName: l.actorName,
          actorType: l.actorType as AuditLogDto['actorType'],
          action: l.action,
          entityType: l.entityType,
          entityId: l.entityId,
          metadata: (l.metadata ?? {}) as Record<string, unknown>,
          ip: l.ip,
          createdAt: l.createdAt.toISOString(),
        })),
        recentOrganizations: recentOrgs.map((o) => ({
          id: o.id,
          name: o.name,
          slug: o.slug,
          planName: o.subscriptions[0]?.plan.name ?? null,
          status: o.status as 'ACTIVE' | 'SUSPENDED',
          branches: o._count.branches,
          staff: o._count.memberships,
          createdAt: o.createdAt.toISOString(),
        })),
      } satisfies PlatformOverview;
    });
  }

  async getAnalytics(days: number): Promise<PlatformAnalyticsDto> {
    const now = new Date();
    const today = dayStartUtc(now);
    const start = addDaysUtc(today, -(days - 1));
    const monthStart = monthStartUtc(now);
    const revenueStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));

    return this.db.withSystem(async (tx) => {
      const [users, tokens, payments, plansAll, activeSubs, topTokenGroups] = await Promise.all([
        tx.user.findMany({ where: { deletedAt: null, createdAt: { gte: start } }, select: { createdAt: true } }),
        tx.queueToken.findMany({
          where: { createdAt: { gte: start } },
          select: { createdAt: true, status: true },
        }),
        tx.payment.findMany({
          where: { status: 'PAID', paidAt: { gte: revenueStart } },
          select: { paidAt: true, createdAt: true, amountInPaise: true },
        }),
        tx.subscriptionPlan.findMany({ orderBy: { sortOrder: 'asc' } }),
        tx.subscription.findMany({
          where: { status: { in: [...ACTIVE_SUB_STATUSES] }, organization: { deletedAt: null } },
          include: { plan: true },
        }),
        tx.queueToken.groupBy({
          by: ['organizationId'],
          where: { createdAt: { gte: monthStart } },
          _count: { _all: true },
          orderBy: { _count: { organizationId: 'desc' } },
          take: 8,
        }),
      ]);

      const signups = new Map<string, number>();
      const tokenTotals = new Map<string, { total: number; completed: number }>();
      for (let i = 0; i < days; i++) {
        const key = isoDate(addDaysUtc(start, i));
        signups.set(key, 0);
        tokenTotals.set(key, { total: 0, completed: 0 });
      }
      for (const u of users) {
        const key = isoDate(u.createdAt);
        if (signups.has(key)) signups.set(key, (signups.get(key) ?? 0) + 1);
      }
      for (const t of tokens) {
        const key = isoDate(t.createdAt);
        const bucket = tokenTotals.get(key);
        if (!bucket) continue;
        bucket.total += 1;
        if (t.status === 'COMPLETED') bucket.completed += 1;
      }

      const revenueMap = new Map<string, number>();
      for (let i = 11; i >= 0; i--) {
        const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
        revenueMap.set(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`, 0);
      }
      for (const p of payments) {
        const when = p.paidAt ?? p.createdAt;
        const key = `${when.getUTCFullYear()}-${String(when.getUTCMonth() + 1).padStart(2, '0')}`;
        if (revenueMap.has(key)) revenueMap.set(key, (revenueMap.get(key) ?? 0) + p.amountInPaise);
      }

      const planCounts = new Map<string, { count: number; mrr: number }>();
      for (const sub of activeSubs) {
        const entry = planCounts.get(sub.planId) ?? { count: 0, mrr: 0 };
        entry.count += 1;
        entry.mrr += monthlyEquivalent(sub.plan, sub.billingCycle);
        planCounts.set(sub.planId, entry);
      }
      const planDistribution = plansAll
        .filter((p) => planCounts.has(p.id))
        .map((p) => ({
          planCode: p.code,
          planName: p.name,
          count: planCounts.get(p.id)?.count ?? 0,
          mrrInPaise: planCounts.get(p.id)?.mrr ?? 0,
        }));

      const orgNames = topTokenGroups.length
        ? await tx.organization.findMany({
            where: { id: { in: topTokenGroups.map((g) => g.organizationId) } },
            select: { id: true, name: true },
          })
        : [];
      const nameMap = new Map(orgNames.map((o) => [o.id, o.name]));

      return {
        days,
        range: { from: isoDate(start), to: isoDate(today) },
        signupsByDay: Array.from(signups.entries()).map(([date, count]) => ({ date, count })),
        tokensByDay: Array.from(tokenTotals.entries()).map(([date, v]) => ({ date, ...v })),
        revenueByMonth: Array.from(revenueMap.entries()).map(([month, revenueInPaise]) => ({ month, revenueInPaise })),
        planDistribution,
        topOrganizations: topTokenGroups.map((g) => ({
          id: g.organizationId,
          name: nameMap.get(g.organizationId) ?? 'Unknown organization',
          tokens: g._count._all,
        })),
      } satisfies PlatformAnalyticsDto;
    });
  }

  // -------------------------------------------------------------------------
  // Organizations
  // -------------------------------------------------------------------------

  private async tokensThisMonthFor(orgIds: string[]): Promise<Map<string, number>> {
    if (orgIds.length === 0) return new Map();
    const monthStart = monthStartUtc();
    const groups = await this.db.withSystem((tx) =>
      tx.queueToken.groupBy({
        by: ['organizationId'],
        where: { organizationId: { in: orgIds }, createdAt: { gte: monthStart } },
        _count: { _all: true },
      }),
    );
    return new Map(groups.map((g) => [g.organizationId, g._count._all]));
  }

  async listOrganizations(
    query: z.infer<typeof platformOrgListQuerySchema>,
  ): Promise<Paginated<PlatformOrgDto>> {
    const search = query.search?.trim();
    const where: Prisma.OrganizationWhereInput = {
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { slug: { contains: search, mode: 'insensitive' } },
              { city: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(query.planCode
        ? {
            subscriptions: {
              some: { status: { in: [...ACTIVE_SUB_STATUSES] }, plan: { code: query.planCode.trim().toUpperCase() } },
            },
          }
        : {}),
    };
    const { rows, total } = await this.db.withSystem(async (tx) => {
      const [totalCount, orgRows] = await Promise.all([
        tx.organization.count({ where }),
        tx.organization.findMany({
          where,
          include: orgInclude,
          orderBy: { createdAt: 'desc' },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);
      return { rows: orgRows, total: totalCount };
    });
    const tokenMap = await this.tokensThisMonthFor(rows.map((r) => r.id));
    return {
      items: rows.map((r) => orgToPlatformDto(r, tokenMap.get(r.id) ?? 0)),
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
  }

  async getOrganization(id: string): Promise<PlatformOrgDto> {
    const org = await this.db.withSystem((tx) =>
      tx.organization.findFirst({ where: { id, deletedAt: null }, include: orgInclude }),
    );
    if (!org) throw new AppException('ORG_NOT_FOUND', 'Organization not found.', 404);
    const tokenMap = await this.tokensThisMonthFor([org.id]);
    return orgToPlatformDto(org, tokenMap.get(org.id) ?? 0);
  }

  async updateOrganization(
    id: string,
    input: z.infer<typeof updatePlatformOrgSchema>,
    actor: PlatformActor,
  ): Promise<PlatformOrgDto> {
    await this.db.withSystem(async (tx) => {
      const org = await tx.organization.findFirst({ where: { id, deletedAt: null } });
      if (!org) throw new AppException('ORG_NOT_FOUND', 'Organization not found.', 404);
      if (input.name !== undefined) {
        await tx.organization.update({ where: { id }, data: { name: input.name } });
      }
      if (input.planCode || input.planStatus) {
        const active = await tx.subscription.findFirst({
          where: { organizationId: id, status: { in: [...ACTIVE_SUB_STATUSES] } },
          orderBy: { createdAt: 'desc' },
        });
        let planId = active?.planId ?? null;
        if (input.planCode) {
          const plan = await tx.subscriptionPlan.findFirst({
            where: { code: input.planCode.trim().toUpperCase(), isActive: true },
          });
          if (!plan) throw new AppException('PLAN_NOT_FOUND', 'The selected plan is not available.', 404);
          planId = plan.id;
        }
        if (active) {
          await tx.subscription.update({
            where: { id: active.id },
            data: {
              ...(planId ? { planId } : {}),
              ...(input.planStatus ? { status: input.planStatus } : {}),
            },
          });
        } else if (planId) {
          const now = new Date();
          const end = new Date(now);
          end.setMonth(end.getMonth() + 1);
          await tx.subscription.create({
            data: {
              organizationId: id,
              planId,
              status: input.planStatus ?? 'ACTIVE',
              billingCycle: 'MONTHLY',
              currentPeriodStart: now,
              currentPeriodEnd: end,
            },
          });
        }
      }
      await tx.auditLog.create({
        data: {
          organizationId: id,
          actorUserId: actor.userId,
          actorType: 'USER',
          actorName: actor.name,
          action: 'platform.org_updated',
          entityType: 'organization',
          entityId: id,
          metadata: { fields: Object.keys(input), ...input } as Prisma.InputJsonValue,
          ip: actor.ip ?? null,
          userAgent: actor.userAgent ?? null,
        },
      });
    });
    return this.getOrganization(id);
  }

  async setOrganizationStatus(id: string, status: 'ACTIVE' | 'SUSPENDED', actor: PlatformActor, reason?: string): Promise<PlatformOrgDto> {
    await this.db.withSystem(async (tx) => {
      const org = await tx.organization.findFirst({ where: { id, deletedAt: null }, select: { id: true, status: true } });
      if (!org) throw new AppException('ORG_NOT_FOUND', 'Organization not found.', 404);
      await tx.organization.update({ where: { id }, data: { status } });
      await tx.auditLog.create({
        data: {
          organizationId: id,
          actorUserId: actor.userId,
          actorType: 'USER',
          actorName: actor.name,
          action: status === 'SUSPENDED' ? 'platform.org_suspended' : 'platform.org_restored',
          entityType: 'organization',
          entityId: id,
          metadata: { previousStatus: org.status, reason: reason ?? null } as Prisma.InputJsonValue,
          ip: actor.ip ?? null,
          userAgent: actor.userAgent ?? null,
        },
      });
    });
    return this.getOrganization(id);
  }

  // -------------------------------------------------------------------------
  // Users & platform admins
  // -------------------------------------------------------------------------

  async listUsers(query: z.infer<typeof platformUserListQuerySchema>): Promise<Paginated<PlatformUserDto>> {
    const search = query.search?.trim();
    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { email: { contains: search, mode: 'insensitive' } },
              { phone: { contains: search } },
            ],
          }
        : {}),
      ...(query.role === 'SUPER_ADMIN'
        ? { platformAdmin: { isNot: null } }
        : query.role === 'CUSTOMER'
          ? { platformAdmin: { is: null }, memberships: { none: {} } }
          : query.role
            ? { memberships: { some: { role: query.role } } }
            : {}),
    };
    return this.db.withSystem(async (tx) => {
      const [total, rows] = await Promise.all([
        tx.user.count({ where }),
        tx.user.findMany({
          where,
          include: {
            platformAdmin: { select: { userId: true } },
            memberships: {
              include: { organization: { select: { id: true, name: true } } },
              orderBy: { createdAt: 'asc' },
            },
          },
          orderBy: { createdAt: 'desc' },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);
      return {
        items: rows.map((u) => ({
          id: u.id,
          name: u.name,
          email: u.email,
          phone: u.phone,
          avatarUrl: u.avatarUrl,
          emailVerified: Boolean(u.emailVerifiedAt),
          isPlatformAdmin: Boolean(u.platformAdmin),
          lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
          createdAt: u.createdAt.toISOString(),
          memberships: u.memberships.map((m) => ({
            organizationId: m.organizationId,
            organizationName: m.organization.name,
            role: m.role,
            status: m.status,
          })),
        })),
        total,
        page: query.page,
        pageSize: query.pageSize,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      };
    });
  }

  async listAdmins(): Promise<PlatformAdminDto[]> {
    const rows = await this.db.withSystem((tx) =>
      tx.platformAdmin.findMany({
        include: { user: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: 'asc' },
      }),
    );
    return rows.map((a) => ({ userId: a.userId, name: a.user.name, email: a.user.email, createdAt: a.createdAt.toISOString() }));
  }

  async createAdmin(input: z.infer<typeof createPlatformAdminSchema>, actor: PlatformActor): Promise<PlatformAdminDto> {
    const email = input.email.trim().toLowerCase();
    const passwordHash = await this.crypto.hashPassword(input.password);
    const created = await this.db.withSystem(async (tx) => {
      let user = await tx.user.findUnique({ where: { email } });
      if (user) {
        const existingAdmin = await tx.platformAdmin.findUnique({ where: { userId: user.id } });
        if (existingAdmin) throw new AppException('ALREADY_ADMIN', 'This user is already a platform administrator.', 409);
        if (user.deletedAt) throw new AppException('VALIDATION_ERROR', 'This user account is deactivated.', 400);
      } else {
        user = await tx.user.create({
          data: { email, name: input.name, passwordHash, emailVerifiedAt: new Date() },
        });
      }
      const admin = await tx.platformAdmin.create({
        data: { userId: user.id, grantedById: actor.userId },
        include: { user: { select: { id: true, name: true, email: true } } },
      });
      await tx.auditLog.create({
        data: {
          organizationId: null,
          actorUserId: actor.userId,
          actorType: 'USER',
          actorName: actor.name,
          action: 'platform.admin_created',
          entityType: 'platform_admin',
          entityId: user.id,
          metadata: { email } as Prisma.InputJsonValue,
          ip: actor.ip ?? null,
          userAgent: actor.userAgent ?? null,
        },
      });
      return admin;
    });
    return { userId: created.userId, name: created.user.name, email: created.user.email, createdAt: created.createdAt.toISOString() };
  }

  async grantAdmin(email: string, actor: PlatformActor): Promise<PlatformAdminDto> {
    const normalized = email.trim().toLowerCase();
    const granted = await this.db.withSystem(async (tx) => {
      const user = await tx.user.findFirst({ where: { email: normalized, deletedAt: null } });
      if (!user) throw new AppException('USER_NOT_FOUND', 'No user account exists with this email.', 404);
      const existing = await tx.platformAdmin.findUnique({ where: { userId: user.id } });
      if (existing) throw new AppException('ALREADY_ADMIN', 'This user is already a platform administrator.', 409);
      const admin = await tx.platformAdmin.create({ data: { userId: user.id, grantedById: actor.userId } });
      await tx.auditLog.create({
        data: {
          organizationId: null,
          actorUserId: actor.userId,
          actorType: 'USER',
          actorName: actor.name,
          action: 'platform.admin_granted',
          entityType: 'platform_admin',
          entityId: user.id,
          metadata: { email: normalized } as Prisma.InputJsonValue,
          ip: actor.ip ?? null,
          userAgent: actor.userAgent ?? null,
        },
      });
      return { admin, user };
    });
    return {
      userId: granted.admin.userId,
      name: granted.user.name,
      email: granted.user.email,
      createdAt: granted.admin.createdAt.toISOString(),
    };
  }

  async revokeAdmin(userId: string, actor: PlatformActor): Promise<{ ok: true }> {
    if (userId === actor.userId) {
      throw new AppException('CANNOT_REVOKE_SELF', 'You cannot remove your own platform administrator access.', 400);
    }
    await this.db.withSystem(async (tx) => {
      const admin = await tx.platformAdmin.findUnique({ where: { userId }, include: { user: { select: { email: true } } } });
      if (!admin) throw new AppException('ADMIN_NOT_FOUND', 'Platform administrator not found.', 404);
      const count = await tx.platformAdmin.count();
      if (count <= 1) throw new AppException('LAST_ADMIN', 'At least one platform administrator must remain.', 409);
      await tx.platformAdmin.delete({ where: { userId } });
      await tx.auditLog.create({
        data: {
          organizationId: null,
          actorUserId: actor.userId,
          actorType: 'USER',
          actorName: actor.name,
          action: 'platform.admin_revoked',
          entityType: 'platform_admin',
          entityId: userId,
          metadata: { email: admin.user.email } as Prisma.InputJsonValue,
          ip: actor.ip ?? null,
          userAgent: actor.userAgent ?? null,
        },
      });
    });
    return { ok: true as const };
  }

  // -------------------------------------------------------------------------
  // Plans
  // -------------------------------------------------------------------------

  async listPlans(): Promise<PlanDto[]> {
    const rows = await this.db.withSystem((tx) => tx.subscriptionPlan.findMany({ orderBy: { sortOrder: 'asc' } }));
    return rows.map((p) => this.plans.mapPlan(p));
  }

  async createPlan(input: CreatePlanInput, actor: PlatformActor): Promise<PlanDto> {
    const created = await this.db.withSystem(async (tx) => {
      const code = input.code.trim().toUpperCase();
      const existing = await tx.subscriptionPlan.findUnique({ where: { code } });
      if (existing) throw new AppException('PLAN_EXISTS', 'A plan with this code already exists.', 409);
      const plan = await tx.subscriptionPlan.create({
        data: {
          code,
          name: input.name,
          description: input.description?.trim() || null,
          priceMonthlyInPaise: input.priceMonthlyInPaise,
          priceYearlyInPaise: input.priceYearlyInPaise,
          currency: input.currency,
          maxBranches: input.maxBranches,
          maxStaff: input.maxStaff,
          maxCounters: input.maxCounters,
          maxMonthlyTokens: input.maxMonthlyTokens,
          features: input.features as Prisma.InputJsonValue,
          isActive: input.isActive,
          isPublic: input.isPublic,
          sortOrder: input.sortOrder,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: null,
          actorUserId: actor.userId,
          actorType: 'USER',
          actorName: actor.name,
          action: 'platform.plan_created',
          entityType: 'subscription_plan',
          entityId: plan.id,
          metadata: { code } as Prisma.InputJsonValue,
          ip: actor.ip ?? null,
          userAgent: actor.userAgent ?? null,
        },
      });
      return plan;
    });
    return this.plans.mapPlan(created);
  }

  async updatePlan(planId: string, input: z.infer<typeof updatePlanSchema>, actor: PlatformActor): Promise<PlanDto> {
    const updated = await this.db.withSystem(async (tx) => {
      const existing = await tx.subscriptionPlan.findUnique({ where: { id: planId } });
      if (!existing) throw new AppException('PLAN_NOT_FOUND', 'Plan not found.', 404);
      const data: Prisma.SubscriptionPlanUpdateInput = {};
      if (input.name !== undefined) data.name = input.name;
      if (input.description !== undefined) data.description = input.description.trim() || null;
      if (input.priceMonthlyInPaise !== undefined) data.priceMonthlyInPaise = input.priceMonthlyInPaise;
      if (input.priceYearlyInPaise !== undefined) data.priceYearlyInPaise = input.priceYearlyInPaise;
      if (input.currency !== undefined) data.currency = input.currency;
      if (input.maxBranches !== undefined) data.maxBranches = input.maxBranches;
      if (input.maxStaff !== undefined) data.maxStaff = input.maxStaff;
      if (input.maxCounters !== undefined) data.maxCounters = input.maxCounters;
      if (input.maxMonthlyTokens !== undefined) data.maxMonthlyTokens = input.maxMonthlyTokens;
      if (input.features !== undefined) data.features = input.features as Prisma.InputJsonValue;
      if (input.isActive !== undefined) data.isActive = input.isActive;
      if (input.isPublic !== undefined) data.isPublic = input.isPublic;
      if (input.sortOrder !== undefined) data.sortOrder = input.sortOrder;
      const plan = await tx.subscriptionPlan.update({ where: { id: planId }, data });
      await tx.auditLog.create({
        data: {
          organizationId: null,
          actorUserId: actor.userId,
          actorType: 'USER',
          actorName: actor.name,
          action: 'platform.plan_updated',
          entityType: 'subscription_plan',
          entityId: planId,
          metadata: { fields: Object.keys(input) } as Prisma.InputJsonValue,
          ip: actor.ip ?? null,
          userAgent: actor.userAgent ?? null,
        },
      });
      return plan;
    });
    return this.plans.mapPlan(updated);
  }

  // -------------------------------------------------------------------------
  // Subscriptions & payments
  // -------------------------------------------------------------------------

  async listSubscriptions(
    query: z.infer<typeof platformSubscriptionListQuerySchema>,
  ): Promise<Paginated<PlatformSubscriptionDto>> {
    const search = query.search?.trim();
    const where: Prisma.SubscriptionWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(search ? { organization: { name: { contains: search, mode: 'insensitive' } } } : {}),
    };
    return this.db.withSystem(async (tx) => {
      const [total, rows] = await Promise.all([
        tx.subscription.count({ where }),
        tx.subscription.findMany({
          where,
          include: { organization: { select: { id: true, name: true } }, plan: true },
          orderBy: { createdAt: 'desc' },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);
      return {
        items: rows.map((s) => ({
          id: s.id,
          organizationId: s.organizationId,
          organizationName: s.organization.name,
          planCode: s.plan.code,
          planName: s.plan.name,
          status: s.status,
          billingCycle: s.billingCycle,
          currentPeriodStart: s.currentPeriodStart.toISOString(),
          currentPeriodEnd: s.currentPeriodEnd.toISOString(),
          trialEndsAt: s.trialEndsAt ? s.trialEndsAt.toISOString() : null,
          cancelAtPeriodEnd: s.cancelAtPeriodEnd,
          createdAt: s.createdAt.toISOString(),
        })),
        total,
        page: query.page,
        pageSize: query.pageSize,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      };
    });
  }

  async listPayments(query: z.infer<typeof platformPaymentListQuerySchema>): Promise<Paginated<PaymentDto>> {
    const where: Prisma.PaymentWhereInput = query.status ? { status: query.status } : {};
    return this.db.withSystem(async (tx) => {
      const [total, rows] = await Promise.all([
        tx.payment.count({ where }),
        tx.payment.findMany({
          where,
          include: { organization: { select: { name: true } } },
          orderBy: { createdAt: 'desc' },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);
      return {
        items: rows.map((p: Payment & { organization?: { name: string } | null }) => ({
          id: p.id,
          organizationId: p.organizationId,
          organizationName: p.organization?.name,
          provider: p.provider,
          providerOrderId: p.providerOrderId,
          providerPaymentId: p.providerPaymentId,
          amountInPaise: p.amountInPaise,
          currency: p.currency,
          status: p.status as PaymentDto['status'],
          method: p.method,
          createdAt: p.createdAt.toISOString(),
          paidAt: p.paidAt ? p.paidAt.toISOString() : null,
        })),
        total,
        page: query.page,
        pageSize: query.pageSize,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      };
    });
  }

  // -------------------------------------------------------------------------
  // Support tickets
  // -------------------------------------------------------------------------

  async listSupportTickets(
    query: z.infer<typeof platformSupportListQuerySchema>,
  ): Promise<Paginated<SupportTicketDto>> {
    const search = query.search?.trim();
    const where: Prisma.SupportTicketWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(search
        ? {
            OR: [
              { subject: { contains: search, mode: 'insensitive' } },
              { ticketNumber: { contains: search, mode: 'insensitive' } },
              { organization: { name: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    return this.db.withSystem(async (tx) => {
      const [total, rows] = await Promise.all([
        tx.supportTicket.count({ where }),
        tx.supportTicket.findMany({
          where,
          include: { organization: { select: { name: true } } },
          orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);
      return {
        items: rows.map((t) => toSupportTicketDto(t)),
        total,
        page: query.page,
        pageSize: query.pageSize,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      };
    });
  }

  async getSupportTicket(ticketId: string): Promise<SupportTicketDto> {
    const ticket = await this.db.withSystem((tx) =>
      tx.supportTicket.findUnique({
        where: { id: ticketId },
        include: { organization: { select: { name: true } }, messages: { orderBy: { createdAt: 'asc' } } },
      }),
    );
    if (!ticket) throw new AppException('TICKET_NOT_FOUND', 'Support ticket not found.', 404);
    return toSupportTicketDto(ticket, ticket.messages);
  }

  async updateSupportTicket(
    ticketId: string,
    input: z.infer<typeof updateSupportTicketSchema>,
    actor: PlatformActor,
  ): Promise<SupportTicketDto> {
    await this.db.withSystem(async (tx) => {
      const existing = await tx.supportTicket.findUnique({ where: { id: ticketId } });
      if (!existing) throw new AppException('TICKET_NOT_FOUND', 'Support ticket not found.', 404);
      await tx.supportTicket.update({
        where: { id: ticketId },
        data: {
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.assignedToId !== undefined ? { assignedToId: input.assignedToId } : {}),
          updatedAt: new Date(),
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: existing.organizationId,
          actorUserId: actor.userId,
          actorType: 'USER',
          actorName: actor.name,
          action: 'platform.support_ticket_updated',
          entityType: 'support_ticket',
          entityId: ticketId,
          metadata: { fields: Object.keys(input) } as Prisma.InputJsonValue,
          ip: actor.ip ?? null,
          userAgent: actor.userAgent ?? null,
        },
      });
    });
    return this.getSupportTicket(ticketId);
  }

  async replySupportTicket(
    ticketId: string,
    input: { body: string; status?: SupportTicketDto['status'] },
    actor: PlatformActor,
  ): Promise<SupportTicketDto> {
    await this.db.withSystem(async (tx) => {
      const ticket = await tx.supportTicket.findUnique({ where: { id: ticketId } });
      if (!ticket) throw new AppException('TICKET_NOT_FOUND', 'Support ticket not found.', 404);
      await tx.supportMessage.create({
        data: {
          organizationId: ticket.organizationId,
          ticketId,
          authorId: actor.userId,
          authorName: actor.name,
          isStaff: true,
          body: input.body,
        },
      });
      const nextStatus = input.status ?? (ticket.status === 'OPEN' ? 'IN_PROGRESS' : ticket.status);
      await tx.supportTicket.update({
        where: { id: ticketId },
        data: { status: nextStatus, updatedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          organizationId: ticket.organizationId,
          actorUserId: actor.userId,
          actorType: 'USER',
          actorName: actor.name,
          action: 'platform.support_reply',
          entityType: 'support_ticket',
          entityId: ticketId,
          metadata: { status: nextStatus } as Prisma.InputJsonValue,
          ip: actor.ip ?? null,
          userAgent: actor.userAgent ?? null,
        },
      });
    });
    return this.getSupportTicket(ticketId);
  }

  // -------------------------------------------------------------------------
  // Audit logs & settings
  // -------------------------------------------------------------------------

  async listAuditLogs(query: z.infer<typeof auditLogQuerySchema>): Promise<Paginated<AuditLogDto>> {
    const search = query.search?.trim();
    const where: Prisma.AuditLogWhereInput = {
      ...(query.action ? { action: { contains: query.action, mode: 'insensitive' } } : {}),
      ...(query.organizationId ? { organizationId: query.organizationId } : {}),
      ...(query.actorUserId ? { actorUserId: query.actorUserId } : {}),
      ...(search
        ? {
            OR: [
              { action: { contains: search, mode: 'insensitive' } },
              { actorName: { contains: search, mode: 'insensitive' } },
              { entityType: { contains: search, mode: 'insensitive' } },
              { organization: { name: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    return this.db.withSystem(async (tx) => {
      const [total, rows] = await Promise.all([
        tx.auditLog.count({ where }),
        tx.auditLog.findMany({
          where,
          include: { organization: { select: { name: true } } },
          orderBy: { createdAt: 'desc' },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);
      return {
        items: rows.map((l) => ({
          id: l.id,
          organizationId: l.organizationId,
          organizationName: l.organization?.name ?? null,
          actorUserId: l.actorUserId,
          actorName: l.actorName,
          actorType: l.actorType as AuditLogDto['actorType'],
          action: l.action,
          entityType: l.entityType,
          entityId: l.entityId,
          metadata: (l.metadata ?? {}) as Record<string, unknown>,
          ip: l.ip,
          createdAt: l.createdAt.toISOString(),
        })),
        total,
        page: query.page,
        pageSize: query.pageSize,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      };
    });
  }

  async listSettings(): Promise<Array<{ key: string; value: unknown; updatedAt: string }>> {
    const rows = await this.db.withSystem((tx) => tx.platformSetting.findMany({ orderBy: { key: 'asc' } }));
    return rows.map((s) => ({ key: s.key, value: s.value, updatedAt: s.updatedAt.toISOString() }));
  }

  async upsertSetting(input: { key: string; value?: unknown }, actor: PlatformActor): Promise<{ key: string; value: unknown; updatedAt: string }> {
    const value = (input.value ?? null) as Prisma.InputJsonValue;
    const saved = await this.db.withSystem(async (tx) => {
      const row = await tx.platformSetting.upsert({
        where: { key: input.key },
        update: { value, updatedById: actor.userId },
        create: { key: input.key, value, updatedById: actor.userId },
      });
      await tx.auditLog.create({
        data: {
          organizationId: null,
          actorUserId: actor.userId,
          actorType: 'USER',
          actorName: actor.name,
          action: 'platform.setting_updated',
          entityType: 'platform_setting',
          entityId: null,
          metadata: { key: input.key } as Prisma.InputJsonValue,
          ip: actor.ip ?? null,
          userAgent: actor.userAgent ?? null,
        },
      });
      return row;
    });
    return { key: saved.key, value: saved.value, updatedAt: saved.updatedAt.toISOString() };
  }
}


