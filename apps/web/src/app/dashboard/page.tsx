'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Clock, ListOrdered, Plus, Timer, Users, UserPlus } from 'lucide-react';
import type { AnalyticsOverview, OrgDto, QueueListItem, SubscriptionDto } from '@queueless/shared';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { copyText, formatDate, minutesLabel } from '@/lib/format';
import { DashboardShell } from '@/components/dashboard-shell';
import { ErrorBanner, PageHeader, SkeletonRows, StatCard, StatusPill } from '@/components/ui';
import { WalkInModal } from '@/components/walk-in-modal';
import { useToast } from '@/components/toast';

interface OnboardingState {
  onboardingCompletedAt: string | null;
  completed: boolean;
  steps: Array<{ key: string; title: string; done: boolean }>;
}

export default function DashboardOverviewPage() {
  const { user, activeOrgId, can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [walkInOpen, setWalkInOpen] = useState(false);
  const canBilling = can('org:billing');

  const analyticsQuery = useQuery({
    queryKey: ['analytics', activeOrgId, 'today'],
    queryFn: () => api<AnalyticsOverview>('/analytics'),
    refetchInterval: 30_000,
  });
  const queuesQuery = useQuery({
    queryKey: ['queues', activeOrgId],
    queryFn: () => api<QueueListItem[]>('/queues'),
    refetchInterval: 20_000,
  });
  const orgQuery = useQuery({
    queryKey: ['org', activeOrgId],
    queryFn: () => api<OrgDto>('/organizations/current'),
  });
  const onboardingQuery = useQuery({
    queryKey: ['onboarding-state', activeOrgId],
    queryFn: () => api<OnboardingState>('/organizations/current/onboarding'),
  });
  const subscriptionQuery = useQuery({
    queryKey: ['subscription', activeOrgId],
    queryFn: () => api<SubscriptionDto>('/billing/subscription'),
    enabled: canBilling,
  });

  const kpis = analyticsQuery.data?.kpis;
  const queues = queuesQuery.data ?? [];
  const org = orgQuery.data;
  const onboarding = onboardingQuery.data;
  const subscription = subscriptionQuery.data;
  const billingHref = '/dashboard/billing';

  function joinLink(publicId: string): string {
    return `${window.location.origin}/q/${publicId}`;
  }

  return (
    <DashboardShell>
      <PageHeader
        title={`Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}, ${user?.name.split(' ')[0] ?? 'there'}`}
        subtitle={`Here's what's happening at ${org?.name ?? 'your workspace'} today.`}
        actions={
          <>
            <button className="btn-secondary" onClick={() => setWalkInOpen(true)} disabled={queues.length === 0}><UserPlus className="h-4 w-4" /> Add walk-in</button>
            <Link href="/dashboard/queues" className="btn-primary"><ListOrdered className="h-4 w-4" /> Manage queues</Link>
          </>
        }
      />

      {onboarding && !onboarding.completed && (
        <div className="card mb-6 flex flex-col gap-4 border-brand-100 bg-gradient-to-r from-brand-50 to-white p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-bold text-ink">Finish setting up your workspace</p>
            <p className="mt-1 text-sm text-slate-600">
              {onboarding.steps.filter((s) => s.done).length} of {onboarding.steps.length} steps done. Add your services, counters and staff to go live.
            </p>
          </div>
          <Link href="/onboarding" className="btn-primary shrink-0">Continue setup <ArrowRight className="h-4 w-4" /></Link>
        </div>
      )}

      {analyticsQuery.isError && <ErrorBanner message={errorMessage(analyticsQuery.error)} onRetry={() => analyticsQuery.refetch()} />}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {analyticsQuery.isLoading ? (
          Array.from({ length: 4 }).map((_, i) => <div key={i} className="card h-[124px] p-5"><div className="skeleton h-4 w-24" /><div className="skeleton mt-4 h-8 w-16" /></div>)
        ) : (
          <>
            <StatCard label="Waiting now" value={kpis?.waitingNow ?? 0} hint="Customers in queue across branches" icon={<Users className="h-5 w-5" />} tone="brand" />
            <StatCard label="Served today" value={kpis?.servedToday ?? 0} hint={`${kpis?.totalTokens ?? 0} total tokens today`} icon={<ListOrdered className="h-5 w-5" />} tone="green" />
            <StatCard label="Avg wait today" value={minutesLabel(kpis?.avgWaitMinutesToday ?? null)} hint="From join to being called" icon={<Clock className="h-5 w-5" />} tone="amber" />
            <StatCard label="Avg service time" value={minutesLabel(kpis?.avgServiceMinutesToday ?? null)} hint={`No-show rate ${Math.round((kpis?.noShowRateToday ?? 0) * 100)}% today`} icon={<Timer className="h-5 w-5" />} tone="sky" />
          </>
        )}
      </div>

      <div className="mt-8 flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-ink">Live queues</h2>
          <p className="text-sm text-slate-500">Open a queue console to call and manage tokens.</p>
        </div>
        <Link href="/dashboard/queues" className="text-sm font-semibold text-brand-600 hover:underline">View all</Link>
      </div>

      {queuesQuery.isError && <div className="mt-4"><ErrorBanner message={errorMessage(queuesQuery.error)} onRetry={() => queuesQuery.refetch()} /></div>}

      {queuesQuery.isLoading ? (
        <div className="card mt-4"><SkeletonRows rows={4} /></div>
      ) : queues.length === 0 ? (
        <div className="card mt-4 flex flex-col items-center justify-center px-6 py-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600"><ListOrdered className="h-5 w-5" /></div>
          <p className="mt-4 font-semibold text-ink">No queues yet</p>
          <p className="mt-1 max-w-sm text-sm text-slate-500">Create a branch and add your first service. A live queue is created automatically for every active service.</p>
          <Link href="/dashboard/services" className="btn-primary mt-5"><Plus className="h-4 w-4" /> Add a service</Link>
        </div>
      ) : (
        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {queues.map((q) => (
            <div key={q.id} className="card flex flex-col p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-bold text-ink">{q.serviceName}</p>
                  <p className="truncate text-xs text-slate-500">{q.branchName} · {q.name}</p>
                </div>
                <StatusPill status={q.status} />
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-center">
                <div><p className="text-xl font-bold text-ink">{q.waiting}</p><p className="text-[11px] text-slate-500">Waiting</p></div>
                <div><p className="text-xl font-bold text-ink">{q.serving}</p><p className="text-[11px] text-slate-500">Serving</p></div>
                <div><p className="text-xl font-bold text-ink">{q.eta.maxMinutes}<span className="text-xs font-semibold text-slate-400">m</span></p><p className="text-[11px] text-slate-500">New joiner ETA</p></div>
              </div>
              <div className="mt-4 flex items-center gap-2">
                <Link href={`/dashboard/queue/${q.id}`} className="btn-primary btn-sm flex-1">Open console</Link>
                <button
                  className="btn-secondary btn-sm"
                  onClick={async () => {
                    const ok = await copyText(joinLink(q.publicId));
                    if (ok) toast.success('Join link copied.');
                    else toast.error('Could not copy link.');
                  }}
                >
                  Copy join link
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="card mt-8 flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          {subscription ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold text-ink">{subscription.plan.name} plan</p>
                <StatusPill status={subscription.status} />
                {subscription.cancelAtPeriodEnd && <span className="badge-amber">Cancels at period end</span>}
              </div>
              <p className="mt-0.5 text-sm text-slate-500">
                {subscription.plan.priceMonthlyInPaise === 0 && subscription.plan.priceYearlyInPaise === 0
                  ? 'Free forever. Upgrade anytime as your team grows.'
                  : subscription.status === 'TRIALING' && subscription.trialEndsAt
                    ? `Trial ends ${formatDate(subscription.trialEndsAt)}. Track usage, upgrade or download invoices anytime.`
                    : `${subscription.cancelAtPeriodEnd ? 'Access until' : 'Renews'} ${formatDate(subscription.currentPeriodEnd)}. Track usage, upgrade or download payment history anytime.`}
              </p>
            </>
          ) : (
            <>
              <p className="font-semibold text-ink">Plan & billing</p>
              <p className="mt-0.5 text-sm text-slate-500">Track usage, upgrade or download payment history anytime.</p>
            </>
          )}
        </div>
        <Link href={billingHref} className="btn-secondary btn-sm shrink-0">Open billing</Link>
      </div>

      <WalkInModal
        open={walkInOpen}
        onClose={() => setWalkInOpen(false)}
        queues={queues}
        onCreated={() => {
          void qc.invalidateQueries({ queryKey: ['analytics'] });
        }}
      />
    </DashboardShell>
  );
}
