'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, Users } from 'lucide-react';
import type { BranchDto, CustomerDto, Paginated } from '@queueless/shared';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { DashboardShell } from '@/components/dashboard-shell';
import { EmptyState, ErrorBanner, PageHeader, Pagination, SkeletonRows } from '@/components/ui';

export default function CustomersPage() {
  const { activeOrgId } = useAuth();
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [branchId, setBranchId] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = setTimeout(() => { setDebounced(search.trim()); setPage(1); }, 350);
    return () => clearTimeout(t);
  }, [search]);

  const branchesQuery = useQuery({ queryKey: ['branches', activeOrgId], queryFn: () => api<BranchDto[]>('/branches') });
  const params = new URLSearchParams({ page: String(page), pageSize: '20' });
  if (debounced) params.set('search', debounced);
  if (branchId) params.set('branchId', branchId);
  const customersQuery = useQuery({
    queryKey: ['customers', activeOrgId, debounced, branchId, page],
    queryFn: () => api<Paginated<CustomerDto>>(`/customers?${params.toString()}`),
  });
  const data = customersQuery.data;

  return (
    <DashboardShell>
      <PageHeader title="Customers" subtitle="People who have joined your queues. Searchable by name, phone or email." />

      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-[220px] flex-1">
          <label className="label" htmlFor="cust-search">Search</label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input id="cust-search" className="input pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, phone or email" />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="cust-branch">Branch</label>
          <select id="cust-branch" className="select w-auto min-w-[170px]" value={branchId} onChange={(e) => { setBranchId(e.target.value); setPage(1); }}>
            <option value="">All branches</option>
            {(branchesQuery.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
      </div>

      {customersQuery.isError && <ErrorBanner message={errorMessage(customersQuery.error)} onRetry={() => customersQuery.refetch()} />}

      <div className="card overflow-hidden">
        {customersQuery.isLoading ? (
          <SkeletonRows rows={5} />
        ) : !data || data.items.length === 0 ? (
          <div className="p-4"><EmptyState icon={<Users className="h-5 w-5" />} title="No customers found" description={debounced ? 'Try a different search term.' : 'Customers appear here automatically when they join a queue or are added as walk-ins.'} /></div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Customer</th><th>Phone</th><th>Email</th><th>Visits</th><th>Last visit</th><th>First seen</th></tr></thead>
                <tbody>
                  {data.items.map((c) => (
                    <tr key={c.id}>
                      <td className="font-semibold text-ink">{c.name}</td>
                      <td className="whitespace-nowrap">{c.phone}</td>
                      <td>{c.email ?? <span className="text-slate-400">-</span>}</td>
                      <td><span className="badge-brand">{c.totalVisits}</span></td>
                      <td className="whitespace-nowrap">{c.lastVisitAt ? formatDate(c.lastVisitAt) : '-'}</td>
                      <td className="whitespace-nowrap">{formatDate(c.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onChange={setPage} />
          </>
        )}
      </div>
    </DashboardShell>
  );
}
