'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, Circle, Rocket } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ErrorBanner, FullPageLoader, Logo } from '@/components/ui';
import { useToast } from '@/components/toast';

interface OnboardingState {
  onboardingStep: number;
  onboardingCompletedAt: string | null;
  completed: boolean;
  steps: Array<{ key: string; title: string; description: string; done: boolean; optional: boolean; href: string }>;
  counts: { branches: number; services: number; counters: number; staff: number; displays: number; tokens: number };
}

export default function OnboardingPage() {
  const router = useRouter();
  const toast = useToast();
  const { user, loading, memberships, activeMembership } = useAuth();

  useEffect(() => {
    if (!loading && !user) router.replace('/login?next=/onboarding');
    if (!loading && user && memberships.length === 0) router.replace('/my-tickets');
  }, [loading, user, memberships, router]);

  const stateQuery = useQuery({
    queryKey: ['onboarding'],
    queryFn: () => api<OnboardingState>('/organizations/current/onboarding'),
    enabled: Boolean(user && memberships.length > 0),
  });

  async function complete(goTo: string) {
    try {
      await api('/organizations/current/onboarding', { method: 'PATCH', body: { step: 9, completed: true } });
      router.push(goTo);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  if (loading || !user || stateQuery.isLoading) {
    return (
      <div className="min-h-screen bg-surface"><FullPageLoader label="Preparing your workspace..." /></div>
    );
  }

  const state = stateQuery.data;
  const doneCount = state ? state.steps.filter((s) => s.done).length : 0;
  const progress = state && state.steps.length > 0 ? Math.round((doneCount / state.steps.length) * 100) : 0;

  return (
    <div className="min-h-screen bg-surface">
      <header className="border-b border-slate-200 bg-panel">
        <div className="container-page flex h-16 items-center justify-between">
          <Link href="/dashboard"><Logo dark /></Link>
          <Link href="/dashboard" className="text-sm font-medium text-slate-500 hover:text-ink">Skip for now →</Link>
        </div>
      </header>
      <main className="container-page max-w-3xl py-10">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-brand-400"><Rocket className="h-4 w-4" /> Getting started</div>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-ink">Welcome{activeMembership ? `, ${activeMembership.organizationName}` : ''}!</h1>
        <p className="mt-2 text-slate-600">A few quick steps to get your first virtual queue live. You can come back to this checklist anytime from the dashboard.</p>

        {stateQuery.isError && <div className="mt-6"><ErrorBanner message={errorMessage(stateQuery.error)} onRetry={() => stateQuery.refetch()} /></div>}

        {state && (
          <>
            <div className="card mt-7 p-5">
              <div className="flex items-center justify-between text-sm">
                <span className="font-semibold text-ink">{doneCount} of {state.steps.length} steps done</span>
                <span className="font-bold text-brand-400">{progress}%</span>
              </div>
              <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-teal-500 transition-all" style={{ width: `${progress}%` }} />
              </div>
              <div className="mt-4 flex flex-wrap gap-2 text-xs text-slate-500">
                <span className="badge-slate">{state.counts.branches} branches</span>
                <span className="badge-slate">{state.counts.services} services</span>
                <span className="badge-slate">{state.counts.counters} counters</span>
                <span className="badge-slate">{state.counts.staff} staff</span>
              </div>
            </div>

            <div className="mt-5 space-y-3">
              {state.steps.map((step) => (
                <div key={step.key} className={`card flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between ${step.done ? 'bg-emerald-50/40' : ''}`}>
                  <div className="flex items-start gap-3">
                    {step.done ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" /> : <Circle className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" />}
                    <div>
                      <p className="font-semibold text-ink">{step.title} {step.optional && <span className="ml-1 text-xs font-medium text-slate-400">(optional)</span>}</p>
                      <p className="mt-0.5 text-sm text-slate-600">{step.description}</p>
                    </div>
                  </div>
                  <Link href={step.href} className={`${step.done ? 'btn-secondary' : 'btn-dark'} btn-sm shrink-0`}>{step.done ? 'Review' : 'Do it now'} <ArrowRight className="h-3.5 w-3.5" /></Link>
                </div>
              ))}
            </div>

            <div className="mt-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-night p-6 text-white">
              <div>
                <p className="font-bold">Ready to run your queue?</p>
                <p className="mt-1 text-sm text-white/70">You can finish setup later, nothing here is locked.</p>
              </div>
              <button onClick={() => complete('/dashboard')} disabled={state.completed} className="btn-primary">
                {state.completed ? 'Completed' : 'Go to dashboard'} <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
