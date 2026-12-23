import { Injectable, Logger } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import type { Payment, Prisma, SubscriptionPlan, Tx } from '@queueless/database';
import type { CheckoutResponse, PaymentDto, PlanDto, SubscriptionDto } from '@queueless/shared';
import type { checkoutSchema, devActivateSchema, verifyPaymentSchema } from '@queueless/validation';
import type { z } from 'zod';
import { AppException } from '../common/app-exception';
import type { RequestOrg } from '../common/request.types';
import { AppConfigService } from '../core/config.service';
import { CryptoService } from '../core/crypto.service';
import { DatabaseService } from '../core/database.service';
import { PlanLimitsService } from '../organizations/plan-limits.service';

type CheckoutBody = z.infer<typeof checkoutSchema>;
type VerifyBody = z.infer<typeof verifyPaymentSchema>;
type DevActivateBody = z.infer<typeof devActivateSchema>;

interface ActorInfo {
  userId: string;
  name: string;
  email: string;
  ip?: string | null;
  userAgent?: string | null;
}

function addPeriod(start: Date, cycle: 'MONTHLY' | 'YEARLY'): Date {
  const end = new Date(start);
  if (cycle === 'YEARLY') end.setFullYear(end.getFullYear() + 1);
  else end.setMonth(end.getMonth() + 1);
  return end;
}

function toPaymentDto(p: Payment): PaymentDto {
  return {
    id: p.id,
    organizationId: p.organizationId,
    provider: p.provider,
    providerOrderId: p.providerOrderId,
    providerPaymentId: p.providerPaymentId,
    amountInPaise: p.amountInPaise,
    currency: p.currency,
    status: p.status,
    method: p.method,
    createdAt: p.createdAt.toISOString(),
    paidAt: p.paidAt ? p.paidAt.toISOString() : null,
  };
}

@Injectable()
export class BillingService {
  private readonly logger = new Logger('BillingService');

  constructor(
    private readonly db: DatabaseService,
    private readonly config: AppConfigService,
    private readonly crypto: CryptoService,
    private readonly plans: PlanLimitsService,
  ) {}

  private get liveMode(): boolean {
    return !this.config.paymentsTestMode && Boolean(this.config.razorpay.keyId && this.config.razorpay.keySecret);
  }

  // -------------------------------------------------------------------------
  // Plans & subscription
  // -------------------------------------------------------------------------

  async listPublicPlans(): Promise<PlanDto[]> {
    const rows = await this.db.withSystem((tx) =>
      tx.subscriptionPlan.findMany({ where: { isActive: true, isPublic: true }, orderBy: { sortOrder: 'asc' } }),
    );
    return rows.map((p) => this.plans.mapPlan(p));
  }

  async getSubscription(org: RequestOrg): Promise<SubscriptionDto> {
    return this.db.withTenant(org.organizationId, (tx) =>
      this.plans.getSubscriptionDto(tx, org.organizationId, org.demoMode),
    );
  }

  async listPayments(org: RequestOrg): Promise<PaymentDto[]> {
    return this.db.withTenant(org.organizationId, async (tx) => {
      const rows = await tx.payment.findMany({
        where: { organizationId: org.organizationId },
        orderBy: { createdAt: 'desc' },
        take: 50,
      });
      return rows.map(toPaymentDto);
    });
  }

  private async findPlan(tx: Tx, code: string): Promise<SubscriptionPlan> {
    const plan = await tx.subscriptionPlan.findFirst({ where: { code: code.trim().toUpperCase(), isActive: true } });
    if (!plan) throw new AppException('PLAN_NOT_FOUND', 'The selected plan is not available.', 404);
    return plan;
  }

  private async loadOrgBasics(tx: Tx, organizationId: string): Promise<{ id: string; name: string; currency: string }> {
    const organization = await tx.organization.findFirst({
      where: { id: organizationId, deletedAt: null },
      select: { id: true, name: true, currency: true },
    });
    if (!organization) throw new AppException('ORG_NOT_FOUND', 'Organization not found.', 404);
    return organization;
  }

  // -------------------------------------------------------------------------
  // Checkout & verification
  // -------------------------------------------------------------------------

