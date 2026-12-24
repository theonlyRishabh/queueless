'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, Inbox, Send } from 'lucide-react';
import type { NotificationDeliveryDto, NotificationDto, Paginated } from '@queueless/shared';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDateTime, relativeTime } from '@/lib/format';
import { DashboardShell } from '@/components/dashboard-shell';
import { EmptyState, ErrorBanner, PageHeader, Pagination, SkeletonRows, StatusPill } from '@/components/ui';
import { useToast } from '@/components/toast';

type NotificationsResponse = Paginated<NotificationDto> & { unreadCount: number };

export default function NotificationsPage() {
  const { activeOrgId, can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'inbox' | 'deliveries'>('inbox');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [delPage, setDelPage] = useState(1);

  const notificationsQuery = useQuery({
    queryKey: ['notifications', activeOrgId, 'page', page, unreadOnly],
    queryFn: () => api<NotificationsResponse>(`/notifications?page=${page}&pageSize=15${unreadOnly ? '&unread=true' : ''}`),
  });
  const deliveriesQuery = useQuery({
    queryKey: ['deliveries', activeOrgId, delPage],
    queryFn: () => api<Paginated<NotificationDeliveryDto>>(`/organizations/current/deliveries?page=${delPage}&pageSize=20`),
    enabled: tab === 'deliveries' && can('notifications:manage'),
  });

  const notes = notificationsQuery.data;

  async function markRead(id: string) {
    try {
      await api(`/notifications/${id}/read`, { method: 'POST', body: {} });
      await qc.invalidateQueries({ queryKey: ['notifications'] });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function markAllRead() {
    try {
      await api('/notifications/read-all', { method: 'POST', body: {} });
      toast.success('All notifications marked as read.');
      await qc.invalidateQueries({ queryKey: ['notifications'] });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <DashboardShell>
      <PageHeader
        title="Notifications"
        subtitle="Your in-app inbox and the log of every message QueueLess attempted to send to customers."
        actions={
          tab === 'inbox' ? (
            <button className="btn-secondary" disabled={(notes?.unreadCount ?? 0) === 0} onClick={markAllRead}><CheckCheck className="h-4 w-4" /> Mark all read</button>
          ) : undefined
        }
      />

      <div className="mb-4 inline-flex rounded-xl border border-slate-200 bg-panel p-1">
        <button onClick={() => setTab('inbox')} className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold ${tab === 'inbox' ? 'bg-brand-500 text-white' : 'text-slate-600 hover:text-ink'}`}><Bell className="h-4 w-4" /> Inbox {notes && notes.unreadCount > 0 ? `(${notes.unreadCount})` : ''}</button>
        <button onClick={() => setTab('deliveries')} className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold ${tab === 'deliveries' ? 'bg-brand-500 text-white' : 'text-slate-600 hover:text-ink'}`}><Send className="h-4 w-4" /> Delivery log</button>
      </div>

      {tab === 'inbox' ? (
        <>
          <div className="mb-4 flex items-center gap-2 text-sm">
            <label className="inline-flex items-center gap-2 text-slate-600"><input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-400" checked={unreadOnly} onChange={(e) => { setUnreadOnly(e.target.checked); setPage(1); }} /> Show unread only</label>
          </div>
          {notificationsQuery.isError && <ErrorBanner message={errorMessage(notificationsQuery.error)} onRetry={() => notificationsQuery.refetch()} />}
          <div className="card overflow-hidden">
            {notificationsQuery.isLoading ? (
              <SkeletonRows rows={5} />
            ) : !notes || notes.items.length === 0 ? (
              <div className="p-4"><EmptyState icon={<Inbox className="h-5 w-5" />} title="No notifications" description="Updates about queues, tokens, staff and billing will appear here." /></div>
            ) : (
              <>
                <ul className="divide-y divide-slate-100">
                  {notes.items.map((n) => (
                    <li key={n.id} className={`flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-start sm:justify-between ${!n.readAt ? 'bg-brand-50/40' : ''}`}>
                      <div className="flex items-start gap-3">
                        <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${!n.readAt ? 'bg-brand-500' : 'bg-slate-200'}`} />
                        <div>
                          <p className="font-semibold text-ink">{n.title}</p>
                          <p className="mt-0.5 text-sm text-slate-600">{n.body}</p>
                          <p className="mt-1 text-xs text-slate-400">{formatDateTime(n.createdAt)} · {relativeTime(n.createdAt)}</p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 pl-5 sm:pl-0">
                        {n.link && <Link href={n.link} className="btn-secondary btn-sm">Open</Link>}
                        {!n.readAt && <button className="btn-ghost btn-sm" onClick={() => markRead(n.id)}>Mark read</button>}
                      </div>
                    </li>
                  ))}
                </ul>
                <Pagination page={notes.page} totalPages={notes.totalPages} total={notes.total} onChange={setPage} />
              </>
            )}
          </div>
        </>
        ) : !can('notifications:manage') ? (
          <div className="card p-6 text-sm text-slate-600">You need permission to manage notifications to view the delivery log.</div>
      ) : (
        <>
          {deliveriesQuery.isError && <ErrorBanner message={errorMessage(deliveriesQuery.error)} onRetry={() => deliveriesQuery.refetch()} />}
          <div className="card overflow-hidden">
            {deliveriesQuery.isLoading ? (
              <SkeletonRows rows={5} />
            ) : !deliveriesQuery.data || deliveriesQuery.data.items.length === 0 ? (
              <div className="p-4"><EmptyState icon={<Send className="h-5 w-5" />} title="No deliveries yet" description="When customers get queue updates they are listed here. In test mode messages are simulated instead of sent." /></div>
            ) : (
              <>
                <div className="table-wrap">
                  <table className="table !min-w-[820px]">
                    <thead><tr><th>Time</th><th>Event</th><th>Channel</th><th>Recipient</th><th>Subject</th><th>Status</th><th>Error</th></tr></thead>
                    <tbody>
                      {deliveriesQuery.data.items.map((d) => (
                        <tr key={d.id}>
                          <td className="whitespace-nowrap text-xs text-slate-500">{formatDateTime(d.createdAt)}</td>
                          <td className="font-medium text-ink">{d.eventKey.replace(/_/g, ' ').toLowerCase()}{d.tokenNumber ? ` · ${d.tokenNumber}` : ''}</td>
                          <td><span className="badge-slate">{d.channel}</span></td>
                          <td className="max-w-[180px] truncate">{d.recipient}</td>
                          <td className="max-w-[200px] truncate">{d.subject ?? '-'}</td>
                          <td><StatusPill status={d.status} /></td>
                          <td className="max-w-[180px] truncate text-xs text-rose-600">{d.error ?? ''}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pagination page={deliveriesQuery.data.page} totalPages={deliveriesQuery.data.totalPages} total={deliveriesQuery.data.total} onChange={setDelPage} />
              </>
            )}
          </div>
          <p className="mt-3 text-xs text-slate-500">Manage which events notify customers in <Link href="/dashboard/settings?tab=notifications" className="font-semibold text-brand-400 hover:underline">Settings → Notifications</Link>.</p>
        </>
      )}
    </DashboardShell>
  );
}
