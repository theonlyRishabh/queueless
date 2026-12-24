'use client';

import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LifeBuoy, MessageSquare, Plus, Send, XCircle } from 'lucide-react';
import type { SupportTicketDto } from '@queueless/shared';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDateTime, relativeTime } from '@/lib/format';
import { DashboardShell } from '@/components/dashboard-shell';
import { EmptyState, ErrorBanner, Modal, PageHeader, SkeletonRows, StatusPill } from '@/components/ui';
import { useToast } from '@/components/toast';

const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;

function priorityClass(p: string) {
  switch (p) {
    case 'URGENT':
      return 'badge-rose';
    case 'HIGH':
      return 'badge-amber';
    case 'LOW':
      return 'badge-slate';
    default:
      return 'badge-brand';
  }
}

export default function SupportPage() {
  const { activeOrgId } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [statusFilter, setStatusFilter] = useState('');

  const ticketsQuery = useQuery({
    queryKey: ['support-tickets', activeOrgId],
    queryFn: () => api<SupportTicketDto[]>('/support/tickets'),
  });
  const detailQuery = useQuery({
    queryKey: ['support-ticket', activeOrgId, openId],
    queryFn: () => api<SupportTicketDto>(`/support/tickets/${openId}`),
    enabled: !!openId,
  });

  const tickets = (ticketsQuery.data ?? []).filter((t) => !statusFilter || t.status === statusFilter);
  const openCount = (ticketsQuery.data ?? []).filter((t) => !['RESOLVED', 'CLOSED'].includes(t.status)).length;

  return (
    <DashboardShell>
      <PageHeader
        title="Help & support"
        subtitle="Raise a ticket with the QueueLess team and track replies in one place."
        actions={<button className="btn-primary" onClick={() => setCreating(true)}><Plus className="h-4 w-4" /> New ticket</button>}
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="inline-flex flex-wrap gap-1.5">
          {[['', 'All'], ['OPEN', 'Open'], ['IN_PROGRESS', 'In progress'], ['WAITING', 'Waiting'], ['RESOLVED', 'Resolved'], ['CLOSED', 'Closed']].map(([val, label]) => (
            <button key={val} onClick={() => setStatusFilter(val)} className={`rounded-full px-3 py-1 text-xs font-semibold transition ${statusFilter === val ? 'bg-brand-500 text-white' : 'bg-panel text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'}`}>{label}</button>
          ))}
        </div>
        <span className="text-xs text-slate-500">{openCount} open {openCount === 1 ? 'ticket' : 'tickets'}</span>
      </div>

      {ticketsQuery.isError && <ErrorBanner message={errorMessage(ticketsQuery.error)} onRetry={() => ticketsQuery.refetch()} />}

      {ticketsQuery.isLoading ? (
        <div className="card"><SkeletonRows rows={5} /></div>
      ) : tickets.length === 0 ? (
        <div className="card p-4">
          <EmptyState
            icon={<LifeBuoy className="h-5 w-5" />}
            title={statusFilter ? 'No tickets with this status' : 'No support tickets yet'}
            description="Need help with setup, billing or anything else? Open a ticket and we will get back to you by email and here in the dashboard."
            action={<button className="btn-primary" onClick={() => setCreating(true)}><Plus className="h-4 w-4" /> New ticket</button>}
          />
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Ticket</th><th>Subject</th><th>Priority</th><th>Status</th><th>Updated</th><th /></tr></thead>
              <tbody>
                {tickets.map((t) => (
                  <tr key={t.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setOpenId(t.id)}>
                    <td className="whitespace-nowrap font-mono text-xs font-semibold text-slate-600">{t.ticketNumber}</td>
                    <td className="max-w-[360px]"><p className="truncate font-semibold text-ink">{t.subject}</p><p className="truncate text-xs text-slate-500">{t.description}</p></td>
                    <td><span className={`badge ${priorityClass(t.priority)}`}>{t.priority}</span></td>
                    <td><StatusPill status={t.status} /></td>
                    <td className="whitespace-nowrap text-xs text-slate-500" title={formatDateTime(t.updatedAt)}>{relativeTime(t.updatedAt)}</td>
                    <td className="text-right"><button className="btn-secondary btn-sm" onClick={(e) => { e.stopPropagation(); setOpenId(t.id); }}>View</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <NewTicketModal open={creating} onClose={() => setCreating(false)} onCreated={(t) => { setCreating(false); void qc.invalidateQueries({ queryKey: ['support-tickets'] }); setOpenId(t.id); }} />

      <TicketModal
        open={!!openId}
        onClose={() => { setOpenId(null); void qc.invalidateQueries({ queryKey: ['support-tickets'] }); }}
        ticket={detailQuery.data}
        loading={detailQuery.isLoading}
        error={detailQuery.isError ? errorMessage(detailQuery.error) : null}
        onRefresh={() => qc.invalidateQueries({ queryKey: ['support-ticket', activeOrgId, openId] })}
        onToast={(type, msg) => (type === 'error' ? toast.error(msg) : toast.success(msg))}
      />
    </DashboardShell>
  );
}

function NewTicketModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (t: SupportTicketDto) => void }) {
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<(typeof PRIORITIES)[number]>('MEDIUM');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) { setSubject(''); setDescription(''); setPriority('MEDIUM'); setError(null); }
  }, [open]);

  async function submit() {
    if (subject.trim().length < 4) return setError('Subject must be at least 4 characters.');
    if (description.trim().length < 10) return setError('Please describe the issue in at least 10 characters.');
    setBusy(true);
    setError(null);
    try {
      const t = await api<SupportTicketDto>('/support/tickets', { method: 'POST', body: { subject: subject.trim(), description: description.trim(), priority } });
      onCreated(t);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Open a support ticket"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={submit}>{busy ? 'Submitting...' : 'Submit ticket'}</button></>}
    >
      {error && <div className="mb-3"><ErrorBanner message={error} /></div>}
      <div className="space-y-4">
        <div><label className="label">Subject</label><input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Display screen shows wrong queue" maxLength={140} /></div>
        <div>
          <label className="label">Priority</label>
          <div className="grid grid-cols-4 gap-2">
            {PRIORITIES.map((p) => (
              <button key={p} type="button" onClick={() => setPriority(p)} className={`rounded-lg border px-2 py-2 text-xs font-semibold transition ${priority === p ? 'border-brand-500 bg-brand-50 text-brand-300' : 'border-slate-200 text-slate-600 hover:border-slate-300'}`}>{p}</button>
            ))}
          </div>
        </div>
        <div><label className="label">What happened?</label><textarea className="textarea" rows={5} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Tell us what you were doing, what you expected and what you saw." maxLength={3000} /></div>
      </div>
    </Modal>
  );
}

function TicketModal({
  open,
  onClose,
  ticket,
  loading,
  error,
  onRefresh,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  ticket: SupportTicketDto | undefined;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onToast: (type: 'success' | 'error', msg: string) => void;
}) {
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { setReply(''); }, [ticket?.id]);

  async function sendReply() {
    if (!ticket || reply.trim().length === 0) return;
    setBusy(true);
    try {
      await api(`/support/tickets/${ticket.id}/messages`, { method: 'POST', body: { body: reply.trim() } });
      setReply('');
      onRefresh();
    } catch (err) {
      onToast('error', errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function closeTicket() {
    if (!ticket) return;
    setBusy(true);
    try {
      await api(`/support/tickets/${ticket.id}/close`, { method: 'POST', body: {} });
      onToast('success', 'Ticket closed.');
      onRefresh();
    } catch (err) {
      onToast('error', errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const closed = ticket ? ['CLOSED', 'RESOLVED'].includes(ticket.status) : false;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={ticket ? `${ticket.ticketNumber} · ${ticket.subject}` : 'Support ticket'}
      size="lg"
      footer={ticket ? <button className="btn-secondary" onClick={onClose}>Close window</button> : undefined}
    >
      {error && <ErrorBanner message={error} onRetry={onRefresh} />}
      {loading && !ticket ? (
        <SkeletonRows rows={4} />
      ) : ticket ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <StatusPill status={ticket.status} />
            <span className={`badge ${priorityClass(ticket.priority)}`}>{ticket.priority}</span>
            <span>Opened {formatDateTime(ticket.createdAt)}</span>
          </div>
          <div className="rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
            <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-500"><LifeBuoy className="h-3.5 w-3.5" /> Original request</p>
            <p className="whitespace-pre-wrap">{ticket.description}</p>
          </div>

          <div>
            <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-ink"><MessageSquare className="h-4 w-4" /> Conversation</p>
            {(!ticket.messages || ticket.messages.length === 0) ? (
              <p className="text-sm text-slate-500">No replies yet. Our team usually responds within one business day.</p>
            ) : (
              <ul className="space-y-3">
                {ticket.messages.map((m) => (
                  <li key={m.id} className={`rounded-xl border p-3 text-sm ${m.isStaff ? 'border-brand-100 bg-brand-50/60' : 'border-slate-200 bg-panel'}`}>
                    <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-ink">{m.authorName} {m.isStaff && <span className="badge-brand ml-1">QueueLess team</span>}</span>
                      <span className="text-slate-400">{formatDateTime(m.createdAt)}</span>
                    </div>
                    <p className="whitespace-pre-wrap text-slate-700">{m.body}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {closed ? (
            <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">This ticket is {ticket.status.toLowerCase()}. Open a new ticket if you still need help.</p>
          ) : (
            <div>
              <label className="label">Reply</label>
              <textarea className="textarea" rows={3} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Add more details or answer the team..." maxLength={3000} />
              <div className="mt-2 flex items-center justify-between">
                <button className="btn-ghost btn-sm text-rose-600" disabled={busy} onClick={closeTicket}><XCircle className="h-4 w-4" /> Close ticket</button>
                <button className="btn-primary btn-sm" disabled={busy || reply.trim().length === 0} onClick={sendReply}><Send className="h-3.5 w-3.5" /> {busy ? 'Sending...' : 'Send reply'}</button>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </Modal>
  );
}
