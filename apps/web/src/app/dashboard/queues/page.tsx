'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CirclePause, CirclePlay, Copy, ListOrdered, Lock, Plus, Power, UserPlus } from 'lucide-react';
import type { BranchDto, QueueListItem, StaffQueueSnapshot } from '@queueless/shared';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { copyText } from '@/lib/format';
import { DashboardShell } from '@/components/dashboard-shell';
import { EmptyState, ErrorBanner, PageHeader, SkeletonRows, StatusPill } from '@/components/ui';
import { WalkInModal } from '@/components/walk-in-modal';
import { useToast } from '@/components/toast';

interface EngineResult {
  snapshot?: StaffQueueSnapshot;
  message?: string;
}

export default function QueuesPage() {
  const { activeOrgId, can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [walkInQueue, setWalkInQueue] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const queuesQuery = useQuery({
    queryKey: ['queues', activeOrgId],
    queryFn: () => api<QueueListItem[]>('/queues'),
    refetchInterval: 15_000,
  });
  const branchesQuery = useQuery({
    queryKey: ['branches', activeOrgId],
    queryFn: () => api<BranchDto[]>('/branches'),
  });

  const queues = queuesQuery.data ?? [];
  const branchById = new Map((branchesQuery.data ?? []).map((b) => [b.id, b]));

  async function queueAction(queueId: string, action: 'pause' | 'resume' | 'close' | 'reopen') {
    setBusy(`${queueId}:${action}`);
    try {
      const body = action === 'pause' ? { reason: 'Paused by staff' } : action === 'close' ? { reason: 'Closed by staff' } : {};
      const res = await api<EngineResult>(`/queues/${queueId}/${action}`, { method: 'POST', body });
      toast.success(res.message || `Queue ${action}d.`);
      await qc.invalidateQueries({ queryKey: ['queues'] });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <DashboardShell>
      <PageHeader
        title="Queues"
        subtitle="Every active service gets a live queue. Control status or jump into the console."
        actions={
          <button className="btn-primary" disabled={queues.length === 0} onClick={() => setWalkInQueue(queues[0]?.id ?? '')}>
            <UserPlus className="h-4 w-4" /> Add walk-in
          </button>
        }
      />

      {queuesQuery.isError && <ErrorBanner message={errorMessage(queuesQuery.error)} onRetry={() => queuesQuery.refetch()} />}

      {queuesQuery.isLoading ? (
        <div className="card"><SkeletonRows rows={5} /></div>
      ) : queues.length === 0 ? (
        <EmptyState
          icon={<ListOrdered className="h-5 w-5" />}
          title="No queues yet"
          description="Add a branch and a service to create your first live queue."
          action={<Link href="/dashboard/services" className="btn-primary"><Plus className="h-4 w-4" /> Add a service</Link>}
        />
      ) : (
        <div className="space-y-4">
          {queues.map((q) => {
            const branch = branchById.get(q.branchId);
            const joinUrl = branch ? `${window.location.origin}/join/${branch.publicId}` : '';
            const busyFor = (a: string) => busy === `${q.id}:${a}`;
            return (
              <div key={q.id} className="card p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex min-w-0 items-start gap-4">
                    <div className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 sm:flex">
                      <ListOrdered className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/dashboard/queue/${q.id}`} className="text-lg font-bold text-ink hover:text-brand-600">{q.serviceName}</Link>
                        <StatusPill status={q.status} />
                        <span className="badge-slate">Prefix {q.prefix}</span>
                      </div>
                      <p className="mt-0.5 text-sm text-slate-500">{q.branchName} · {q.name} · {q.counters} counter{q.counters === 1 ? '' : 's'}</p>
                      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                        <span><span className="font-bold text-ink">{q.waiting}</span> <span className="text-slate-500">waiting</span></span>
                        <span><span className="font-bold text-ink">{q.serving}</span> <span className="text-slate-500">being served</span></span>
                        <span><span className="font-bold text-ink">{q.completedToday}</span> <span className="text-slate-500">completed today</span></span>
                        <span className="text-slate-500">New joiner ETA <span className="font-semibold text-ink">{q.eta.minMinutes}-{q.eta.maxMinutes} min</span></span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                    <Link href={`/dashboard/queue/${q.id}`} className="btn-primary btn-sm">Open console</Link>
                    {joinUrl && (
                      <button
                        className="btn-secondary btn-sm"
                        onClick={async () => {
                          const ok = await copyText(joinUrl);
                          if (ok) toast.success('Join page link copied.');
                          else toast.error('Could not copy link.');
                        }}
                      >
                        <Copy className="h-3.5 w-3.5" /> Join link
                      </button>
                    )}
                    <button className="btn-secondary btn-sm" onClick={() => setWalkInQueue(q.id)} disabled={q.status !== 'OPEN'}>
                      <UserPlus className="h-3.5 w-3.5" /> Walk-in
                    </button>
                    {can('queue:operate') && (
                      <>
                        {q.status === 'OPEN' && (
                          <button className="btn-secondary btn-sm" disabled={busyFor('pause')} onClick={() => queueAction(q.id, 'pause')}><CirclePause className="h-3.5 w-3.5" /> Pause</button>
                        )}
                        {q.status === 'PAUSED' && (
                          <button className="btn-secondary btn-sm" disabled={busyFor('resume')} onClick={() => queueAction(q.id, 'resume')}><CirclePlay className="h-3.5 w-3.5" /> Resume</button>
                        )}
                        {q.status !== 'CLOSED' ? (
                          <button className="btn-secondary btn-sm text-rose-600" disabled={busyFor('close')} onClick={() => queueAction(q.id, 'close')}><Lock className="h-3.5 w-3.5" /> Close</button>
                        ) : (
                          <button className="btn-dark btn-sm" disabled={busyFor('reopen')} onClick={() => queueAction(q.id, 'reopen')}><Power className="h-3.5 w-3.5" /> Reopen</button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <WalkInModal open={Boolean(walkInQueue)} onClose={() => setWalkInQueue(null)} queues={queues.filter((q) => q.status === 'OPEN')} defaultQueueId={walkInQueue ?? undefined} />
    </DashboardShell>
  );
}
