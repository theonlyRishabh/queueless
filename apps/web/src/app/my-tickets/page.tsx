'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Link2, RefreshCw, Ticket, Trash2 } from 'lucide-react';
import type { PublicTicketSummary } from '@queueless/shared';
import { api, errorMessage } from '@/lib/api';
import { formatDateTime, listTicketRefs, removeTicketRef, saveTicketRef, statusBadgeClass, titleCase } from '@/lib/format';
import { CustomerFooter, CustomerHeader } from '@/components/customer-shell';
import { EmptyState, ErrorBanner, SkeletonRows } from '@/components/ui';
import { useToast } from '@/components/toast';

type TicketRef = { publicId: string; key: string; tokenNumber?: string; serviceName?: string; organizationName?: string };

const TERMINAL = ['COMPLETED', 'CANCELLED', 'EXPIRED', 'NO_SHOW', 'SKIPPED'];

export default function MyTicketsPage() {
  const toast = useToast();
  const [refs, setRefs] = useState<TicketRef[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [linkInput, setLinkInput] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);

  useEffect(() => {
    setRefs(listTicketRefs());
    setLoaded(true);
  }, []);

  const key = useMemo(() => refs.map((r) => `${r.publicId}:${r.key}`).join('|'), [refs]);

  const lookupQuery = useQuery({
    queryKey: ['my-tickets-lookup', key],
    queryFn: () => api<PublicTicketSummary[]>('/public/tickets/lookup', { method: 'POST', auth: false, org: false, body: { tickets: refs.map((r) => ({ publicId: r.publicId, key: r.key })) } }),
    enabled: loaded && refs.length > 0,
    retry: false,
    refetchInterval: 15000,
    refetchIntervalInBackground: true,
  });

  const summaries = lookupQuery.data ?? [];
  const rows = refs.map((ref) => ({ ref, summary: summaries.find((s) => s.publicId === ref.publicId) }));
  const sorted = [...rows].sort((a, b) => {
    const at = a.summary && TERMINAL.includes(a.summary.status) ? 1 : 0;
    const bt = b.summary && TERMINAL.includes(b.summary.status) ? 1 : 0;
    return at - bt;
  });
  const activeCount = rows.filter((r) => r.summary && !TERMINAL.includes(r.summary.status)).length;

  function remove(publicId: string) {
    removeTicketRef(publicId);
    setRefs(listTicketRefs());
  }

  function addFromLink() {
    setLinkError(null);
    const raw = linkInput.trim();
    if (!raw) return;
    let parsed: URL;
    try {
      parsed = new URL(raw, typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000');
    } catch {
      return setLinkError('Paste the full ticket link you received.');
    }
    const match = parsed.pathname.match(/\/ticket\/([^/?#]+)/);
    const ticketId = match?.[1];
    const ticketKey = parsed.searchParams.get('key');
    if (!ticketId || !ticketKey) return setLinkError('That link does not look like a QueueLess ticket link. It should contain /ticket/... and a key.');
    saveTicketRef({ publicId: ticketId, key: ticketKey });
    setRefs(listTicketRefs());
    setLinkInput('');
    toast.success('Ticket added to this device.');
  }

  return (
    <div className="flex min-h-screen flex-col bg-surface">
      <CustomerHeader />
      <main className="flex-1">
        <div className="container-page py-8 sm:py-10">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-ink">My tickets</h1>
              <p className="mt-1 text-sm text-slate-500">Live tokens saved on this device. {activeCount > 0 ? `${activeCount} active right now.` : 'Tickets you join appear here automatically.'}</p>
            </div>
            <button className="btn-secondary btn-sm" onClick={() => void lookupQuery.refetch()} disabled={refs.length === 0 || lookupQuery.isFetching}>
              <RefreshCw className={`h-3.5 w-3.5 ${lookupQuery.isFetching ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>

          <div className="card mb-6 flex flex-col gap-2 p-4 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="input pl-9" value={linkInput} onChange={(e) => setLinkInput(e.target.value)} placeholder="On another device? Paste your ticket link here (contains ?key=...)" />
            </div>
            <button className="btn-primary shrink-0" onClick={addFromLink} disabled={!linkInput.trim()}>Add ticket</button>
            {linkError && <p className="text-xs text-rose-600 sm:w-full">{linkError}</p>}
          </div>

          {lookupQuery.isError && <ErrorBanner message={errorMessage(lookupQuery.error)} onRetry={() => lookupQuery.refetch()} />}

          {!loaded ? (
            <div className="card"><SkeletonRows rows={3} /></div>
          ) : refs.length === 0 ? (
            <div className="card p-4">
              <EmptyState
                icon={<Ticket className="h-5 w-5" />}
                title="No tickets on this device yet"
                description="Join a queue using the link or QR code from the business. Your active tokens and their live status will show up here."
                action={<div className="flex flex-wrap justify-center gap-2"><Link href="/" className="btn-primary">Find a queue</Link><Link href="/help" className="btn-secondary">How it works</Link></div>}
              />
            </div>
          ) : lookupQuery.isLoading ? (
            <div className="card"><SkeletonRows rows={3} /></div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {sorted.map(({ ref, summary }) => {
                const status = summary?.status;
                const terminal = status ? TERMINAL.includes(status) : false;
                return (
                  <div key={ref.publicId} className={`card flex flex-col p-5 ${terminal ? 'opacity-75' : ''}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-slate-500">{summary?.organizationName ?? ref.organizationName ?? 'QueueLess'}{summary?.branchName ? ` · ${summary.branchName}` : ''}</p>
                        <h2 className="mt-0.5 truncate text-lg font-bold text-ink">{summary?.serviceName ?? ref.serviceName ?? 'Queue ticket'}</h2>
                      </div>
                      {status ? <span className={statusBadgeClass(status)}>{titleCase(status)}</span> : <span className="badge-slate">Unavailable</span>}
                    </div>

                    <div className="mt-4 flex items-end justify-between gap-3">
                      <div>
                        <p className="text-3xl font-extrabold tracking-tight" style={{ color: summary?.brandColor ?? '#635BFF' }}>{summary?.tokenNumber ?? ref.tokenNumber ?? '--'}</p>
                        {summary?.joinedAt && <p className="mt-1 text-xs text-slate-500">Joined {formatDateTime(summary.joinedAt)}</p>}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <button className="btn-ghost btn-sm text-slate-400 hover:text-rose-600" aria-label="Remove ticket from this device" title="Remove from this device" onClick={() => remove(ref.publicId)}><Trash2 className="h-4 w-4" /></button>
                        {summary ? (
                          <Link href={`/ticket/${ref.publicId}`} className="btn-primary btn-sm" style={{ background: summary.brandColor }}>View live status <ArrowRight className="h-3.5 w-3.5" /></Link>
                        ) : (
                          <span className="text-xs text-slate-400">Ticket not found or link expired</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>
      <CustomerFooter />
    </div>
  );
}