  async createCheckout(org: RequestOrg, actor: ActorInfo, input: CheckoutBody): Promise<CheckoutResponse> {
    const plan = await this.db.withTenant(org.organizationId, (tx) => this.findPlan(tx, input.planCode));
    const amountInPaise = input.billingCycle === 'YEARLY' ? plan.priceYearlyInPaise : plan.priceMonthlyInPaise;
    if (plan.priceMonthlyInPaise <= 0 || amountInPaise <= 0) {
      throw new AppException(
        'PLAN_NOT_PURCHASABLE',
        plan.priceMonthlyInPaise <= 0
          ? 'The Free plan does not require checkout. Switch to it from the billing page.'
          : 'This plan is not available for the selected billing cycle.',
        400,
      );
    }

    const orgInfo = await this.db.withTenant(org.organizationId, (tx) => this.loadOrgBasics(tx, org.organizationId));

    if (!this.liveMode) {
      const orderId = `test_order_${this.crypto.randomId(14)}`;
      await this.db.withTenant(org.organizationId, async (tx) => {
        await tx.payment.create({
          data: {
            organizationId: org.organizationId,
            planId: plan.id,
            provider: 'TEST',
            providerOrderId: orderId,
            amountInPaise,
            currency: plan.currency,
            status: 'CREATED',
            notes: { planCode: plan.code, billingCycle: input.billingCycle, mode: 'test' } as Prisma.InputJsonValue,
          },
        });
      });
      return {
        mode: 'test',
        orderId,
        amountInPaise,
        currency: plan.currency,
        planName: plan.name,
        organizationName: orgInfo.name,
        testMode: true,
      };
    }

    let order: { id: string; amount: number; currency: string };
    try {
      const res = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${this.config.razorpay.keyId}:${this.config.razorpay.keySecret}`).toString('base64')}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountInPaise,
          currency: plan.currency,
          receipt: `ql_${Date.now().toString(36)}`,
          notes: { organizationId: org.organizationId, planCode: plan.code, billingCycle: input.billingCycle },
        }),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        this.logger.error(`Razorpay order creation failed (${res.status}): ${body.slice(0, 300)}`);
        throw new Error('provider error');
      }
      order = (await res.json()) as { id: string; amount: number; currency: string };
    } catch (err) {
      this.logger.error('Razorpay order creation failed', err instanceof Error ? err.message : String(err));
      throw new AppException('PAYMENT_PROVIDER_ERROR', 'Could not start checkout with the payment provider. Please try again.', 502);
    }

    await this.db.withTenant(org.organizationId, async (tx) => {
      await tx.payment.create({
        data: {
          organizationId: org.organizationId,
          planId: plan.id,
          provider: 'RAZORPAY',
          providerOrderId: order.id,
          amountInPaise,
          currency: order.currency ?? plan.currency,
          status: 'CREATED',
          notes: { planCode: plan.code, billingCycle: input.billingCycle } as Prisma.InputJsonValue,
        },
      });
    });

    return {
      mode: 'razorpay',
      orderId: order.id,
      amountInPaise,
      currency: order.currency ?? plan.currency,
      keyId: this.config.razorpay.keyId ?? undefined,
      planName: plan.name,
      organizationName: orgInfo.name,
      prefill: { name: actor.name, email: actor.email },
    };
  }

  private verifyRazorpaySignature(orderId: string, paymentId: string, signature: string): boolean {
    const secret = this.config.razorpay.keySecret;
    if (!secret) return false;
    const expected = createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
    return this.crypto.safeEqual(expected, signature);
  }

  private async activate(
    tx: Tx,
    params: {
      organizationId: string;
      plan: SubscriptionPlan;
      billingCycle: 'MONTHLY' | 'YEARLY';
      paymentId?: string | null;
      providerPaymentId?: string | null;
      method?: string | null;
      actorUserId?: string | null;
      actorName?: string | null;
      ip?: string | null;
      userAgent?: string | null;
    },
  ): Promise<void> {
    const now = new Date();
    const periodEnd = addPeriod(now, params.billingCycle);

    await tx.subscription.updateMany({
      where: { organizationId: params.organizationId, status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] } },
      data: { status: 'CANCELED', canceledAt: now, cancelAtPeriodEnd: false },
    });

    const subscription = await tx.subscription.create({
      data: {
        organizationId: params.organizationId,
        planId: params.plan.id,
        status: 'ACTIVE',
        billingCycle: params.billingCycle,
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
        trialEndsAt: null,
        cancelAtPeriodEnd: false,
      },
    });

    if (params.paymentId) {
      await tx.payment.update({
        where: { id: params.paymentId },
        data: {
          status: 'PAID',
          paidAt: now,
          subscriptionId: subscription.id,
          planId: params.plan.id,
          ...(params.providerPaymentId ? { providerPaymentId: params.providerPaymentId } : {}),
          ...(params.method ? { method: params.method } : {}),
        },
      });
    }

    await tx.auditLog.create({
      data: {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId ?? null,
        actorType: params.actorUserId ? 'USER' : 'SYSTEM',
        actorName: params.actorName ?? 'System',
        action: 'billing.plan_activated',
        entityType: 'subscription',
        entityId: subscription.id,
        metadata: {
          planCode: params.plan.code,
          billingCycle: params.billingCycle,
          currentPeriodEnd: periodEnd.toISOString(),
        } as Prisma.InputJsonValue,
        ip: params.ip ?? null,
        userAgent: params.userAgent ?? null,
      },
    });
  }

  async verifyPayment(org: RequestOrg, actor: ActorInfo, input: VerifyBody): Promise<SubscriptionDto> {
    if (!this.config.razorpay.keySecret) {
      throw new AppException('PAYMENT_PROVIDER_ERROR', 'Payment verification is not configured.', 503);
    }
    if (!this.verifyRazorpaySignature(input.razorpay_order_id, input.razorpay_payment_id, input.razorpay_signature)) {
      throw new AppException('PAYMENT_VERIFICATION_FAILED', 'We could not verify this payment. If money was deducted, contact support.', 400);
    }

    const result = await this.db.withTenant(org.organizationId, async (tx) => {
      const payment = await tx.payment.findFirst({
        where: { organizationId: org.organizationId, providerOrderId: input.razorpay_order_id },
      });
      if (!payment) throw new AppException('PAYMENT_NOT_FOUND', 'Payment record not found.', 404);
      if (payment.status === 'PAID') {
        return { alreadyProcessed: true as const };
      }
      const notes = (payment.notes ?? {}) as { planCode?: string; billingCycle?: 'MONTHLY' | 'YEARLY' };
      const plan = await this.findPlan(tx, notes.planCode ?? '');
      await this.activate(tx, {
        organizationId: org.organizationId,
        plan,
        billingCycle: notes.billingCycle ?? 'MONTHLY',
        paymentId: payment.id,
        providerPaymentId: input.razorpay_payment_id,
        method: 'razorpay',
        actorUserId: actor.userId,
        actorName: actor.name,
        ip: actor.ip,
        userAgent: actor.userAgent,
      });
      return { alreadyProcessed: false as const };
    });

    this.logger.log(`Payment verified for org ${org.organizationId} (alreadyProcessed=${result.alreadyProcessed})`);
    return this.getSubscription(org);
  }

  async devActivate(org: RequestOrg, actor: ActorInfo, input: DevActivateBody): Promise<SubscriptionDto> {
    if (!this.config.paymentsTestMode || this.config.isProduction) {
      throw new AppException('TEST_MODE_DISABLED', 'Test-mode activation is not available in this environment.', 403);
    }
    await this.db.withTenant(org.organizationId, async (tx) => {
      const plan = await this.findPlan(tx, input.planCode);
      const amountInPaise = input.billingCycle === 'YEARLY' ? plan.priceYearlyInPaise : plan.priceMonthlyInPaise;
      const payment = await tx.payment.create({
        data: {
          organizationId: org.organizationId,
          planId: plan.id,
          provider: 'TEST',
          providerPaymentId: `test_pay_${this.crypto.randomId(14)}`,
          amountInPaise,
          currency: plan.currency,
          status: 'CREATED',
          notes: { planCode: plan.code, billingCycle: input.billingCycle, mode: 'test' } as Prisma.InputJsonValue,
        },
      });
      await this.activate(tx, {
        organizationId: org.organizationId,
        plan,
        billingCycle: input.billingCycle,
        paymentId: payment.id,
        method: 'test',
        actorUserId: actor.userId,
        actorName: actor.name,
        ip: actor.ip,
        userAgent: actor.userAgent,
      });
    });
    return this.getSubscription(org);
  }

  async cancelSubscription(org: RequestOrg, actor: ActorInfo): Promise<SubscriptionDto> {
    const changed = await this.db.withTenant(org.organizationId, async (tx) => {
      const active = await tx.subscription.findFirst({
        where: { organizationId: org.organizationId, status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] } },
        include: { plan: true },
        orderBy: { createdAt: 'desc' },
      });
      if (!active || active.plan.priceMonthlyInPaise <= 0) {
        throw new AppException('NOTHING_TO_CANCEL', 'You are on the Free plan — there is no paid subscription to cancel.', 409);
      }
      if (!active.cancelAtPeriodEnd) {
        await tx.subscription.update({ where: { id: active.id }, data: { cancelAtPeriodEnd: true } });
        await tx.auditLog.create({
          data: {
            organizationId: org.organizationId,
            actorUserId: actor.userId,
            actorType: 'USER',
            actorName: actor.name,
            action: 'billing.subscription_canceled',
            entityType: 'subscription',
            entityId: active.id,
            metadata: { planCode: active.plan.code, currentPeriodEnd: active.currentPeriodEnd.toISOString() } as Prisma.InputJsonValue,
            ip: actor.ip ?? null,
            userAgent: actor.userAgent ?? null,
          },
        });
      }
      return true;
    });
    void changed;
    return this.getSubscription(org);
  }

  // -------------------------------------------------------------------------
  // Razorpay webhook
  // -------------------------------------------------------------------------

  async handleRazorpayWebhook(rawBody: Buffer | undefined, signature: string | undefined, body: unknown): Promise<{ received: true }> {
    const secret = this.config.razorpay.webhookSecret;
    if (!secret) {
      throw new AppException('WEBHOOK_NOT_CONFIGURED', 'Webhook processing is not configured.', 503);
    }
    const payload = rawBody ?? Buffer.from(JSON.stringify(body ?? {}));
    const expected = createHmac('sha256', secret).update(payload).digest('hex');
    if (!signature || !this.crypto.safeEqual(expected, signature)) {
      throw new AppException('INVALID_SIGNATURE', 'Webhook signature verification failed.', 400);
    }

    const event = (body ?? {}) as {
      event?: string;
      payload?: { payment?: { entity?: { id?: string; order_id?: string; method?: string; amount?: number; notes?: Record<string, string> } } };
    };
    const entity = event.payload?.payment?.entity;
    if (!entity?.order_id) return { received: true as const };

    const payment = await this.db.withSystem((tx) =>
      tx.payment.findUnique({ where: { providerOrderId: entity!.order_id! } }),
    );
    if (!payment) return { received: true as const };

    if (event.event === 'payment.captured' || event.event === 'order.paid') {
      if (payment.status === 'PAID') return { received: true as const };
      await this.db.withTenant(payment.organizationId, async (tx) => {
        const fresh = await tx.payment.findUnique({ where: { id: payment.id } });
        if (!fresh || fresh.status === 'PAID') return;
        const notes = (fresh.notes ?? {}) as { planCode?: string; billingCycle?: 'MONTHLY' | 'YEARLY' };
        if (!notes.planCode) return;
        const plan = await this.findPlan(tx, notes.planCode);
        await this.activate(tx, {
          organizationId: payment.organizationId,
          plan,
          billingCycle: notes.billingCycle ?? 'MONTHLY',
          paymentId: fresh.id,
          providerPaymentId: entity.id ?? null,
          method: entity.method ?? 'razorpay',
          actorName: 'Razorpay webhook',
        });
      });
    } else if (event.event === 'payment.failed') {
      await this.db.withTenant(payment.organizationId, async (tx) => {
        await tx.payment.updateMany({
          where: { id: payment.id, status: 'CREATED' },
          data: { status: 'FAILED', providerPaymentId: entity.id ?? null, method: entity.method ?? null },
        });
      });
    }
    return { received: true as const };
  }
}
