'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, BellRing, CheckCircle2, Clock, MapPin, Phone, RefreshCw, Ticket, Users, XCircle } from 'lucide-react';
import type { PublicTicketView } from '@queueless/shared';
import { api, errorMessage } from '@/lib/api';
import { findTicketKey, formatDateTime, relativeTime, removeTicketRef, saveTicketRef, statusBadgeClass, titleCase } from '@/lib/format';
import { CustomerFooter, CustomerHeader } from '@/components/customer-shell';
import { ErrorBanner, Modal, Spinner } from '@/components/ui';
import { useToast } from '@/components/toast';

const TERMINAL = ['COMPLETED', 'CANCELLED', 'EXPIRED', 'NO_SHOW', 'SKIPPED'];

function statusCopy(status: string): { title: string; body: string } {
  switch (status) {
    case 'WAITING':
      return { title: 'You are in the queue', body: 'Relax! We will update this page as your turn gets closer.' };
    case 'CALLED':
      return { title: "It's your turn!", body: 'Please proceed to the counter now. Your token is being called.' };
    case 'SERVING':
      return { title: 'You are being served', body: 'Please follow the staff instructions at the counter.' };
    case 'COMPLETED':
      return { title: 'Visit completed', body: 'Thank you for visiting. We hope to see you again soon!' };
    case 'CANCELLED':
      return { title: 'Token cancelled', body: 'This token was cancelled. Join again anytime if you still need service.' };
    case 'NO_SHOW':
      return { title: 'Missed your turn', body: 'Your token was marked as a no-show because you were not present when called.' };
    case 'SKIPPED':
      return { title: 'Token skipped', body: 'Your token was skipped by staff. Please contact the front desk.' };
    case 'EXPIRED':
      return { title: 'Token expired', body: 'The queue closed before your turn came. Please join again when the queue reopens.' };
    default:
      return { title: titleCase(status), body: '' };
  }
}

