'use client';

import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LifeBuoy, MessageSquare, Search, Send } from 'lucide-react';
import type { SupportTicketDto } from '@queueless/shared';
import { api, errorMessage } from '@/lib/api';
import { formatDateTime, relativeTime } from '@/lib/format';
import type { PlatformPage } from '@/lib/platform';
import { EmptyState, ErrorBanner, Modal, PageHeader, Pagination, SkeletonRows, StatusPill } from '@/components/ui';
import { useToast } from '@/components/toast';

const STATUSES = ['OPEN', 'IN_PROGRESS', 'WAITING', 'RESOLVED', 'CLOSED'];
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];

function priorityClass(p: string) {
  if (p === 'URGENT') return 'badge-rose';
  if (p === 'HIGH') return 'badge-amber';
  if (p === 'LOW') return 'badge-slate';
  return 'badge-brand';
}

export default function SuperAdminSupportPage() {
  const toast = useToast();
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  const params = new URLSearchParams({ page: String(page), pageSize: '15' });
  if (search) params.set('search', search);
  if (status) params.set('status', status);
  if (priority) params.set('priority', priority);

  const listQuery = useQuery({
    queryKey: ['sa-support', page, search, status, priority],
    queryFn: () => api<PlatformPage<SupportTicketDto>>(`/super-admin/support-tickets?${params.toString()}`),
  });
  const detailQuery = useQuery({
    queryKey: ['sa-support-ticket', openId],
    queryFn: () => api<SupportTicketDto>(`/super-admin/support-tickets/${openId}`),
    enabled: !!openId,
  });

  async function refresh() {
    await qc.invalidateQueries({ queryKey: ['sa-support'] });
    if (openId) await qc.invalidateQueries({ queryKey: ['sa-support-ticket', openId] });
  }

  const data = listQuery.data;

  return (
    <div>
      <PageHeader title="Support tickets" subtitle="Requests raised by organizations and public contact form enquiries." />

      <form className="mb-4 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); setPage(1); setSearch(searchInput.trim()); }}>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input w-60 pl-9" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Search ticket, subject, org..." />
        </div>
        <select className="select w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
        </select>
        <select className="select w-auto" value={priority} onChange={(e) => { setPriority(e.target.value); setPage(1); }}>
          <option value="">All priorities</option>
          {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <button className="btn-secondary" type="submit">Apply</button>
      </form>

      {listQuery.isError && <ErrorBanner message={errorMessage(listQuery.error)} onRetry={() => listQuery.refetch()} />}

      <div className="card overflow-hidden">
        {listQuery.isLoading ? (
          <SkeletonRows rows={7} />
        ) : !data || data.items.length === 0 ? (
          <div className="p-4"><EmptyState icon={<LifeBuoy className="h-5 w-5" />} title="No support tickets found" description="Tickets raised from the dashboard and the public contact page land here." /></div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="table !min-w-[900px]">
                <thead><tr><th>Ticket</th><th>Organization</th><th>Subject</th><th>Priority</th><th>Status</th><th>Updated</th><th /></tr></thead>
                <tbody>
                  {data.items.map((t) => (
                    <tr key={t.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setOpenId(t.id)}>
                      <td className="whitespace-nowrap font-mono text-xs font-semibold text-slate-600">{t.ticketNumber}</td>
                      <td className="text-xs font-medium text-ink">{t.organizationName ?? <span className="text-slate-400">Public</span>}</td>
                      <td className="max-w-[300px]"><p className="truncate font-semibold text-ink">{t.subject}</p><p className="truncate text-xs text-slate-500">{t.description}</p></td>
                      <td><span className={`badge ${priorityClass(t.priority)}`}>{t.priority}</span></td>
                      <td><StatusPill status={t.status} /></td>
                      <td className="whitespace-nowrap text-xs text-slate-500" title={formatDateTime(t.updatedAt)}>{relativeTime(t.updatedAt)}</td>
                      <td className="text-right"><button className="btn-secondary btn-sm" onClick={(e) => { e.stopPropagation(); setOpenId(t.id); }}>Open</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onChange={setPage} />
          </>
        )}
      </div>

      <PlatformTicketModal
        ticket={detailQuery.data}
        loading={detailQuery.isLoading}
        error={detailQuery.isError ? errorMessage(detailQuery.error) : null}
        onClose={() => { setOpenId(null); void refresh(); }}
        onChanged={refresh}
        onToast={(type, msg) => (type === 'error' ? toast.error(msg) : toast.success(msg))}
      />
    </div>
  );
}

function PlatformTicketModal({
  ticket,
  loading,
  error,
  onClose,
  onChanged,
  onToast,
}: {
  ticket: SupportTicketDto | undefined;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onChanged: () => Promise<void>;
  onToast: (type: 'success' | 'error', msg: string) => void;
}) {
  const [reply, setReply] = useState('');
  const [replyStatus, setReplyStatus] = useState('');
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (ticket) {
      setStatus(ticket.status);
      setPriority(ticket.priority);
      setReply('');
      setReplyStatus('');
    }
  }, [ticket?.id, ticket?.status, ticket?.priority, ticket]);

  async function saveMeta() {
    if (!ticket) return;
    setBusy(true);
    try {
      const body: Record<string, unknown> = {};
      if (status !== ticket.status) body.status = status;
      if (priority !== ticket.priority) body.priority = priority;
      if (Object.keys(body).length === 0) return;
      await api(`/super-admin/support-tickets/${ticket.id}`, { method: 'PATCH', body });
      onToast('success', 'Ticket updated.');
      await onChanged();
    } catch (err) {
      onToast('error', errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function sendReply() {
    if (!ticket || reply.trim().length === 0) return;
    setBusy(true);
    try {
      await api(`/super-admin/support-tickets/${ticket.id}/messages`, { method: 'POST', body: { body: reply.trim(), ...(replyStatus ? { status: replyStatus } : {}) } });
      setReply('');
      setReplyStatus('');
      onToast('success', 'Reply sent.');
      await onChanged();
    } catch (err) {
      onToast('error', errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={!!ticket || loading} onClose={onClose} title={ticket ? `${ticket.ticketNumber} · ${ticket.subject}` : 'Support ticket'} size="lg" footer={<button className="btn-secondary" onClick={onClose}>Close</button>}>
      {error && <ErrorBanner message={error} />}
      {loading && !ticket ? (
        <SkeletonRows rows={5} />
      ) : ticket ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <StatusPill status={ticket.status} />
            <span className={`badge ${priorityClass(ticket.priority)}`}>{ticket.priority}</span>
            {ticket.organizationName && <span className="badge-slate">{ticket.organizationName}</span>}
            <span>Opened {formatDateTime(ticket.createdAt)}</span>
          </div>

          <div className="rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
            <p className="mb-1 text-xs font-semibold text-slate-500">Original request</p>
            <p className="whitespace-pre-wrap">{ticket.description}</p>
          </div>

          <div>
            <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-ink"><MessageSquare className="h-4 w-4" /> Conversation</p>
            {!ticket.messages || ticket.messages.length === 0 ? (
              <p className="text-sm text-slate-500">No replies yet.</p>
            ) : (
              <ul className="space-y-3">
                {ticket.messages.map((m) => (
                  <li key={m.id} className={`rounded-xl border p-3 text-sm ${m.isStaff ? 'border-brand-100 bg-brand-50/60' : 'border-slate-200 bg-white'}`}>
                    <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-ink">{m.authorName} {m.isStaff && <span className="badge-brand ml-1">Staff</span>}</span>
                      <span className="text-slate-400">{formatDateTime(m.createdAt)}</span>
                    </div>
                    <p className="whitespace-pre-wrap text-slate-700">{m.body}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 p-4">
            <div className="mb-3 flex flex-wrap items-end gap-3">
              <div>
                <label className="label">Status</label>
                <select className="select w-44" value={status} onChange={(e) => setStatus(e.target.value)}>
                  {STATUSES.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Priority</label>
                <select className="select w-36" value={priority} onChange={(e) => setPriority(e.target.value)}>
                  {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
              <button className="btn-secondary ml-auto" disabled={busy || (status === ticket.status && priority === ticket.priority)} onClick={saveMeta}>Update ticket</button>
            </div>

            <label className="label">Reply to customer</label>
            <textarea className="textarea" rows={3} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Write a response..." maxLength={3000} />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <select className="select w-auto text-xs" value={replyStatus} onChange={(e) => setReplyStatus(e.target.value)} aria-label="Set status after replying">
                <option value="">Keep status after reply</option>
                {STATUSES.map((s) => <option key={s} value={s}>Set status: {s.replace('_', ' ')}</option>)}
              </select>
              <button className="btn-primary btn-sm" disabled={busy || reply.trim().length === 0} onClick={sendReply}><Send className="h-3.5 w-3.5" /> {busy ? 'Sending...' : 'Send reply'}</button>
            </div>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
