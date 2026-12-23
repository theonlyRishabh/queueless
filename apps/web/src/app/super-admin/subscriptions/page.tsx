'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CreditCard, Search } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { formatDate } from '@/lib/format';
import type { PlatformPage, PlatformSubscription } from '@/lib/platform';
import { EmptyState, ErrorBanner, PageHeader, Pagination, SkeletonRows, StatusPill } from '@/components/ui';

const STATUSES = ['TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELED', 'EXPIRED'];

export default function SuperAdminSubscriptionsPage() {
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');

  const params = new URLSearchParams({ page: String(page), pageSize: '15' });
  if (search) params.set('search', search);
  if (status) params.set('status', status);

  const query = useQuery({
    queryKey: ['sa-subscriptions', page, search, status],
    queryFn: () => api<PlatformPage<PlatformSubscription>>(`/super-admin/subscriptions?${params.toString()}`),
  });
  const data = query.data;

  return (
    <div>
      <PageHeader title="Subscriptions" subtitle="Plan status for every organization." />

      <form className="mb-4 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); setPage(1); setSearch(searchInput.trim()); }}>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input w-64 pl-9" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Search organization..." />
        </div>
        <select className="select w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <button className="btn-secondary" type="submit">Apply</button>
      </form>

      {query.isError && <ErrorBanner message={errorMessage(query.error)} onRetry={() => query.refetch()} />}

      <div className="card overflow-hidden">
        {query.isLoading ? (
          <SkeletonRows rows={7} />
        ) : !data || data.items.length === 0 ? (
          <div className="p-4"><EmptyState icon={<CreditCard className="h-5 w-5" />} title="No subscriptions found" description="Organizations appear here once they have a plan assigned." /></div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="table !min-w-[920px]">
                <thead><tr><th>Organization</th><th>Plan</th><th>Status</th><th>Cycle</th><th>Period</th><th>Trial ends</th><th>Created</th></tr></thead>
                <tbody>
                  {data.items.map((s) => (
                    <tr key={s.id}>
                      <td className="font-semibold text-ink">{s.organizationName}</td>
                      <td><p className="font-medium text-ink">{s.planName}</p><p className="font-mono text-[11px] text-slate-400">{s.planCode}</p></td>
                      <td>
                        <StatusPill status={s.status} />
                        {s.cancelAtPeriodEnd && <span className="badge-amber ml-1">Cancels at end</span>}
                      </td>
                      <td className="text-xs">{s.billingCycle}</td>
                      <td className="whitespace-nowrap text-xs text-slate-500">{formatDate(s.currentPeriodStart)} - {formatDate(s.currentPeriodEnd)}</td>
                      <td className="whitespace-nowrap text-xs text-slate-500">{s.trialEndsAt ? formatDate(s.trialEndsAt) : '-'}</td>
                      <td className="whitespace-nowrap text-xs text-slate-500">{formatDate(s.createdAt)}</td>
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
