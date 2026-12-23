'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CreditCard, Crown, Receipt, Sparkles } from 'lucide-react';
import type { CheckoutResponse, PaymentDto, PlanDto, SubscriptionDto } from '@queueless/shared';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatCurrency, formatDate } from '@/lib/format';
import { DashboardShell } from '@/components/dashboard-shell';
import { ErrorBanner, Modal, PageHeader, SkeletonRows, StatusPill } from '@/components/ui';
import { useToast } from '@/components/toast';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void; on: (event: string, cb: () => void) => void };
  }
}

function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') return resolve(false);
    if (window.Razorpay) return resolve(true);
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

function limit(n: number, unit: string): string {
  if (n >= 1000000) return `Unlimited ${unit}`;
  return `${n.toLocaleString('en-IN')} ${unit}`;
}

export default function BillingPage() {
  const { activeOrgId, activeMembership } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [cycle, setCycle] = useState<'MONTHLY' | 'YEARLY'>('MONTHLY');
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const plansQuery = useQuery({ queryKey: ['plans'], queryFn: () => api<PlanDto[]>('/billing/plans', { org: false }) });
  const subQuery = useQuery({ queryKey: ['subscription', activeOrgId], queryFn: () => api<SubscriptionDto>('/billing/subscription') });
  const paymentsQuery = useQuery({ queryKey: ['payments', activeOrgId], queryFn: () => api<PaymentDto[]>('/billing/payments') });

  const plans = plansQuery.data ?? [];
  const sub = subQuery.data;
  const payments = paymentsQuery.data ?? [];

  async function refresh() {
    await Promise.all([qc.invalidateQueries({ queryKey: ['subscription'] }), qc.invalidateQueries({ queryKey: ['payments'] }), qc.invalidateQueries({ queryKey: ['org'] })]);
  }

  async function activate(plan: PlanDto) {
    setBusy(plan.code);
    try {
      if (plan.priceMonthlyInPaise === 0) {
        const res = await api<CheckoutResponse>('/billing/checkout', { method: 'POST', body: { planCode: plan.code, billingCycle: cycle } });
        if (res.mode === 'test') {
          await api('/billing/dev-activate', { method: 'POST', body: { planCode: plan.code, billingCycle: cycle } });
        }
        toast.success(`Switched to ${plan.name}.`);
        await refresh();
        return;
      }
      const checkout = await api<CheckoutResponse>('/billing/checkout', { method: 'POST', body: { planCode: plan.code, billingCycle: cycle } });
      if (checkout.mode === 'test') {
        await api('/billing/dev-activate', { method: 'POST', body: { planCode: plan.code, billingCycle: cycle } });
        toast.success(`Test payment successful. ${plan.name} is now active.`);
        await refresh();
        return;
      }
      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        toast.error('Could not load the payment gateway script. Check your connection and try again.');
        return;
      }
      const rzp = new window.Razorpay({
        key: checkout.keyId,
        order_id: checkout.orderId,
        amount: checkout.amountInPaise,
        currency: checkout.currency,
        name: 'QueueLess',
        description: `${checkout.planName} plan · ${cycle === 'YEARLY' ? 'Yearly' : 'Monthly'}`,
        prefill: checkout.prefill ?? {},
        theme: { color: '#635BFF' },
        handler: async (response: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
          try {
            await api('/billing/verify', { method: 'POST', body: response });
            toast.success(`${plan.name} is now active.`);
            await refresh();
          } catch (err) {
            toast.error(errorMessage(err));
          }
        },
      });
      rzp.on('payment.failed', () => toast.error('Payment failed or was cancelled. You have not been charged.'));
      rzp.open();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function cancel() {
    setBusy('cancel');
    try {
      await api('/billing/cancel', { method: 'POST', body: {} });
      toast.success('Subscription cancelled. You keep access until the end of the billing period.');
      setConfirmCancel(false);
      await refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (subQuery.isLoading || plansQuery.isLoading) {
    return (
      <DashboardShell>
        <PageHeader title="Billing & plan" />
        <div className="card"><SkeletonRows rows={6} /></div>
      </DashboardShell>
    );
  }

  if (subQuery.isError || !sub) {
    return (
      <DashboardShell>
        <PageHeader title="Billing & plan" />
        <ErrorBanner message={errorMessage(subQuery.error)} onRetry={() => subQuery.refetch()} />
        {subQuery.isError && errorMessage(subQuery.error).toLowerCase().includes('permission') && <p className="text-sm text-slate-500">Ask the workspace owner to manage billing for this organization.</p>}
      </DashboardShell>
    );
  }

  const currentPlan = sub.plan;
  const usage = sub.usage;
  const bars = [
    { label: 'Branches', value: usage.branches, max: currentPlan.maxBranches },
    { label: 'Staff', value: usage.staff, max: currentPlan.maxStaff },
    { label: 'Counters', value: usage.counters, max: currentPlan.maxCounters },
    { label: 'Tokens this month', value: usage.tokensThisMonth, max: currentPlan.maxMonthlyTokens },
  ];

  return (
    <DashboardShell>
      <PageHeader title="Billing & plan" subtitle="Manage your subscription, usage and payment history." />

      <div className="card mb-6 overflow-hidden">
        <div className="flex flex-col gap-4 bg-gradient-to-r from-ink to-slate-800 p-6 text-white sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-white/60">Current plan</p>
            <div className="mt-1 flex items-center gap-2.5">
              <Crown className="h-6 w-6 text-amber-300" />
              <h2 className="text-2xl font-extrabold">{currentPlan.name}</h2>
              <StatusPill status={sub.status} />
              {sub.cancelAtPeriodEnd && <span className="badge-rose">Cancels at period end</span>}
            </div>
            <p className="mt-2 text-sm text-white/70">
              {currentPlan.priceMonthlyInPaise === 0 ? 'Free forever' : `${formatCurrency(sub.billingCycle === 'YEARLY' ? currentPlan.priceYearlyInPaise : currentPlan.priceMonthlyInPaise)} / ${sub.billingCycle === 'YEARLY' ? 'year' : 'month'}`}
              {' · '}Current period ends {formatDate(sub.currentPeriodEnd)}
            </p>
            {activeMembership?.demoMode && <p className="mt-1 text-xs text-white/50">Demo workspace: plan changes are simulated and no money moves.</p>}
          </div>
          <div className="flex shrink-0 gap-2">
            {sub.cancelAtPeriodEnd ? (
              <button className="btn bg-white/10 text-white hover:bg-white/20" disabled={busy === currentPlan.code} onClick={() => activate(currentPlan)}><Sparkles className="h-4 w-4" /> Resume plan</button>
            ) : currentPlan.priceMonthlyInPaise > 0 ? (
              <button className="btn border border-white/20 bg-white/10 text-white hover:bg-white/20" onClick={() => setConfirmCancel(true)}>Cancel subscription</button>
            ) : null}
          </div>
        </div>
        <div className="grid gap-5 p-6 sm:grid-cols-2 lg:grid-cols-4">
          {bars.map((b) => {
            const unlimited = b.max >= 1000000;
            const percent = unlimited ? 0 : Math.min(100, Math.round((b.value / Math.max(1, b.max)) * 100));
            const close = !unlimited && percent >= 80;
            return (
              <div key={b.label}>
                <div className="flex items-baseline justify-between text-sm">
                  <span className="font-medium text-slate-600">{b.label}</span>
                  <span className={`text-xs font-semibold ${close ? 'text-amber-600' : 'text-slate-500'}`}>{b.value.toLocaleString('en-IN')} / {unlimited ? 'Unlimited' : b.max.toLocaleString('en-IN')}</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
                  <div className={`h-full rounded-full ${close ? 'bg-amber-500' : 'bg-brand-500'}`} style={{ width: unlimited ? '12%' : `${percent}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-ink">Plans</h2>
          <p className="text-sm text-slate-500">Upgrade or switch plans at any time.</p>
        </div>
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
          <button onClick={() => setCycle('MONTHLY')} className={`rounded-lg px-3.5 py-1.5 text-sm font-semibold ${cycle === 'MONTHLY' ? 'bg-ink text-white' : 'text-slate-600'}`}>Monthly</button>
          <button onClick={() => setCycle('YEARLY')} className={`rounded-lg px-3.5 py-1.5 text-sm font-semibold ${cycle === 'YEARLY' ? 'bg-ink text-white' : 'text-slate-600'}`}>Yearly</button>
        </div>
      </div>

      {plansQuery.isError && <ErrorBanner message={errorMessage(plansQuery.error)} onRetry={() => plansQuery.refetch()} />}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {plans.map((plan) => {
          const isCurrent = plan.code === currentPlan.code;
          const price = cycle === 'YEARLY' ? plan.priceYearlyInPaise : plan.priceMonthlyInPaise;
          const isFree = plan.priceMonthlyInPaise === 0;
          return (
            <div key={plan.id} className={`card flex flex-col p-5 ${isCurrent ? 'border-brand-300 ring-2 ring-brand-500/20' : ''}`}>
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-ink">{plan.name}</h3>
                {isCurrent && <span className="badge-brand">Current</span>}
              </div>
              <p className="mt-1 min-h-[36px] text-xs text-slate-500">{plan.description}</p>
              <p className="mt-3 text-2xl font-extrabold tracking-tight text-ink">{isFree ? 'Free' : formatCurrency(price)}<span className="text-xs font-medium text-slate-500">{isFree ? '' : cycle === 'YEARLY' ? '/yr' : '/mo'}</span></p>
              <ul className="mt-4 flex-1 space-y-2 text-xs text-slate-600">
                <li className="flex gap-1.5"><Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" />{limit(plan.maxBranches, plan.maxBranches === 1 ? 'branch' : 'branches')}</li>
                <li className="flex gap-1.5"><Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" />{limit(plan.maxStaff, 'staff')}</li>
                <li className="flex gap-1.5"><Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" />{limit(plan.maxCounters, 'counters')}</li>
                <li className="flex gap-1.5"><Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" />{plan.maxMonthlyTokens === 0 ? 'Unlimited monthly tokens' : limit(plan.maxMonthlyTokens, 'tokens / month')}</li>
                {plan.features.slice(0, 3).map((f) => <li key={f} className="flex gap-1.5"><Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" />{f}</li>)}
              </ul>
              <button
                className={`mt-5 w-full ${isCurrent ? 'btn-secondary' : plan.code === 'ENTERPRISE' ? 'btn-dark' : 'btn-primary'}`}
                disabled={busy !== null || (isCurrent && !sub.cancelAtPeriodEnd) || (isCurrent && sub.billingCycle === cycle)}
                onClick={() => activate(plan)}
              >
                {busy === plan.code ? 'Processing...' : isCurrent ? (sub.billingCycle === cycle && !sub.cancelAtPeriodEnd ? 'Active plan' : cycle === 'YEARLY' ? 'Switch to yearly' : 'Switch to monthly') : isFree ? 'Switch to Free' : plan.code === 'ENTERPRISE' ? 'Choose Enterprise' : `Upgrade to ${plan.name}`}
              </button>
            </div>
          );
        })}
      </div>

      <div className="card mt-8 overflow-hidden">
        <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-4">
          <Receipt className="h-4 w-4 text-brand-500" />
          <h2 className="font-bold text-ink">Payment history</h2>
        </div>
        {paymentsQuery.isLoading ? (
          <SkeletonRows rows={3} />
        ) : payments.length === 0 ? (
          <div className="flex items-center gap-2 px-5 py-8 text-sm text-slate-500"><CreditCard className="h-4 w-4" /> No payments yet. You are on the Free plan or haven&apos;t upgraded.</div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Date</th><th>Provider</th><th>Amount</th><th>Status</th><th>Method</th><th>Reference</th></tr></thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="whitespace-nowrap">{formatDate(p.createdAt)}</td>
                    <td className="uppercase">{p.provider}</td>
                    <td className="font-semibold text-ink">{formatCurrency(p.amountInPaise, true)}</td>
                    <td><StatusPill status={p.status} /></td>
                    <td>{p.method ?? '-'}</td>
                    <td className="font-mono text-xs text-slate-500">{p.providerPaymentId ?? p.providerOrderId ?? '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={confirmCancel}
        onClose={() => setConfirmCancel(false)}
        title="Cancel your subscription?"
        size="sm"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setConfirmCancel(false)}>Keep plan</button>
            <button className="btn-danger" disabled={busy === 'cancel'} onClick={cancel}>{busy === 'cancel' ? 'Cancelling...' : 'Cancel subscription'}</button>
          </>
        }
      >
        <p className="text-sm text-slate-600">Your <span className="font-semibold text-ink">{currentPlan.name}</span> plan stays active until {formatDate(sub.currentPeriodEnd)}. After that your workspace moves to the Free plan limits. You can resume the plan before the period ends.</p>
      </Modal>
    </DashboardShell>
  );
}