function TicketContent() {
  const params = useParams();
  const searchParams = useSearchParams();
  const toast = useToast();
  const qc = useQueryClient();
  const publicId = String(params.ticketId);
  const urlKey = searchParams.get('key');

  const [key, setKey] = useState<string | null>(null);
  const [keyChecked, setKeyChecked] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    const resolved = urlKey || findTicketKey(publicId);
    setKey(resolved);
    setKeyChecked(true);
  }, [publicId, urlKey]);

  const ticketQuery = useQuery({
    queryKey: ['public-ticket', publicId, key],
    queryFn: () => api<PublicTicketView>(`/public/tickets/${encodeURIComponent(publicId)}?key=${encodeURIComponent(key ?? '')}`, { auth: false, org: false }),
    enabled: keyChecked && !!key,
    retry: false,
    refetchInterval: (query) => {
      const data = query.state.data as PublicTicketView | undefined;
      if (data && TERMINAL.includes(data.status)) return false;
      return 8000;
    },
    refetchIntervalInBackground: true,
  });

  const ticket = ticketQuery.data;
  const refetchTicket = () => {
    void ticketQuery.refetch();
  };

  useEffect(() => {
    if (ticket && key) {
      saveTicketRef({ publicId: ticket.publicId, key, tokenNumber: ticket.tokenNumber, serviceName: ticket.serviceName, organizationName: ticket.organizationName });
    }
  }, [ticket, key]);

  const brand = ticket?.brandColor || '#635BFF';
  const isTerminal = ticket ? TERMINAL.includes(ticket.status) : false;

  const steps = useMemo(() => {
    if (!ticket) return [];
    const order = ['WAITING', 'CALLED', 'SERVING', 'COMPLETED'];
    const currentIndex = order.indexOf(ticket.status);
    return [
      { key: 'WAITING', label: 'Joined' },
      { key: 'CALLED', label: 'Called' },
      { key: 'SERVING', label: 'Serving' },
      { key: 'COMPLETED', label: 'Done' },
    ].map((step, i) => ({
      ...step,
      done: currentIndex >= 0 && i < currentIndex,
      active: currentIndex === i,
    }));
  }, [ticket]);

  async function cancelTicket() {
    if (!key) return;
    setCancelling(true);
    try {
      await api(`/public/tickets/${encodeURIComponent(publicId)}/cancel`, {
        method: 'POST',
        auth: false,
        org: false,
        body: { key, ...(cancelReason.trim() ? { reason: cancelReason.trim() } : {}) },
      });
      toast.success('Your token has been cancelled.');
      setCancelOpen(false);
      await qc.invalidateQueries({ queryKey: ['public-ticket', publicId] });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setCancelling(false);
    }
  }

  function forgetTicket() {
    removeTicketRef(publicId);
    toast.success('Removed from this device.');
  }

  const chrome = (children: React.ReactNode) => (
    <div className="flex min-h-screen flex-col bg-surface">
      <CustomerHeader />
      <main className="flex-1">{children}</main>
      <CustomerFooter />
    </div>
  );

  if (!keyChecked) {
    return chrome(<div className="flex min-h-[50vh] items-center justify-center"><Spinner className="h-7 w-7" /></div>);
  }

  if (!key) {
    return chrome(
      <div className="container-page flex items-center justify-center py-16">
        <div className="card max-w-md p-8 text-center">
          <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600"><Ticket className="h-6 w-6" /></span>
          <h1 className="text-xl font-bold text-ink">Ticket link required</h1>
          <p className="mt-2 text-sm text-slate-600">Open the full ticket link you received after joining, or find your ticket on the device you used to join.</p>
          <div className="mt-5 flex justify-center gap-2">
            <Link href="/my-tickets" className="btn-primary">My tickets</Link>
            <Link href="/help" className="btn-secondary">Get help</Link>
          </div>
        </div>
      </div>,
    );
  }

  if (ticketQuery.isLoading) {
    return chrome(<div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-sm text-slate-500"><Spinner className="h-7 w-7" /> Loading your ticket...</div>);
  }

  if (ticketQuery.isError || !ticket) {
    const msg = errorMessage(ticketQuery.error);
    const notFound = /not found/i.test(msg);
    return chrome(
      <div className="container-page flex items-center justify-center py-16">
        <div className="card max-w-md p-8 text-center">
          <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600"><XCircle className="h-6 w-6" /></span>
          <h1 className="text-xl font-bold text-ink">{notFound ? 'Ticket not found' : 'We could not load this ticket'}</h1>
          <p className="mt-2 text-sm text-slate-600">{msg || 'This ticket link may have expired or been removed.'}</p>
          <div className="mt-5 flex justify-center gap-2">
            <button className="btn-secondary" onClick={refetchTicket}><RefreshCw className="h-4 w-4" /> Try again</button>
            <Link href="/my-tickets" className="btn-primary">My tickets</Link>
          </div>
        </div>
      </div>,
    );
  }

  const copy = statusCopy(ticket.status);
  const address = [ticket.branchAddress].filter(Boolean).join('');
  const calledOrServing = ticket.status === 'CALLED' || ticket.status === 'SERVING';
  const canRejoin = isTerminal && ticket.queueStatus === 'OPEN';

  return chrome(
    <div>
      <section className="text-white" style={{ background: `linear-gradient(135deg, ${brand}, #0B1220)` }}>
        <div className="container-page py-5 sm:py-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              {ticket.organizationLogoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={ticket.organizationLogoUrl} alt={ticket.organizationName} className="h-10 w-10 rounded-xl bg-white object-cover p-0.5" />
              ) : (
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15 font-bold">{ticket.organizationName.slice(0, 1).toUpperCase()}</span>
              )}
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{ticket.organizationName}</p>
                <p className="truncate text-xs text-white/70">{ticket.branchName} · {ticket.serviceName}</p>
              </div>
            </div>
            <button onClick={refetchTicket} className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20" disabled={ticketQuery.isFetching}>
              <RefreshCw className={`h-3.5 w-3.5 ${ticketQuery.isFetching ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
        </div>
      </section>

      <div className="container-page -mt-0 grid gap-6 py-6 lg:grid-cols-5 lg:py-8">
        <div className="space-y-5 lg:col-span-3">
          {ticketQuery.isError && <ErrorBanner message="Live updates paused - showing the last known status." onRetry={refetchTicket} />}

          <div className="card overflow-hidden">
            <div className="px-5 py-6 text-center sm:px-8">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">Your token</p>
              <p className="mt-1 text-6xl font-extrabold tracking-tight sm:text-7xl" style={{ color: brand }}>{ticket.tokenNumber}</p>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                <span className={statusBadgeClass(ticket.status)}>{titleCase(ticket.status)}</span>
                <span className="text-xs text-slate-500">{ticket.customerName}</span>
              </div>
              <h1 className="mt-4 text-xl font-bold text-ink">{copy.title}</h1>
              <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">{copy.body}</p>

              {calledOrServing && (
                <div className="mx-auto mt-5 max-w-md rounded-2xl border-2 border-emerald-300 bg-emerald-50 px-5 py-4">
                  <p className="flex items-center justify-center gap-1.5 text-sm font-bold text-emerald-800"><BellRing className="h-4 w-4" /> Go to {ticket.counterName ?? 'the counter'} now</p>
                  <p className="mt-1 text-xs text-emerald-700">Show this token on your phone to the staff.</p>
                </div>
              )}

              {ticket.status === 'WAITING' && (
                <div className="mt-5 grid grid-cols-3 gap-2 sm:gap-3">
                  <div className="rounded-2xl bg-slate-50 px-3 py-4">
                    <p className="text-2xl font-extrabold text-ink">{ticket.peopleAhead}</p>
                    <p className="mt-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Ahead of you</p>
                  </div>
                  <div className="rounded-2xl bg-slate-50 px-3 py-4">
                    <p className="text-2xl font-extrabold text-ink">{ticket.position ?? '-'}</p>
                    <p className="mt-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Your position</p>
                  </div>
                  <div className="rounded-2xl bg-slate-50 px-3 py-4">
                    <p className="text-2xl font-extrabold text-ink">{ticket.eta ? (ticket.eta.maxMinutes <= 0 ? '<1' : ticket.eta.minMinutes === ticket.eta.maxMinutes ? ticket.eta.minMinutes : `${ticket.eta.minMinutes}-${ticket.eta.maxMinutes}`) : '-'}</p>
                    <p className="mt-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Min wait</p>
                  </div>
                </div>
              )}

              {ticket.status === 'WAITING' && ticket.queueStatus !== 'OPEN' && (
                <p className="mx-auto mt-4 max-w-md rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">
                  {ticket.queueStatus === 'PAUSED' ? 'The queue is temporarily paused. Waiting continues when staff resume it.' : 'The queue is closing. If your token is not called, it may expire.'}
                </p>
              )}
            </div>

            {!isTerminal && (
              <div className="border-t border-slate-100 px-5 py-5 sm:px-8">
                <div className="flex items-center justify-between">
                  {steps.map((s, i) => (
                    <div key={s.key} className="flex flex-1 flex-col items-center">
                      <div className="flex w-full items-center">
                        <span className={`h-0.5 flex-1 ${i === 0 ? 'bg-transparent' : s.done || s.active ? 'bg-emerald-400' : 'bg-slate-200'}`} />
                        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${s.active ? 'text-white' : s.done ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-400'}`} style={s.active ? { background: brand } : undefined}>
                          {s.done ? <CheckCircle2 className="h-4 w-4" /> : i + 1}
                        </span>
                        <span className={`h-0.5 flex-1 ${i === steps.length - 1 ? 'bg-transparent' : s.done ? 'bg-emerald-400' : 'bg-slate-200'}`} />
                      </div>
                      <span className={`mt-1.5 text-[11px] font-semibold ${s.active ? 'text-ink' : 'text-slate-400'}`}>{s.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {ticket.status === 'WAITING' && ticket.nowServing.length > 0 && (
            <div className="card p-5">
              <h2 className="mb-3 text-sm font-bold text-ink">Now serving</h2>
              <div className="flex flex-wrap gap-2">
                {ticket.nowServing.map((n) => (
                  <div key={`${n.tokenNumber}-${n.counterName ?? ''}`} className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2">
                    <p className="text-lg font-extrabold leading-tight text-ink">{n.tokenNumber}</p>
                    <p className="text-[11px] text-slate-500">{n.counterName ?? titleCase(n.status)}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {ticket.canCancel && (
            <div className="card flex flex-col items-start justify-between gap-3 p-5 sm:flex-row sm:items-center">
              <div>
                <p className="text-sm font-semibold text-ink">Can&apos;t make it anymore?</p>
                <p className="text-xs text-slate-500">Cancel your token so the people behind you move up.</p>
              </div>
              <button className="btn-danger btn-sm shrink-0" onClick={() => { setCancelReason(''); setCancelOpen(true); }}><XCircle className="h-4 w-4" /> Cancel my token</button>
            </div>
          )}
        </div>

        <aside className="space-y-4 lg:col-span-2">
          <div className="card overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-4">
              <h2 className="flex items-center gap-2 font-bold text-ink"><Ticket className="h-4 w-4" style={{ color: brand }} /> Ticket details</h2>
            </div>
            <dl className="space-y-3 px-5 py-4 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-slate-500">Service</dt><dd className="text-right font-semibold text-ink">{ticket.serviceName}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-slate-500">Status</dt><dd className="font-semibold text-ink">{titleCase(ticket.status)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-slate-500">Joined</dt><dd className="text-right text-ink">{formatDateTime(ticket.joinedAt)}</dd></div>
              {ticket.counterName && <div className="flex justify-between gap-3"><dt className="text-slate-500">Counter</dt><dd className="font-semibold text-ink">{ticket.counterName}</dd></div>}
              {ticket.calledAt && <div className="flex justify-between gap-3"><dt className="text-slate-500">Called</dt><dd className="text-right text-ink">{formatDateTime(ticket.calledAt)}</dd></div>}
              {ticket.completedAt && <div className="flex justify-between gap-3"><dt className="text-slate-500">Completed</dt><dd className="text-right text-ink">{formatDateTime(ticket.completedAt)}</dd></div>}
              {ticket.cancelledAt && <div className="flex justify-between gap-3"><dt className="text-slate-500">Cancelled</dt><dd className="text-right text-ink">{formatDateTime(ticket.cancelledAt)}</dd></div>}
            </dl>
          </div>

          <div className="card p-5 text-sm">
            <h2 className="mb-2 font-bold text-ink">{ticket.branchName}</h2>
            <p className="flex items-start gap-2 text-slate-600"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /> {address}</p>
            {ticket.branchPhone && <a href={`tel:${ticket.branchPhone}`} className="mt-2 inline-flex items-center gap-2 font-medium text-brand-600 hover:underline"><Phone className="h-4 w-4" /> {ticket.branchPhone}</a>}
          </div>

          <div className="card p-5">
            <h2 className="flex items-center gap-2 text-sm font-bold text-ink"><Clock className="h-4 w-4 text-slate-400" /> Auto-updating</h2>
            <p className="mt-1.5 text-xs text-slate-500">This page refreshes every few seconds. Last checked {relativeTime(ticket.serverTime)}.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {canRejoin && <Link href={`/q/${ticket.queuePublicId}`} className="btn-primary btn-sm" style={{ background: brand }}>Join queue again <ArrowRight className="h-3.5 w-3.5" /></Link>}
              {isTerminal && <button className="btn-secondary btn-sm" onClick={forgetTicket}>Remove from device</button>}
              <Link href="/my-tickets" className="btn-secondary btn-sm"><Users className="h-3.5 w-3.5" /> My tickets</Link>
            </div>
          </div>
        </aside>
      </div>

      <Modal
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancel this token?"
        size="sm"
        footer={<><button className="btn-secondary" onClick={() => setCancelOpen(false)}>Keep my token</button><button className="btn-danger" disabled={cancelling} onClick={cancelTicket}>{cancelling ? 'Cancelling...' : 'Yes, cancel it'}</button></>}
      >
        <p className="text-sm text-slate-600">Your token <span className="font-semibold text-ink">{ticket.tokenNumber}</span> will be removed from the queue and you&apos;ll lose your place. You can rejoin later if the queue is open.</p>
        <label className="label mt-4">Reason <span className="font-normal text-slate-400">(optional)</span></label>
        <input className="input" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="e.g. Plans changed" maxLength={200} />
      </Modal>
    </div>,
  );
}

export default function TicketPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen flex-col bg-surface">
          <CustomerHeader />
          <main className="flex flex-1 items-center justify-center"><Spinner className="h-7 w-7" /></main>
        </div>
      }
    >
      <TicketContent />
    </Suspense>
  );
}
