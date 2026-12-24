'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Check, Minus } from 'lucide-react';
import type { PlanDto } from '@queueless/shared';
import { api, errorMessage } from '@/lib/api';
import { formatCurrency } from '@/lib/format';
import { ErrorBanner, SkeletonRows } from '@/components/ui';

const faqs = [
  { q: 'Is the Free plan really free?', a: 'Yes. The Free plan supports one branch, two counters and up to 500 tokens a month with no time limit. Upgrade only when you outgrow it.' },
  { q: 'Do customers need to install an app?', a: 'Never. Customers open a link or scan a QR code in any browser. Their ticket lives at a private link they can bookmark or save to their phone.' },
  { q: 'Can I switch or cancel plans anytime?', a: 'Yes. Upgrades apply immediately and cancellations stop future renewals. Your plan stays active until the end of the billing period.' },
  { q: 'What happens when I hit a plan limit?', a: 'We never drop a live queue. New branches, staff or counters beyond your plan are blocked with a clear upgrade prompt, and token limits notify you before you reach them.' },
  { q: 'Which notification channels are supported?', a: 'Email and SMS work out of the box, WhatsApp Business Cloud API can be connected with your own credentials. In test mode all messages are simulated and logged.' },
];

function limitLabel(n: number, unit: string): string {
  if (n >= 1000000) return `Unlimited ${unit}`;
  return `Up to ${n.toLocaleString('en-IN')} ${unit}`;
}

