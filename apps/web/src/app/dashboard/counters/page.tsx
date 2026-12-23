'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MonitorPlay, Pencil, Plus, Trash2 } from 'lucide-react';
import type { BranchDto, CounterDto, ServiceDto, StaffMemberDto } from '@queueless/shared';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { DashboardShell } from '@/components/dashboard-shell';
import { EmptyState, ErrorBanner, Modal, PageHeader, SkeletonRows } from '@/components/ui';
import { useToast } from '@/components/toast';

interface CounterForm {
  branchId: string;
  name: string;
  description: string;
  serviceIds: string[];
  staffIds: string[];
  isActive: boolean;
}

const emptyForm: CounterForm = { branchId: '', name: '', description: '', serviceIds: [], staffIds: [], isActive: true };

export default function CountersPage() {
  const { activeOrgId, can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CounterDto | null>(null);
  const [form, setForm] = useState<CounterForm>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<CounterDto | null>(null);

  const countersQuery = useQuery({ queryKey: ['counters', activeOrgId], queryFn: () => api<CounterDto[]>('/counters') });
  const branchesQuery = useQuery({ queryKey: ['branches', activeOrgId], queryFn: () => api<BranchDto[]>('/branches') });
  const servicesQuery = useQuery({ queryKey: ['services', activeOrgId], queryFn: () => api<ServiceDto[]>('/services') });
  const staffQuery = useQuery({ queryKey: ['staff', activeOrgId], queryFn: () => api<StaffMemberDto[]>('/staff') });

  const counters = countersQuery.data ?? [];
  const branches = branchesQuery.data ?? [];
  const services = servicesQuery.data ?? [];
  const staff = staffQuery.data ?? [];
  const canManage = can('counter:manage');

  const branchServices = services.filter((s) => s.branchId === form.branchId);
  const branchStaff = staff.filter((s) => s.branchIds.includes(form.branchId) && s.status !== 'INVITED');

  function openCreate() {
    setEditing(null);
    setForm({ ...emptyForm, branchId: branches[0]?.id ?? '' });
    setErrors({}); setError(null); setModalOpen(true);
  }

  function openEdit(c: CounterDto) {
    setEditing(c);
    setForm({ branchId: c.branchId, name: c.name, description: c.description ?? '', serviceIds: c.serviceIds, staffIds: c.staffIds, isActive: c.isActive });
    setErrors({}); setError(null); setModalOpen(true);
  }

  function toggle(list: string[], id: string, key: 'serviceIds' | 'staffIds') {
    setForm((f) => ({ ...f, [key]: list.includes(id) ? list.filter((x) => x !== id) : [...list, id] }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null); setErrors({});
    try {
      const body: Record<string, unknown> = { name: form.name.trim(), serviceIds: form.serviceIds, staffIds: form.staffIds };
      if (form.description.trim()) body.description = form.description.trim();
      if (editing) {
        body.isActive = form.isActive;
        await api(`/counters/${editing.id}`, { method: 'PATCH', body });
      } else {
        body.branchId = form.branchId;
        await api('/counters', { method: 'POST', body });
      }
      toast.success(editing ? 'Counter updated.' : 'Counter created.');
      await qc.invalidateQueries({ queryKey: ['counters'] });
      await qc.invalidateQueries({ queryKey: ['queues'] });
      await qc.invalidateQueries({ queryKey: ['staff'] });
      setModalOpen(false);
    } catch (err) {
      setError(errorMessage(err)); setErrors(fieldErrors(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      await api(`/counters/${deleting.id}`, { method: 'DELETE' });
      toast.success('Counter deleted.');
      await qc.invalidateQueries({ queryKey: ['counters'] });
      setDeleting(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <DashboardShell>
      <PageHeader
        title="Counters"
        subtitle="Desks or rooms where tokens are called. Assign services and staff to each counter."
        actions={canManage ? <button className="btn-primary" onClick={openCreate} disabled={branches.length === 0}><Plus className="h-4 w-4" /> New counter</button> : undefined}
      />

      {!countersQuery.isLoading && branches.length === 0 && (
        <div className="card mb-4 flex items-center justify-between gap-3 p-4 text-sm"><span className="text-slate-600">Create a branch before adding counters.</span><Link href="/dashboard/branches" className="btn-primary btn-sm">Create a branch</Link></div>
      )}
      {(countersQuery.isError || branchesQuery.isError) && <ErrorBanner message={errorMessage(countersQuery.error ?? branchesQuery.error)} onRetry={() => { void countersQuery.refetch(); void branchesQuery.refetch(); }} />}

      {countersQuery.isLoading ? (
        <div className="card"><SkeletonRows rows={4} /></div>
      ) : counters.length === 0 ? (
        <EmptyState icon={<MonitorPlay className="h-5 w-5" />} title="No counters yet" description="Add counters like Room 1 or Desk A so the console and TV displays can route customers." action={canManage && branches.length > 0 ? <button className="btn-primary" onClick={openCreate}><Plus className="h-4 w-4" /> New counter</button> : undefined} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {counters.map((c) => (
            <div key={c.id} className="card flex flex-col p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600"><MonitorPlay className="h-5 w-5" /></span>
                  <div>
                    <h3 className="font-bold text-ink">{c.name}</h3>
                    <p className="text-xs text-slate-500">{c.branchName}</p>
                  </div>
                </div>
                <span className={c.isActive ? 'badge-green' : 'badge-slate'}>{c.isActive ? 'Active' : 'Inactive'}</span>
              </div>
              {c.description && <p className="mt-3 text-sm text-slate-600">{c.description}</p>}
              <div className="mt-3 space-y-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5"><span className="text-slate-400">Services:</span>{c.services.length === 0 ? <span className="text-slate-400">All / none assigned</span> : c.services.map((s) => <span key={s.id} className="badge-slate">{s.name}</span>)}</div>
                <div className="flex flex-wrap items-center gap-1.5"><span className="text-slate-400">Staff:</span>{c.staff.length === 0 ? <span className="text-slate-400">Unassigned</span> : c.staff.map((s) => <span key={s.membershipId} className="badge-brand">{s.name}</span>)}</div>
              </div>
              {canManage && (
                <div className="mt-4 flex gap-1.5">
                  <button className="btn-secondary btn-sm" onClick={() => openEdit(c)}><Pencil className="h-3.5 w-3.5" /> Edit</button>
                  <button className="btn-ghost btn-sm text-rose-600 hover:bg-rose-50" onClick={() => setDeleting(c)}><Trash2 className="h-3.5 w-3.5" /> Delete</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'New counter'}
        size="lg"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button className="btn-primary" type="submit" form="counter-form" disabled={busy}>{busy ? 'Saving...' : editing ? 'Save changes' : 'Create counter'}</button>
          </>
        }
      >
        {error && <ErrorBanner message={error} />}
        <form id="counter-form" onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="ctr-branch">Branch</label>
              <select id="ctr-branch" className="select" required value={form.branchId} disabled={Boolean(editing)} onChange={(e) => setForm({ ...form, branchId: e.target.value, serviceIds: [], staffIds: [] })}>
                <option value="" disabled>Select a branch</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              {errors.branchId && <p className="mt-1 text-xs text-rose-600">{errors.branchId}</p>}
            </div>
            <div>
              <label className="label" htmlFor="ctr-name">Counter name</label>
              <input id="ctr-name" required className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Room 1 / Desk A" />
              {errors.name && <p className="mt-1 text-xs text-rose-600">{errors.name}</p>}
            </div>
          </div>
          <div>
            <label className="label" htmlFor="ctr-desc">Description (optional)</label>
            <input id="ctr-desc" className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Second floor, left wing" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="label">Services handled here</p>
              <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 p-3">
                {branchServices.length === 0 ? <p className="text-xs text-slate-400">No services in this branch yet.</p> : branchServices.map((s) => (
                  <label key={s.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-600" checked={form.serviceIds.includes(s.id)} onChange={() => toggle(form.serviceIds, s.id, 'serviceIds')} />
                    <span>{s.name}</span>
                  </label>
                ))}
              </div>
            </div>
            <div>
              <p className="label">Staff stationed here</p>
              <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 p-3">
                {branchStaff.length === 0 ? <p className="text-xs text-slate-400">No active staff assigned to this branch yet.</p> : branchStaff.map((s) => (
                  <label key={s.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-600" checked={form.staffIds.includes(s.id)} onChange={() => toggle(form.staffIds, s.id, 'staffIds')} />
                    <span>{s.name} <span className="text-xs text-slate-400">({s.role.replace('_', ' ').toLowerCase()})</span></span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          {editing && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-600" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
              <span className="font-medium text-ink">Counter is active</span>
            </label>
          )}
        </form>
      </Modal>

      <Modal
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        title="Delete counter?"
        size="sm"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setDeleting(null)}>Cancel</button>
            <button className="btn-danger" disabled={busy} onClick={remove}>{busy ? 'Deleting...' : 'Delete counter'}</button>
          </>
        }
      >
        <p className="text-sm text-slate-600">Delete <span className="font-semibold text-ink">{deleting?.name}</span>? Tokens currently assigned to it will keep their history but new calls will not use this counter.</p>
      </Modal>
    </DashboardShell>
  );
}
