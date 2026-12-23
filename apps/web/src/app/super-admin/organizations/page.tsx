'use client';

import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Building2, Pencil, RotateCcw, Search } from 'lucide-react';
import type { PlanDto } from '@queueless/shared';
import { api, errorMessage } from '@/lib/api';
import { formatCurrency, formatDate, formatDateTime } from '@/lib/format';
import type { PlatformOrg, PlatformPage } from '@/lib/platform';
import { EmptyState, ErrorBanner, Modal, PageHeader, Pagination, SkeletonRows, StatusPill } from '@/components/ui';
import { useToast } from '@/components/toast';

const SUB_STATUSES = ['TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELED', 'EXPIRED'];

export default function SuperAdminOrganizationsPage() {
  const toast = useToast();
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [planCode, setPlanCode] = useState('');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<PlatformOrg | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const plansQuery = useQuery({ queryKey: ['sa-plans'], queryFn: () => api<PlanDto[]>('/super-admin/plans') });

  const params = new URLSearchParams({ page: String(page), pageSize: '15' });
  if (search) params.set('search', search);
  if (status) params.set('status', status);
  if (planCode) params.set('planCode', planCode);

  const listQuery = useQuery({
    queryKey: ['sa-orgs', page, search, status, planCode],
    queryFn: () => api<PlatformPage<PlatformOrg>>(`/super-admin/organizations?${params.toString()}`),
  });
  const detailQuery = useQuery({
    queryKey: ['sa-org', detailId],
    queryFn: () => api<PlatformOrg>(`/super-admin/organizations/${detailId}`),
    enabled: !!detailId,
  });

  async function refresh(orgId?: string) {
    await qc.invalidateQueries({ queryKey: ['sa-orgs'] });
    await qc.invalidateQueries({ queryKey: ['sa-overview'] });
    if (orgId) await qc.invalidateQueries({ queryKey: ['sa-org', orgId] });
  }

  async function restore(org: PlatformOrg) {
    setBusy(org.id);
    try {
      await api(`/super-admin/organizations/${org.id}/restore`, { method: 'POST', body: {} });
      toast.success(`${org.name} restored.`);
      await refresh(org.id);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function suspend() {
    if (!suspendTarget) return;
    if (reason.trim().length < 3) return toast.error('Please give a short reason (3+ characters).');
    setBusy(suspendTarget.id);
    try {
      await api(`/super-admin/organizations/${suspendTarget.id}/suspend`, { method: 'POST', body: { reason: reason.trim() } });
      toast.success(`${suspendTarget.name} suspended.`);
      setSuspendTarget(null);
      setReason('');
      await refresh(suspendTarget.id);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const data = listQuery.data;

  return (
    <div>
      <PageHeader title="Organizations" subtitle="Every business workspace on the platform." />

      <form
        className="mb-4 flex flex-wrap items-center gap-2"
        onSubmit={(e) => { e.preventDefault(); setPage(1); setSearch(searchInput.trim()); }}
      >
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input w-64 pl-9" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Search name, slug, owner..." />
        </div>
        <select className="select w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="SUSPENDED">Suspended</option>
        </select>
        <select className="select w-auto" value={planCode} onChange={(e) => { setPlanCode(e.target.value); setPage(1); }}>
          <option value="">All plans</option>
          {(plansQuery.data ?? []).map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
        </select>
        <button className="btn-secondary" type="submit">Apply</button>
      </form>

      {listQuery.isError && <ErrorBanner message={errorMessage(listQuery.error)} onRetry={() => listQuery.refetch()} />}

      <div className="card overflow-hidden">
        {listQuery.isLoading ? (
          <SkeletonRows rows={7} />
        ) : !data || data.items.length === 0 ? (
          <div className="p-4"><EmptyState icon={<Building2 className="h-5 w-5" />} title="No organizations found" description="Try a different search or filter." /></div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="table !min-w-[980px]">
                <thead>
                  <tr><th>Organization</th><th>Owner</th><th>Plan</th><th>Status</th><th className="text-right">Branches</th><th className="text-right">Staff</th><th className="text-right">Tokens / mo</th><th>Joined</th><th /></tr>
                </thead>
                <tbody>
                  {data.items.map((org) => (
                    <tr key={org.id}>
                      <td>
                        <button className="text-left" onClick={() => setDetailId(org.id)}>
                          <p className="font-semibold text-ink hover:text-brand-600">{org.name}</p>
                          <p className="font-mono text-[11px] text-slate-400">{org.slug}{org.category ? ` · ${org.category}` : ''}</p>
                        </button>
                      </td>
                      <td><p className="text-xs font-medium text-ink">{org.ownerName ?? '-'}</p><p className="text-[11px] text-slate-400">{org.ownerEmail ?? ''}</p></td>
                      <td><p className="text-xs font-semibold text-ink">{org.planName ?? '-'}</p>{org.subscriptionStatus && <p className="text-[11px] text-slate-400">{org.subscriptionStatus}</p>}</td>
                      <td><StatusPill status={org.status} /></td>
                      <td className="text-right">{org.branches}</td>
                      <td className="text-right">{org.staff}</td>
                      <td className="text-right">{org.tokensThisMonth.toLocaleString('en-IN')}</td>
                      <td className="whitespace-nowrap text-xs text-slate-500">{formatDate(org.createdAt)}</td>
                      <td className="whitespace-nowrap text-right">
                        <button className="btn-ghost btn-sm" onClick={() => setDetailId(org.id)}><Pencil className="h-3.5 w-3.5" /> Manage</button>
                        {org.status === 'SUSPENDED' ? (
                          <button className="btn-secondary btn-sm ml-1" disabled={busy === org.id} onClick={() => restore(org)}><RotateCcw className="h-3.5 w-3.5" /> Restore</button>
                        ) : (
                          <button className="btn-danger btn-sm ml-1" onClick={() => { setSuspendTarget(org); setReason(''); }}><Ban className="h-3.5 w-3.5" /> Suspend</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onChange={setPage} />
          </>
        )}
      </div>

      <OrgDetailModal
        org={detailQuery.data}
        loading={detailQuery.isLoading}
        error={detailQuery.isError ? errorMessage(detailQuery.error) : null}
        plans={plansQuery.data ?? []}
        onClose={() => setDetailId(null)}
        onSaved={async (id) => { toast.success('Organization updated.'); await refresh(id); }}
        onError={(m) => toast.error(m)}
      />

      <Modal
        open={!!suspendTarget}
        onClose={() => setSuspendTarget(null)}
        title={suspendTarget ? `Suspend ${suspendTarget.name}?` : 'Suspend organization'}
        size="sm"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setSuspendTarget(null)}>Cancel</button>
            <button className="btn-danger" disabled={!!busy} onClick={suspend}>{busy ? 'Suspending...' : 'Suspend organization'}</button>
          </>
        }
      >
        <p className="mb-3 text-sm text-slate-600">Staff and customers will immediately lose access to this workspace. The owner can be restored later without losing data.</p>
        <label className="label">Reason (logged in audit trail)</label>
        <textarea className="textarea" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Payment abuse reported by gateway" maxLength={300} />
      </Modal>
    </div>
  );
}

function OrgDetailModal({
  org,
  loading,
  error,
  plans,
  onClose,
  onSaved,
  onError,
}: {
  org: PlatformOrg | undefined;
  loading: boolean;
  error: string | null;
  plans: PlanDto[];
  onClose: () => void;
  onSaved: (id: string) => void | Promise<void>;
  onError: (m: string) => void;
}) {
  const [name, setName] = useState('');
  const [selectedPlan, setSelectedPlan] = useState('');
  const [subStatus, setSubStatus] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (org) {
      setName(org.name);
      setSelectedPlan(org.planCode ?? '');
      setSubStatus(org.subscriptionStatus ?? '');
    }
  }, [org]);

  async function save() {
    if (!org) return;
    setBusy(true);
    try {
      const body: Record<string, unknown> = {};
      if (name.trim() && name.trim() !== org.name) body.name = name.trim();
      if (selectedPlan && selectedPlan !== (org.planCode ?? '')) body.planCode = selectedPlan;
      if (subStatus && subStatus !== (org.subscriptionStatus ?? '')) body.planStatus = subStatus;
      if (Object.keys(body).length === 0) return onClose();
      await api(`/super-admin/organizations/${org.id}`, { method: 'PATCH', body });
      await onSaved(org.id);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={!!org || loading}
      onClose={onClose}
      title={org ? org.name : 'Organization'}
      size="lg"
      footer={org ? <><button className="btn-secondary" onClick={onClose}>Close</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving...' : 'Save changes'}</button></> : undefined}
    >
      {error && <ErrorBanner message={error} />}
      {loading && !org ? (
        <SkeletonRows rows={5} />
      ) : org ? (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['Status', org.status],
              ['Branches', String(org.branches)],
              ['Staff', String(org.staff)],
              ['Counters', String(org.counters)],
              ['Tokens total', org.tokensTotal.toLocaleString('en-IN')],
              ['Tokens this month', org.tokensThisMonth.toLocaleString('en-IN')],
              ['MRR', formatCurrency(org.mrrInPaise)],
              ['Joined', formatDate(org.createdAt)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl bg-slate-50 p-3">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{label}</p>
                <p className="mt-0.5 truncate text-sm font-bold text-ink">{value}</p>
              </div>
            ))}
          </div>

          <div className="grid gap-3 text-sm sm:grid-cols-2">
            <div><p className="text-xs text-slate-500">Slug</p><p className="font-mono text-xs font-semibold text-ink">{org.slug}</p></div>
            <div><p className="text-xs text-slate-500">Owner</p><p className="font-medium text-ink">{org.ownerName ?? '-'} {org.ownerEmail ? `<${org.ownerEmail}>` : ''}</p></div>
            <div><p className="text-xs text-slate-500">Location</p><p className="font-medium text-ink">{[org.city, org.country].filter(Boolean).join(', ') || '-'}</p></div>
            <div><p className="text-xs text-slate-500">Created</p><p className="font-medium text-ink">{formatDateTime(org.createdAt)}</p></div>
          </div>

          <div className="rounded-xl border border-slate-200 p-4">
            <p className="mb-3 text-sm font-bold text-ink">Administrative overrides</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <div><label className="label">Name</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></div>
              <div>
                <label className="label">Plan</label>
                <select className="select" value={selectedPlan} onChange={(e) => setSelectedPlan(e.target.value)}>
                  <option value="">Not set</option>
                  {plans.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Subscription status</label>
                <select className="select" value={subStatus} onChange={(e) => setSubStatus(e.target.value)}>
                  <option value="">Current</option>
                  {SUB_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
            </div>
            <p className="mt-2 text-xs text-slate-500">Changes here are logged to the platform audit trail and take effect immediately.</p>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
