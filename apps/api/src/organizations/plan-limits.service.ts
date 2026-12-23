import { Injectable } from '@nestjs/common';
import type { Organization, Subscription, SubscriptionPlan, Tx } from '@queueless/database';
import type { PlanDto, PlanUsage, SubscriptionDto } from '@queueless/shared';
import { AppException } from '../common/app-exception';
import { DatabaseService } from '../core/database.service';

const ACTIVE_SUBSCRIPTION_STATUSES = ['ACTIVE', 'TRIALING', 'PAST_DUE'] as const;

function startOfMonthUtc(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

@Injectable()
export class PlanLimitsService {
  constructor(private readonly db: DatabaseService) {}

  mapPlan(plan: SubscriptionPlan): PlanDto {
    return {
      id: plan.id,
      code: plan.code,
      name: plan.name,
      description: plan.description,
      priceMonthlyInPaise: plan.priceMonthlyInPaise,
      priceYearlyInPaise: plan.priceYearlyInPaise,
      currency: plan.currency,
      maxBranches: plan.maxBranches,
      maxStaff: plan.maxStaff,
      maxCounters: plan.maxCounters,
      maxMonthlyTokens: plan.maxMonthlyTokens,
      features: Array.isArray(plan.features) ? plan.features.filter((f): f is string => typeof f === 'string') : [],
      isActive: plan.isActive,
      isPublic: plan.isPublic,
      sortOrder: plan.sortOrder,
    };
  }

  async freePlan(tx: Tx): Promise<SubscriptionPlan> {
    const plan = await tx.subscriptionPlan.findUnique({ where: { code: 'FREE' } });
    if (!plan) throw new Error('FREE subscription plan is missing; run the database seed');
    return plan;
  }

  async getActiveSubscription(
    tx: Tx,
    organizationId: string,
  ): Promise<(Subscription & { plan: SubscriptionPlan }) | null> {
    return tx.subscription.findFirst({
      where: { organizationId, status: { in: [...ACTIVE_SUBSCRIPTION_STATUSES] } },
      include: { plan: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  /** Plan that currently governs entitlements for the organization (falls back to FREE). */
  async resolvePlan(tx: Tx, organizationId: string): Promise<{ plan: SubscriptionPlan; subscription: Subscription | null }> {
    const active = await this.getActiveSubscription(tx, organizationId);
    if (active) return { plan: active.plan, subscription: active };
    return { plan: await this.freePlan(tx), subscription: null };
  }

  async getUsageCounts(tx: Tx, organizationId: string, demoMode: boolean): Promise<PlanUsage> {
    const monthStart = startOfMonthUtc();
    const [branches, staff, counters, tokensThisMonth] = await Promise.all([
      tx.branch.count({ where: { organizationId, deletedAt: null } }),
      tx.organizationMembership.count({
        where: { organizationId, role: { not: 'OWNER' }, status: { in: ['ACTIVE', 'INVITED'] } },
      }),
      tx.counter.count({ where: { organizationId, deletedAt: null } }),
      tx.queueToken.count({
        where: { organizationId, createdAt: { gte: monthStart }, ...(demoMode ? {} : { isDemo: false }) },
      }),
    ]);
    return { branches, staff, counters, tokensThisMonth };
  }

  async getSubscriptionDto(tx: Tx, organizationId: string, demoMode: boolean): Promise<SubscriptionDto> {
    const now = new Date();
    const active = await this.getActiveSubscription(tx, organizationId);
    const usage = await this.getUsageCounts(tx, organizationId, demoMode);
    if (active) {
      return {
        id: active.id,
        status: active.status,
        billingCycle: active.billingCycle,
        currentPeriodStart: active.currentPeriodStart.toISOString(),
        currentPeriodEnd: active.currentPeriodEnd.toISOString(),
        trialEndsAt: active.trialEndsAt ? active.trialEndsAt.toISOString() : null,
        cancelAtPeriodEnd: active.cancelAtPeriodEnd,
        plan: this.mapPlan(active.plan),
        usage,
      };
    }
    const free = await this.freePlan(tx);
    const end = new Date(now);
    end.setMonth(end.getMonth() + 1);
    return {
      id: 'free',
      status: 'ACTIVE',
      billingCycle: 'MONTHLY',
      currentPeriodStart: now.toISOString(),
      currentPeriodEnd: end.toISOString(),
      trialEndsAt: null,
      cancelAtPeriodEnd: false,
      plan: this.mapPlan(free),
      usage,
    };
  }

  async assertCanCreateToken(tx: Tx, org: Pick<Organization, 'id' | 'demoMode'>): Promise<void> {
    if (org.demoMode) return;
    const { plan } = await this.resolvePlan(tx, org.id);
    if (plan.maxMonthlyTokens <= 0) return;
    const monthStart = startOfMonthUtc();
    const used = await tx.queueToken.count({
      where: { organizationId: org.id, createdAt: { gte: monthStart }, isDemo: false },
    });
    if (used >= plan.maxMonthlyTokens) {
      throw new AppException(
        'PLAN_LIMIT_REACHED',
        `Your ${plan.name} plan includes ${plan.maxMonthlyTokens.toLocaleString()} tokens per month. Upgrade your plan to keep serving customers.`,
        403,
        { limit: 'tokens', planCode: plan.code, max: plan.maxMonthlyTokens, used },
      );
    }
  }

  async assertCanAddBranch(tx: Tx, organizationId: string): Promise<void> {
    const { plan } = await this.resolvePlan(tx, organizationId);
    const max = plan.maxBranches;
    if (max <= 0) return;
    const count = await tx.branch.count({ where: { organizationId, deletedAt: null } });
    if (count >= max) {
      throw new AppException(
        'PLAN_LIMIT_REACHED',
        `Your ${plan.name} plan allows up to ${max} branch${max === 1 ? '' : 'es'}. Upgrade your plan to add more.`,
        403,
        { limit: 'branches', planCode: plan.code, max, used: count },
      );
    }
  }

  async assertCanAddStaff(tx: Tx, organizationId: string, additional = 1): Promise<void> {
    const { plan } = await this.resolvePlan(tx, organizationId);
    const max = plan.maxStaff;
    if (max <= 0) return;
    const count = await tx.organizationMembership.count({
      where: { organizationId, role: { not: 'OWNER' }, status: { in: ['ACTIVE', 'INVITED'] } },
    });
    if (count + additional > max) {
      throw new AppException(
        'PLAN_LIMIT_REACHED',
        `Your ${plan.name} plan allows up to ${max} staff member${max === 1 ? '' : 's'}. Upgrade your plan to add more.`,
        403,
        { limit: 'staff', planCode: plan.code, max, used: count },
      );
    }
  }

  async assertCanAddCounter(tx: Tx, organizationId: string): Promise<void> {
    const { plan } = await this.resolvePlan(tx, organizationId);
    const max = plan.maxCounters;
    if (max <= 0) return;
    const count = await tx.counter.count({ where: { organizationId, deletedAt: null } });
    if (count >= max) {
      throw new AppException(
        'PLAN_LIMIT_REACHED',
        `Your ${plan.name} plan allows up to ${max} counter${max === 1 ? '' : 's'}. Upgrade your plan to add more.`,
        403,
        { limit: 'counters', planCode: plan.code, max, used: count },
      );
    }
  }

  /** Convenience for controllers that need a transaction only for entitlement checks. */
  async withTenant<T>(organizationId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.withTenant(organizationId, fn);
  }
}
