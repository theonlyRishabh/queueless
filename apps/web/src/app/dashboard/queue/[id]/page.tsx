'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  BellRing,
  CheckCircle2,
  CirclePause,
  CirclePlay,
  Clock,
  Copy,
  FastForward,
  Lock,
  Phone,
  Play,
  Power,
  RotateCcw,
  SkipForward,
  UserPlus,
  UserX,
  XCircle,
} from 'lucide-react';
import type { QueueListItem, StaffQueueSnapshot, StaffQueueToken } from '@queueless/shared';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useQueueSocket } from '@/lib/socket';
import { cn, copyText, formatTime, minutesLabel, relativeTime } from '@/lib/format';
import { DashboardShell } from '@/components/dashboard-shell';
import { EmptyState, ErrorBanner, FullPageLoader, SkeletonRows, StatusPill } from '@/components/ui';
import { WalkInModal } from '@/components/walk-in-modal';
import { useToast } from '@/components/toast';

interface EngineResult {
  snapshot?: StaffQueueSnapshot;
  token?: StaffQueueToken | null;
  message?: string;
}

export default function QueueConsolePage() {
  const params = useParams<{ id: string }>();
  const queueId = params?.id ?? '';
  const { activeOrgId, can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();

  const [counterId, setCounterId] = useState<string>('');
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [walkInOpen, setWalkInOpen] = useState(false);

  const snapshotQuery = useQuery({
    queryKey: ['queue', queueId, activeOrgId],
    queryFn: () => api<StaffQueueSnapshot>(`/queues/${queueId}`),
    enabled: Boolean(queueId),
    refetchInterval: connected ? false : 12_000,
  });
  const queuesQuery = useQuery({
    queryKey: ['queues', activeOrgId],
    queryFn: () => api<QueueListItem[]>('/queues'),
  });

  useQueueSocket(queueId, {
    onSnapshot: (snapshot) => {
      qc.setQueryData(['queue', queueId, activeOrgId], snapshot);
    },
    onConnected: setConnected,
  });

  const snap = snapshotQuery.data;
  const canOperate = can('queue:operate');
  const canCancel = can('token:cancel');
  const queueStatus = snap?.queue.status ?? 'OPEN';

  async function act(key: string, path: string, body: Record<string, unknown> = {}, successMessage?: string) {
    if (busy) return;
    setBusy(key);
    try {
      const res = await api<EngineResult>(path, { method: 'POST', body });
      if (res.snapshot) qc.setQueryData(['queue', queueId, activeOrgId], res.snapshot);
      else await qc.invalidateQueries({ queryKey: ['queue', queueId, activeOrgId] });
      await qc.invalidateQueries({ queryKey: ['queues', activeOrgId] });
      if (res.token === null) toast.toast(res.message || 'No waiting customers to call.', 'info');
      else if (successMessage || res.message) toast.success(successMessage || res.message || 'Done');
    } catch (err) {
      toast.error(errorMessage(err));
      await qc.invalidateQueries({ queryKey: ['queue', queueId, activeOrgId] });
    } finally {
      setBusy(null);
    }
  }

  const callNext = () => act('call-next', `/queues/${queueId}/call-next`, counterId ? { counterId } : {});
  const queueAction = (action: 'pause' | 'resume' | 'close' | 'reopen') =>
    act(action, `/queues/${queueId}/${action}`, action === 'pause' ? { reason: 'Paused by staff' } : action === 'close' ? { reason: 'Closed by staff' } : {});

  const tokenAction = (token: StaffQueueToken, action: 'call' | 'start' | 'complete' | 'skip' | 'recall' | 'no-show' | 'reinsert' | 'cancel', extra: Record<string, unknown> = {}) => {
    const body: Record<string, unknown> = { ...extra };
    if ((action === 'call' || action === 'start' || action === 'recall') && counterId) body.counterId = counterId;
    if (action === 'skip') body.reason = 'Skipped by staff';
    if (action === 'no-show') body.reason = 'No show';
    if (action === 'cancel') body.reason = 'Cancelled by staff';
    return act(`${token.id}:${action}`, `/tokens/${token.id}/${action}`, body, `Token ${token.tokenNumber}: ${action.replace('-', ' ')} done.`);
  };

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.key.toLowerCase() === 'n' && canOperate && queueStatus === 'OPEN' && !walkInOpen) {
        e.preventDefault();
        void callNext();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canOperate, queueStatus, counterId, walkInOpen, busy, queueId]);

  if (snapshotQuery.isLoading) {
    return (
      <DashboardShell>
        <div className="card"><SkeletonRows rows={6} /></div>
      </DashboardShell>
    );
  }

  if (snapshotQuery.isError || !snap) {
    return (
      <DashboardShell>
        <ErrorBanner message={snapshotQuery.isError ? errorMessage(snapshotQuery.error) : 'Queue not found.'} onRetry={() => snapshotQuery.refetch()} />
        <Link href="/dashboard/queues" className="btn-secondary"><ArrowLeft className="h-4 w-4" /> Back to queues</Link>
      </DashboardShell>
    );
  }

  const { queue, stats, counters } = snap;
  const selectedCounter = counters.find((c) => c.id === counterId);

  return (
    <DashboardShell>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/dashboard/queues" className="rounded-xl border border-slate-200 bg-white p-2 text-slate-500 hover:text-ink" aria-label="Back to queues"><ArrowLeft className="h-4 w-4" /></Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">{queue.serviceName}</h1>
              <StatusPill status={queue.status} />
              <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold', connected ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500')}>
                <span className={cn('h-1.5 w-1.5 rounded-full', connected ? 'bg-emerald-500' : 'bg-slate-400')} /> {connected ? 'Live' : 'Polling'}
              </span>
            </div>
            <p className="mt-0.5 text-sm text-slate-500">{queue.branchName}{queue.branchCity ? `, ${queue.branchCity}` : ''} · {queue.organizationName} · {queue.serviceDate} · local time {formatTime(snap.serverTime, queue.branchTimezone)}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            className="btn-secondary btn-sm"
            onClick={async () => {
              const ok = await copyText(`${window.location.origin}/q/${queue.publicId}`);
              if (ok) toast.success('Join link copied.'); else toast.error('Could not copy link.');
            }}
          >
            <Copy className="h-3.5 w-3.5" /> Join link
          </button>
          {canOperate && queueStatus === 'OPEN' && (
            <button className="btn-secondary btn-sm" disabled={Boolean(busy)} onClick={() => queueAction('pause')}><CirclePause className="h-3.5 w-3.5" /> Pause</button>
          )}
          {canOperate && queueStatus === 'PAUSED' && (
            <button className="btn-primary btn-sm" disabled={Boolean(busy)} onClick={() => queueAction('resume')}><CirclePlay className="h-3.5 w-3.5" /> Resume queue</button>
          )}
          {canOperate && queueStatus !== 'CLOSED' && (
            <button className="btn-secondary btn-sm text-rose-600" disabled={Boolean(busy)} onClick={() => queueAction('close')}><Lock className="h-3.5 w-3.5" /> Close</button>
          )}
          {canOperate && queueStatus === 'CLOSED' && (
            <button className="btn-dark btn-sm" disabled={Boolean(busy)} onClick={() => queueAction('reopen')}><Power className="h-3.5 w-3.5" /> Reopen queue</button>
          )}
        </div>
      </div>

      {queueStatus === 'PAUSED' && (
        <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">This queue is paused. New customers cannot join and Call Next is disabled until you resume.</div>
      )}
      {queueStatus === 'CLOSED' && (
        <div className="mb-5 rounded-xl border border-slate-200 bg-slate-100 px-4 py-3 text-sm text-slate-700">This queue is closed. Reopen it to accept new customers and call tokens.</div>
      )}

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
        {[
          { label: 'Waiting', value: stats.waiting, tone: 'text-ink' },
          { label: 'Called', value: stats.called, tone: 'text-sky-600' },
          { label: 'Serving', value: stats.serving, tone: 'text-emerald-600' },
          { label: 'Completed', value: stats.completedToday, tone: 'text-ink' },
          { label: 'Skipped', value: stats.skippedToday, tone: 'text-amber-600' },
          { label: 'Avg wait', value: minutesLabel(stats.avgWaitMinutes), tone: 'text-ink' },
          { label: 'Avg service', value: minutesLabel(stats.avgServiceMinutes), tone: 'text-ink' },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-slate-200 bg-white px-3.5 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{s.label}</p>
            <p className={cn('mt-0.5 text-xl font-bold', s.tone)}>{s.value}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.05fr_0.95fr]">
        <section className="space-y-5">
          <div className="card p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-bold text-ink">Next up</h2>
                <p className="text-xs text-slate-500">Press <kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px]">N</kbd> to call the next token</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select aria-label="Counter" className="select h-10 w-auto min-w-[150px] py-2 text-sm" value={counterId} onChange={(e) => setCounterId(e.target.value)}>
                  <option value="">Auto counter</option>
                  {counters.filter((c) => c.isActive).map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                <button className="btn-primary" disabled={!canOperate || queueStatus !== 'OPEN' || busy === 'call-next'} onClick={callNext}>
                  <FastForward className="h-4 w-4" /> {busy === 'call-next' ? 'Calling...' : 'Call next'}
                </button>
              </div>
            </div>

            {snap.waiting[0] ? (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-100 bg-brand-50/60 p-4">
                <div className="flex items-center gap-3.5">
                  <span className="flex h-12 min-w-[64px] items-center justify-center rounded-xl bg-brand-500 px-3 text-lg font-extrabold text-white">{snap.waiting[0].tokenNumber}</span>
                  <div>
                    <p className="font-bold text-ink">{snap.waiting[0].customerName} {snap.waiting[0].priority > 0 && <span className="badge-amber ml-1">Priority</span>}</p>
                    <p className="text-xs text-slate-500">Waiting {minutesLabel(snap.waiting[0].waitMinutes)} · joined {formatTime(snap.waiting[0].joinedAt, queue.branchTimezone)}{snap.waiting[0].customerPhone ? ` · ${snap.waiting[0].customerPhone}` : ''}</p>
                  </div>
                </div>
                {selectedCounter && <span className="badge-brand">Will be called to {selectedCounter.name}</span>}
              </div>
            ) : (
              <p className="mt-4 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-500">No one is waiting right now. Share the join link to let customers in.</p>
            )}
          </div>

          <div className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <h2 className="font-bold text-ink">Waiting list <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">{snap.waiting.length}</span></h2>
              <button className="btn-secondary btn-sm" onClick={() => setWalkInOpen(true)} disabled={queueStatus !== 'OPEN'}><UserPlus className="h-3.5 w-3.5" /> Walk-in</button>
            </div>
            {snap.waiting.length === 0 ? (
              <div className="px-5 py-10 text-center text-sm text-slate-500">The waiting list is empty.</div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {snap.waiting.map((t) => (
                  <li key={t.id} className={cn('flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between', t.priority > 0 && 'bg-amber-50/40')}>
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs font-bold text-slate-600">{t.position ?? '-'}</span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-base font-extrabold text-ink">{t.tokenNumber}</span>
                          <span className="truncate font-semibold text-ink">{t.customerName}</span>
                          {t.priority > 0 && <span className="badge-amber">Priority{t.priorityReason ? ` · ${t.priorityReason}` : ''}</span>}
                          {t.source !== 'QR' && <span className="badge-slate">{t.source.replace('_', '-').toLowerCase()}</span>}
                        </div>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                          <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" /> waiting {minutesLabel(t.waitMinutes)}</span>
                          {t.customerPhone && <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" /> {t.customerPhone}</span>}
                          {t.eta && <span>ETA {t.eta.minMinutes}-{t.eta.maxMinutes} min</span>}
                          <span>joined {relativeTime(t.joinedAt)}</span>
                        </p>
                        {t.notes && <p className="mt-1 text-xs italic text-slate-500">&ldquo;{t.notes}&rdquo;</p>}
                      </div>
                    </div>
                    {canOperate && (
                      <div className="flex shrink-0 flex-wrap gap-1.5 pl-11 sm:pl-0">
                        <button className="btn-secondary btn-sm" disabled={Boolean(busy)} onClick={() => tokenAction(t, 'call')} title="Call this token now"><BellRing className="h-3.5 w-3.5" /> Call</button>
                        {canCancel && (
                          <button className="btn-ghost btn-sm text-rose-600 hover:bg-rose-50" disabled={Boolean(busy)} onClick={() => tokenAction(t, 'cancel')} title="Cancel token"><XCircle className="h-3.5 w-3.5" /> Cancel</button>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {snap.skipped.length > 0 && (
            <div className="card overflow-hidden">
              <div className="border-b border-slate-100 px-5 py-4"><h2 className="font-bold text-ink">Skipped <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">{snap.skipped.length}</span></h2></div>
              <ul className="divide-y divide-slate-100">
                {snap.skipped.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-3 px-5 py-3">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-sm font-bold text-slate-500 line-through">{t.tokenNumber}</span>
                      <div><p className="text-sm font-semibold text-slate-700">{t.customerName}</p><p className="text-xs text-slate-400">skipped {relativeTime(t.skippedAt)}</p></div>
                    </div>
                    {canOperate && <button className="btn-secondary btn-sm" disabled={Boolean(busy) || queueStatus === 'CLOSED'} onClick={() => tokenAction(t, 'reinsert')}><RotateCcw className="h-3.5 w-3.5" /> Reinsert</button>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className="space-y-5">
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <h2 className="font-bold text-ink">Now serving <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">{snap.nowServing.length}</span></h2>
            </div>
            {snap.nowServing.length === 0 ? (
              <div className="px-5 py-10 text-center text-sm text-slate-500">No token is currently called. Use Call Next when you&apos;re ready for the next customer.</div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {snap.nowServing.map((t) => (
                  <li key={t.id} className="px-5 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3.5">
                        <span className={cn('flex h-12 min-w-[64px] items-center justify-center rounded-xl px-3 text-lg font-extrabold', t.status === 'SERVING' ? 'bg-emerald-500 text-white' : 'bg-sky-500 text-white')}>{t.tokenNumber}</span>
                        <div>
                          <p className="font-bold text-ink">{t.customerName}</p>
                          <p className="text-xs text-slate-500">
                            {t.counterName ? `${t.counterName} · ` : ''}
                            {t.status === 'CALLED' ? `called ${relativeTime(t.calledAt)}` : `serving since ${formatTime(t.servingStartedAt, queue.branchTimezone)}`}
                          </p>
                          {t.priority > 0 && <span className="badge-amber mt-1">Priority</span>}
                        </div>
                      </div>
                      <StatusPill status={t.status} />
                    </div>
                    {canOperate && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {t.status === 'CALLED' && (
                          <>
                            <button className="btn-primary btn-sm" disabled={Boolean(busy)} onClick={() => tokenAction(t, 'start')}><Play className="h-3.5 w-3.5" /> Start service</button>
                            <button className="btn-secondary btn-sm" disabled={Boolean(busy)} onClick={() => tokenAction(t, 'recall')}><BellRing className="h-3.5 w-3.5" /> Recall</button>
                            <button className="btn-secondary btn-sm" disabled={Boolean(busy)} onClick={() => tokenAction(t, 'skip')}><SkipForward className="h-3.5 w-3.5" /> Skip</button>
                            <button className="btn-ghost btn-sm text-rose-600 hover:bg-rose-50" disabled={Boolean(busy)} onClick={() => tokenAction(t, 'no-show')}><UserX className="h-3.5 w-3.5" /> No-show</button>
                          </>
                        )}
                        {t.status === 'SERVING' && (
                          <button className="btn-primary btn-sm" disabled={Boolean(busy)} onClick={() => tokenAction(t, 'complete')}><CheckCircle2 className="h-3.5 w-3.5" /> Complete &amp; call next</button>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="card p-5">
            <h2 className="font-bold text-ink">Counters</h2>
            {counters.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">No counters configured for this branch yet. Tokens will be called without a counter.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {counters.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => setCounterId(c.id === counterId ? '' : c.id)}
                      className={cn('flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-sm transition', counterId === c.id ? 'border-brand-300 bg-brand-50' : 'border-slate-200 hover:bg-slate-50', !c.isActive && 'opacity-50')}
                    >
                      <div>
                        <p className="font-semibold text-ink">{c.name}</p>
                        <p className="text-xs text-slate-500">{c.staffNames.length > 0 ? c.staffNames.join(', ') : 'No staff assigned'}</p>
                      </div>
                      <span className={cn('badge', c.isActive ? 'badge-green' : 'badge-slate')}>{c.isActive ? 'Active' : 'Inactive'}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-slate-400">{counterId ? `New calls will be assigned to ${selectedCounter?.name ?? 'the selected counter'}.` : 'Select a counter to assign calls and service starts to it.'}</p>
          </div>

          {snap.waiting.length === 0 && snap.nowServing.length === 0 && snap.skipped.length === 0 && (
            <EmptyState icon={<Play className="h-5 w-5" />} title="Queue is all clear" description="Share your join link or add a walk-in to start the next round." />
          )}
        </section>
      </div>

      <WalkInModal
        open={walkInOpen}
        onClose={() => setWalkInOpen(false)}
        queues={queuesQuery.data ?? []}
        defaultQueueId={queueId}
        onCreated={(res) => {
          if (res.snapshot) qc.setQueryData(['queue', queueId, activeOrgId], res.snapshot);
        }}
      />
    </DashboardShell>
  );
}
