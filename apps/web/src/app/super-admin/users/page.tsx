'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, ShieldCheck, Users } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { formatDate, formatDateTime, titleCase } from '@/lib/format';
import type { PlatformPage, PlatformUser } from '@/lib/platform';
import { EmptyState, ErrorBanner, PageHeader, Pagination, SkeletonRows } from '@/components/ui';

const ROLES = ['OWNER', 'BRANCH_MANAGER', 'RECEPTIONIST', 'SERVICE_STAFF', 'SUPER_ADMIN', 'CUSTOMER'];

export default function SuperAdminUsersPage() {
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');

  const params = new URLSearchParams({ page: String(page), pageSize: '15' });
  if (search) params.set('search', search);
  if (role) params.set('role', role);

  const usersQuery = useQuery({
    queryKey: ['sa-users', page, search, role],
    queryFn: () => api<PlatformPage<PlatformUser>>(`/super-admin/users?${params.toString()}`),
  });
  const data = usersQuery.data;

  return (
    <div>
      <PageHeader title="Users" subtitle="Every account on QueueLess - business owners, staff, customers and admins." />

      <form className="mb-4 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); setPage(1); setSearch(searchInput.trim()); }}>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input w-64 pl-9" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Search name, email or phone..." />
        </div>
        <select className="select w-auto" value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }}>
          <option value="">All roles</option>
          {ROLES.map((r) => <option key={r} value={r}>{titleCase(r)}</option>)}
        </select>
        <button className="btn-secondary" type="submit">Apply</button>
      </form>

      {usersQuery.isError && <ErrorBanner message={errorMessage(usersQuery.error)} onRetry={() => usersQuery.refetch()} />}

      <div className="card overflow-hidden">
        {usersQuery.isLoading ? (
          <SkeletonRows rows={7} />
        ) : !data || data.items.length === 0 ? (
          <div className="p-4"><EmptyState icon={<Users className="h-5 w-5" />} title="No users found" description="Try a different search or role." /></div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="table !min-w-[900px]">
                <thead><tr><th>User</th><th>Contact</th><th>Memberships</th><th>Verified</th><th>Last login</th><th>Joined</th></tr></thead>
                <tbody>
                  {data.items.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <div className="flex items-center gap-3">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-bold text-brand-300">{u.name.slice(0, 1).toUpperCase()}</span>
                          <div>
                            <p className="font-semibold text-ink">{u.name} {u.isPlatformAdmin && <span className="badge-brand ml-1"><ShieldCheck className="mr-0.5 inline h-3 w-3" />Admin</span>}</p>
                            <p className="text-xs text-slate-500">{u.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="text-xs text-slate-600">{u.phone ?? '-'}</td>
                      <td>
                        {u.memberships.length === 0 ? (
                          <span className="text-xs text-slate-400">None</span>
                        ) : (
                          <div className="space-y-0.5">
                            {u.memberships.slice(0, 3).map((m, i) => (
                              <p key={`${m.organizationId}-${i}`} className="text-xs"><span className="font-medium text-ink">{m.organizationName}</span> <span className="text-slate-400">· {titleCase(m.role)} · {titleCase(m.status)}</span></p>
                            ))}
                            {u.memberships.length > 3 && <p className="text-[11px] text-slate-400">+{u.memberships.length - 3} more</p>}
                          </div>
                        )}
                      </td>
                      <td><span className={`badge ${u.emailVerified ? 'badge-green' : 'badge-slate'}`}>{u.emailVerified ? 'Verified' : 'Unverified'}</span></td>
                      <td className="whitespace-nowrap text-xs text-slate-500" title={u.lastLoginAt ? formatDateTime(u.lastLoginAt) : ''}>{u.lastLoginAt ? formatDate(u.lastLoginAt) : '-'}</td>
                      <td className="whitespace-nowrap text-xs text-slate-500">{formatDate(u.createdAt)}</td>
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