export default function PricingPage() {
  const [cycle, setCycle] = useState<'MONTHLY' | 'YEARLY'>('MONTHLY');
  const plansQuery = useQuery({
    queryKey: ['public-plans'],
    queryFn: () => api<PlanDto[]>('/billing/plans', { auth: false, org: false }),
  });
  const plans = plansQuery.data ?? [];

  return (
    <>
      <section className="bg-gradient-to-b from-brand-50/70 to-night py-16 text-center">
        <div className="container-page">
          <span className="eyebrow">Pricing</span>
          <h1 className="mx-auto mt-4 max-w-2xl text-4xl font-extrabold tracking-[-0.035em] text-ink sm:text-5xl">Simple pricing that grows with your queue</h1>
          <p className="mx-auto mt-4 max-w-xl text-lg leading-relaxed text-slate-600">Start free, upgrade when your branch count or footfall grows. Every plan includes the full queue engine, customer portal and staff console.</p>
          <div className="mt-8 inline-flex rounded-xl border border-slate-200 bg-panel p-1 shadow-sm">
            <button type="button" onClick={() => setCycle('MONTHLY')} className={`cursor-pointer rounded-lg px-4 py-2 text-sm font-semibold transition duration-200 ${cycle === 'MONTHLY' ? 'bg-brand-500 text-white shadow-sm' : 'text-slate-600 hover:text-ink'}`}>Monthly</button>
            <button type="button" onClick={() => setCycle('YEARLY')} className={`cursor-pointer rounded-lg px-4 py-2 text-sm font-semibold transition duration-200 ${cycle === 'YEARLY' ? 'bg-brand-500 text-white shadow-sm' : 'text-slate-600 hover:text-ink'}`}>
              Yearly <span className={`ml-1 text-xs ${cycle === 'YEARLY' ? 'text-emerald-400' : 'text-emerald-600'}`}>save up to 20%</span>
            </button>
          </div>
        </div>
      </section>

      <section className="pb-16">
        <div className="container-page">
          {plansQuery.isError && <ErrorBanner message={errorMessage(plansQuery.error)} onRetry={() => plansQuery.refetch()} />}
          {plansQuery.isLoading ? (
            <div className="card"><SkeletonRows rows={6} /></div>
          ) : (
            <div className={`grid gap-5 ${plans.length >= 4 ? 'lg:grid-cols-4 md:grid-cols-2' : 'md:grid-cols-3'}`}>
              {plans.map((plan) => {
                const featured = plan.code === 'PROFESSIONAL';
                const price = cycle === 'YEARLY' ? plan.priceYearlyInPaise : plan.priceMonthlyInPaise;
                const isFree = plan.priceMonthlyInPaise === 0;
                return (
                  <div key={plan.id} className={`card relative flex flex-col p-6 ${featured ? 'border-brand-300 ring-2 ring-brand-500/30' : ''}`}>
                    {featured && <span className="absolute -top-3 left-6 rounded-full bg-brand-500 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-white">Most popular</span>}
                    <h3 className="text-lg font-bold text-ink">{plan.name}</h3>
                    <p className="mt-1 min-h-[40px] text-sm text-slate-500">{plan.description}</p>
                    <div className="mt-4">
                      <span className="text-4xl font-extrabold tracking-tight text-ink">{isFree ? 'Free' : formatCurrency(price)}</span>
                      {!isFree && <span className="ml-1 text-sm text-slate-500">/{cycle === 'YEARLY' ? 'year' : 'month'}</span>}
                      {!isFree && cycle === 'YEARLY' && plan.priceMonthlyInPaise > 0 && (
                        <p className="mt-1 text-xs text-emerald-600">≈ {formatCurrency(Math.round(plan.priceYearlyInPaise / 12))}/month billed yearly</p>
                      )}
                    </div>
                    <ul className="mt-6 flex-1 space-y-3 text-sm text-slate-700">
                      <li className="flex gap-2"><Check className="h-4 w-4 shrink-0 text-emerald-500" />{limitLabel(plan.maxBranches, plan.maxBranches === 1 ? 'branch' : 'branches')}</li>
                      <li className="flex gap-2"><Check className="h-4 w-4 shrink-0 text-emerald-500" />{limitLabel(plan.maxStaff, 'staff accounts')}</li>
                      <li className="flex gap-2"><Check className="h-4 w-4 shrink-0 text-emerald-500" />{limitLabel(plan.maxCounters, 'service counters')}</li>
                      <li className="flex gap-2"><Check className="h-4 w-4 shrink-0 text-emerald-500" />{plan.maxMonthlyTokens === 0 ? 'Unlimited monthly tokens' : limitLabel(plan.maxMonthlyTokens, 'tokens / month')}</li>
                      {plan.features.map((f) => (
                        <li key={f} className="flex gap-2"><Check className="h-4 w-4 shrink-0 text-emerald-500" />{f}</li>
                      ))}
                    </ul>
                    <Link href={plan.code === 'ENTERPRISE' ? '/contact' : `/register?plan=${plan.code}`} className={`mt-7 w-full ${featured ? 'btn-primary' : isFree ? 'btn-dark' : 'btn-secondary'}`}>
                      {isFree ? 'Start free' : plan.code === 'ENTERPRISE' ? 'Talk to sales' : 'Get started'} <ArrowRight className="h-4 w-4" />
                    </Link>
                  </div>
                );
              })}
            </div>
          )}
          <p className="mt-6 text-center text-xs text-slate-500">Prices in INR. Yearly plans are billed once per year. GST may apply at checkout.</p>
        </div>
      </section>

      <section className="border-y border-slate-200 bg-slate-50/70 py-14">
        <div className="container-page grid gap-8 md:grid-cols-3">
          {[
            { t: 'No per-token fees', d: 'Every plan includes generous monthly tokens. We never charge extra per customer join.' },
            { t: 'Fair limits with warnings', d: 'Approaching your monthly token limit or staff cap? You will see friendly nudges before anything is blocked.' },
            { t: 'Cancel without a call', d: 'Downgrade or cancel from the billing page anytime. No retention calls, no hidden contracts.' },
          ].map((x) => (
            <div key={x.t} className="flex gap-3">
              <Check className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
              <div><p className="font-semibold text-ink">{x.t}</p><p className="mt-1 text-sm text-slate-600">{x.d}</p></div>
            </div>
          ))}
        </div>
      </section>

      <section className="py-16">
        <div className="container-page max-w-3xl">
          <h2 className="section-title text-center">Frequently asked questions</h2>
          <div className="mt-8 space-y-3">
            {faqs.map((f) => (
              <details key={f.q} className="card group p-5 open:shadow-card">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-ink">
                  {f.q}
                  <span className="text-slate-400 transition group-open:rotate-45"><Minus className="h-4 w-4 rotate-90" /></span>
                </summary>
                <p className="mt-3 text-sm leading-relaxed text-slate-600">{f.a}</p>
              </details>
            ))}
          </div>
          <p className="mt-8 text-center text-sm text-slate-500">Still have questions? <Link href="/contact" className="font-semibold text-brand-400 hover:underline">Talk to our team</Link></p>
        </div>
      </section>
    </>
  );
}
