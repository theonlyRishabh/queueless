'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Building2, Clock, MapPin, Phone, Users } from 'lucide-react';
import type { PublicJoinInfo, PublicJoinService } from '@queueless/shared';
import { ApiError, api, errorMessage } from '@/lib/api';
import { CustomerFooter, CustomerHeader } from '@/components/customer-shell';
import { EmptyState, SkeletonRows, Spinner } from '@/components/ui';

type JoinLookup = { kind: 'branch'; info: PublicJoinInfo } | { kind: 'queue' };

function etaText(s: PublicJoinService): string {
  if (s.waitingCount === 0) return 'No wait - join now';
  if (s.eta.maxMinutes <= 0) return 'Almost your turn';
  return `~${s.eta.minMinutes === s.eta.maxMinutes ? s.eta.minMinutes : `${s.eta.minMinutes}-${s.eta.maxMinutes}`} min wait`;
}

export default function JoinBranchPage() {
  const params = useParams();
  const router = useRouter();
  const qrId = String(params.qrId);

  const lookupQuery = useQuery<JoinLookup>({
    queryKey: ['public-join', qrId],
    queryFn: async () => {
      try {
        const info = await api<PublicJoinInfo>(`/public/join/${encodeURIComponent(qrId)}`, { auth: false, org: false });
        return { kind: 'branch', info };
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          try {
            await api<PublicJoinInfo>(`/public/queues/${encodeURIComponent(qrId)}`, { auth: false, org: false });
            return { kind: 'queue' };
          } catch {
            throw err;
          }
        }
        throw err;
      }
    },
    retry: false,
  });

  useEffect(() => {
    if (lookupQuery.data?.kind === 'queue') router.replace(`/q/${encodeURIComponent(qrId)}`);
  }, [lookupQuery.data, router, qrId]);

  if (lookupQuery.isLoading || (lookupQuery.data && lookupQuery.data.kind === 'queue')) {
    return (
      <div className="flex min-h-screen flex-col bg-surface">
        <CustomerHeader />
        <main className="flex flex-1 items-center justify-center"><Spinner className="h-7 w-7" /></main>
      </div>
    );
  }

  if (lookupQuery.isError || !lookupQuery.data) {
    return (
      <div className="flex min-h-screen flex-col bg-surface">
        <CustomerHeader />
        <main className="container-page flex flex-1 flex-col items-center justify-center py-16 text-center">
          <div className="card max-w-md p-8">
            <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600"><Building2 className="h-6 w-6" /></span>
            <h1 className="text-xl font-bold text-ink">This queue page isn&apos;t available</h1>
            <p className="mt-2 text-sm text-slate-600">{errorMessage(lookupQuery.error)} The link may have expired or the business paused online joining.</p>
            <div className="mt-5 flex justify-center gap-2">
              <Link href="/" className="btn-secondary">Go to QueueLess</Link>
              <Link href="/help" className="btn-primary">Get help</Link>
            </div>
          </div>
        </main>
        <CustomerFooter />
      </div>
    );
  }

  const info = lookupQuery.data.info;
  const { organization, branch, services } = info;
  const brand = organization.brandColor || '#635BFF';
  const address = [branch.addressLine, branch.city, branch.state, branch.postalCode].filter(Boolean).join(', ');

  return (
    <div className="flex min-h-screen flex-col bg-surface">
      <CustomerHeader />
      <main className="flex-1">
        <section className="relative overflow-hidden text-white" style={{ background: `linear-gradient(135deg, ${brand}, #0B1220)` }}>
          <div className="container-page py-10 sm:py-14">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-white/75">
              <span className="rounded-full bg-white/15 px-2.5 py-1">{organization.category || 'Virtual queue'}</span>
              <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 ${branch.isOpenNow ? 'bg-emerald-400/20 text-emerald-100' : 'bg-white/15 text-white/80'}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${branch.isOpenNow ? 'bg-emerald-300' : 'bg-white/50'}`} /> {branch.isOpenNow ? 'Open now' : 'Closed now'}
              </span>
            </div>
            <div className="mt-4 flex items-start gap-4">
              {organization.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={organization.logoUrl} alt={organization.name} className="h-14 w-14 rounded-2xl bg-white object-cover p-1 shadow-lg" />
              ) : (
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-xl font-extrabold">{organization.name.slice(0, 1).toUpperCase()}</span>
              )}
              <div>
                <p className="text-sm font-medium text-white/75">{organization.name}</p>
                <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{branch.name}</h1>
                <p className="mt-1.5 flex items-center gap-1.5 text-sm text-white/75"><MapPin className="h-4 w-4 shrink-0" /> {address}</p>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm text-white/80">
              {branch.todayHours && (
                <span className="inline-flex items-center gap-1.5"><Clock className="h-4 w-4" /> {branch.todayHours.isClosed ? 'Closed today' : `${branch.todayHours.openTime} - ${branch.todayHours.closeTime}`}</span>
              )}
              {branch.phone && <a href={`tel:${branch.phone}`} className="inline-flex items-center gap-1.5 hover:text-white"><Phone className="h-4 w-4" /> {branch.phone}</a>}
            </div>
          </div>
        </section>

        <section className="container-page -mt-6 pb-14 sm:-mt-8">
          <div className="card p-0 shadow-lift">
            <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
              <h2 className="font-bold text-ink">Choose a service to join</h2>
              <p className="text-sm text-slate-500">Pick what you&apos;re here for. You&apos;ll get a token and live updates on your phone.</p>
            </div>
            {services.length === 0 ? (
              <div className="p-5">
                <EmptyState icon={<Building2 className="h-5 w-5" />} title="No services open right now" description="This branch hasn't published any active queues. Please check back later or call the branch." />
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {services.map((s) => {
                  const open = s.queueStatus === 'OPEN';
                  return (
                    <li key={s.serviceId} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color || brand }} />
                          <p className="font-semibold text-ink">{s.name}</p>
                          <span className={`badge ${open ? 'badge-green' : s.queueStatus === 'PAUSED' ? 'badge-amber' : 'badge-slate'}`}>{s.queueStatus === 'OPEN' ? 'Open' : s.queueStatus === 'PAUSED' ? 'Paused' : 'Closed'}</span>
                        </div>
                        {s.description && <p className="mt-1 text-sm text-slate-600">{s.description}</p>}
                        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                          <span className="inline-flex items-center gap-1"><Users className="h-3.5 w-3.5" /> {s.waitingCount} {s.waitingCount === 1 ? 'person' : 'people'} waiting</span>
                          <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5" /> {open ? etaText(s) : 'Not accepting tokens'}</span>
                          <span>~{s.avgDurationMinutes} min per person</span>
                        </div>
                      </div>
                      {open ? (
                        <Link href={`/q/${s.queuePublicId}`} className="btn-primary shrink-0" style={{ background: brand }}>Join queue <ArrowRight className="h-4 w-4" /></Link>
                      ) : (
                        <button className="btn-secondary shrink-0" disabled>{s.queueStatus === 'PAUSED' ? 'Temporarily paused' : 'Closed'}</button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <p className="mt-6 text-center text-xs text-slate-500">
            Joining online means you agree to our <Link href="/privacy" className="font-semibold text-brand-600 hover:underline">privacy policy</Link>. No app download needed.
          </p>
        </section>
      </main>
      <CustomerFooter />
    </div>
  );
}
