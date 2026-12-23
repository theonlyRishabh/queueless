'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileClock } from 'lucide-react';
import type { AuditLogDto, Paginated } from '@queueless/shared';
import { api, errorMessage } from '@/lib/api';
import { formatDateTime, titleCase } from '@/lib/format';
import { EmptyState, ErrorBanner, PageHeader, Pagination, SkeletonRows } from '@/components/ui';

export default function SuperAdminAuditLogsPage() {
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [action, setAction] = useState('');

  const params = new URLSearchParams({ page: String(page), pageSize: '30' });
  if (search) params.set('search', search);
  if (action.trim()) params.set('action', action.trim());

  const query = useQuery({
    queryKey: ['sa-audit', page, search, action],
    queryFn: () => api<Paginated<AuditLogDto>>(`/super-admin/audit-logs?${params.toString()}`),
  });
  const data = query.data;

  return (
    <div>
      <PageHeader title="Audit logs" subtitle="Immutable trail of platform and organization events." />

      <form className="mb-4 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); setPage(1); setSearch(searchInput.trim()); }}>
        <input className="input w-64" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Search actor, action, entity..." />
        <input className="input w-52" value={action} onChange={(e) => setAction(e.target.value)} placeholder="Action prefix e.g. auth." />
        <button className="btn-secondary" type="submit">Apply</button>
        {(search || action) && <button type="button" className="btn-ghost" onClick={() => { setSearchInput(''); setSearch(''); setAction(''); setPage(1); }}>Clear</button>}
      </form>

      {query.isError && <ErrorBanner message={errorMessage(query.error)} onRetry={() => query.refetch()} />}

      <div className="card overflow-hidden">
        {query.isLoading ? (
          <SkeletonRows rows={8} />
        ) : !data || data.items.length === 0 ? (
          <div className="p-4"><EmptyState icon={<FileClock className="h-5 w-5" />} title="No audit events found" description="Try a different search." /></div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="table !min-w-[960px]">
                <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Organization</th><th>Entity</th><th>IP</th></tr></thead>
                <tbody>
                  {data.items.map((l) => (
                    <tr key={l.id}>
                      <td className="whitespace-nowrap text-xs text-slate-500">{formatDateTime(l.createdAt)}</td>
                      <td>
                        <p className="text-xs font-semibold text-ink">{l.actorName ?? titleCase(l.actorType)}</p>
                        <p className="text-[11px] text-slate-400">{l.actorType}</p>
                      </td>
                      <td><span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">{l.action}</span></td>
                      <td className="text-xs text-slate-600">{l.organizationName ?? <span className="text-slate-400">Platform</span>}</td>
                      <td className="text-xs text-slate-600">{l.entityType ? `${l.entityType}${l.entityId ? ` · ${l.entityId.slice(0, 8)}` : ''}` : '-'}</td>
                      <td className="font-mono text-xs text-slate-500">{l.ip ?? '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onChange={setPage} />
          </>
        )}
      </div>
    </div>
  );
}
