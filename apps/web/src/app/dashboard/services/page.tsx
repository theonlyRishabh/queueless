'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Copy, ExternalLink, Pencil, Plus, Ticket, Trash2 } from 'lucide-react';
import type { BranchDto, ServiceDto } from '@queueless/shared';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { copyText } from '@/lib/format';
import { DashboardShell } from '@/components/dashboard-shell';
import { EmptyState, ErrorBanner, Modal, PageHeader, SkeletonRows, StatusPill } from '@/components/ui';
import { useToast } from '@/components/toast';

interface ServiceForm {
  branchId: string;
  name: string;
  description: string;
  prefix: string;
  color: string;
  avgDurationMinutes: string;
  priorityEnabled: boolean;
  maxDailyTokens: string;
  isActive: boolean;
}

const emptyForm: ServiceForm = { branchId: '', name: '', description: '', prefix: 'Q', color: '#635BFF', avgDurationMinutes: '10', priorityEnabled: true, maxDailyTokens: '', isActive: true };

export default function ServicesPage() {
  const { activeOrgId, can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ServiceDto | null>(null);
  const [form, setForm] = useState<ServiceForm>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<ServiceDto | null>(null);

  const servicesQuery = useQuery({ queryKey: ['services', activeOrgId], queryFn: () => api<ServiceDto[]>('/services') });
  const branchesQuery = useQuery({ queryKey: ['branches', activeOrgId], queryFn: () => api<BranchDto[]>('/branches') });
  const services = servicesQuery.data ?? [];
  const branches = branchesQuery.data ?? [];
  const canManage = can('service:manage');

  function openCreate() {
    setEditing(null);
    setForm({ ...emptyForm, branchId: branches[0]?.id ?? '' });
    setErrors({}); setError(null); setModalOpen(true);
  }

  function openEdit(s: ServiceDto) {
    setEditing(s);
    setForm({
      branchId: s.branchId,
      name: s.name,
      description: s.description ?? '',
      prefix: s.prefix,
      color: s.color ?? '#635BFF',
      avgDurationMinutes: String(s.avgDurationMinutes),
      priorityEnabled: s.priorityEnabled,
      maxDailyTokens: s.maxDailyTokens ? String(s.maxDailyTokens) : '',
      isActive: s.isActive,
    });
    setErrors({}); setError(null); setModalOpen(true);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null); setErrors({});
    try {
      const body: Record<string, unknown> = {
        name: form.name.trim(),
        prefix: (form.prefix.trim() || 'Q').toUpperCase(),
        color: form.color,
        avgDurationMinutes: Number(form.avgDurationMinutes) || 10,
        priorityEnabled: form.priorityEnabled,
        maxDailyTokens: form.maxDailyTokens.trim() ? Number(form.maxDailyTokens) : null,
      };
      if (form.description.trim()) body.description = form.description.trim();
      if (editing) {
        body.isActive = form.isActive;
        await api(`/services/${editing.id}`, { method: 'PATCH', body });
      } else {
        body.branchId = form.branchId;
        await api('/services', { method: 'POST', body });
      }
      toast.success(editing ? 'Service updated.' : 'Service created with its live queue.');
      await qc.invalidateQueries({ queryKey: ['services'] });
      await qc.invalidateQueries({ queryKey: ['queues'] });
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
      await api(`/services/${deleting.id}`, { method: 'DELETE' });
      toast.success('Service deleted.');
      await qc.invalidateQueries({ queryKey: ['services'] });
      await qc.invalidateQueries({ queryKey: ['queues'] });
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
        title="Services"
        subtitle="Each active service has its own live queue, token prefix and join page."
        actions={canManage ? <button className="btn-primary" onClick={openCreate} disabled={branches.length === 0}><Plus className="h-4 w-4" /> New service</button> : undefined}
      />

      {!servicesQuery.isLoading && branches.length === 0 && (
        <div className="card mb-4 flex items-center justify-between gap-3 p-4 text-sm">
          <span className="text-slate-600">You need a branch before adding services.</span>
          <Link href="/dashboard/branches" className="btn-primary btn-sm">Create a branch</Link>
        </div>
      )}
      {(servicesQuery.isError || branchesQuery.isError) && <ErrorBanner message={errorMessage(servicesQuery.error ?? branchesQuery.error)} onRetry={() => { void servicesQuery.refetch(); void branchesQuery.refetch(); }} />}

      {servicesQuery.isLoading ? (
        <div className="card"><SkeletonRows rows={4} /></div>
      ) : services.length === 0 ? (
        <EmptyState icon={<Ticket className="h-5 w-5" />} title="No services yet" description="Add a service like General Consultation or Haircut to create its queue." action={canManage && branches.length > 0 ? <button className="btn-primary" onClick={openCreate}><Plus className="h-4 w-4" /> New service</button> : <Link href="/dashboard/branches" className="btn-primary">Create a branch</Link>} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {services.map((s) => (
            <div key={s.id} className="card flex flex-col p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold text-white" style={{ backgroundColor: s.color || '#635BFF' }}>{s.prefix}</span>
                  <div className="min-w-0">
                    <h3 className="truncate font-bold text-ink">{s.name}</h3>
                    <p className="truncate text-xs text-slate-500">{s.branchName}</p>
                  </div>
                </div>
                <StatusPill status={s.isActive ? s.queue.status : 'CLOSED'} />
              </div>
              {s.description && <p className="mt-3 line-clamp-2 text-sm text-slate-600">{s.description}</p>}
              <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
                <span className="badge-slate">~{s.avgDurationMinutes} min / customer</span>
                {s.priorityEnabled && <span className="badge-brand">Priority enabled</span>}
                {s.maxDailyTokens && <span className="badge-slate">Max {s.maxDailyTokens} / day</span>}
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <Link href={`/dashboard/queue/${s.queue.id}`} className="btn-primary btn-sm">Open console <ArrowUpRight className="h-3.5 w-3.5" /></Link>
                <button
                  className="btn-secondary btn-sm"
                  onClick={async () => {
                    const ok = await copyText(`${window.location.origin}/q/${s.queue.publicId}`);
                    if (ok) toast.success('Join link copied.'); else toast.error('Could not copy link.');
                  }}
                >
                  <Copy className="h-3.5 w-3.5" /> Join link
                </button>
                <a href={`/q/${s.queue.publicId}`} target="_blank" rel="noreferrer" className="btn-ghost btn-sm"><ExternalLink className="h-3.5 w-3.5" /> Preview</a>
                {canManage && (
                  <>
                    <button className="btn-ghost btn-sm" onClick={() => openEdit(s)}><Pencil className="h-3.5 w-3.5" /> Edit</button>
                    <button className="btn-ghost btn-sm text-rose-600 hover:bg-rose-50" onClick={() => setDeleting(s)}><Trash2 className="h-3.5 w-3.5" /> Delete</button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'New service'}
        size="lg"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button className="btn-primary" type="submit" form="service-form" disabled={busy}>{busy ? 'Saving...' : editing ? 'Save changes' : 'Create service'}</button>
          </>
        }
      >
        {error && <ErrorBanner message={error} />}
        <form id="service-form" onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="svc-branch">Branch</label>
              <select id="svc-branch" className="select" required value={form.branchId} disabled={Boolean(editing)} onChange={(e) => setForm({ ...form, branchId: e.target.value })}>
                <option value="" disabled>Select a branch</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name} · {b.city}</option>)}
              </select>
              {errors.branchId && <p className="mt-1 text-xs text-rose-600">{errors.branchId}</p>}
            </div>
            <div>
              <label className="label" htmlFor="svc-name">Service name</label>
              <input id="svc-name" required minLength={2} className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="General Consultation" />
              {errors.name && <p className="mt-1 text-xs text-rose-600">{errors.name}</p>}
            </div>
          </div>
          <div>
            <label className="label" htmlFor="svc-desc">Description (optional)</label>
            <textarea id="svc-desc" className="textarea" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Shown to customers on the join page." />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="svc-prefix">Token prefix</label>
              <input id="svc-prefix" className="input uppercase" maxLength={3} value={form.prefix} onChange={(e) => setForm({ ...form, prefix: e.target.value.toUpperCase() })} placeholder="A" />
              <p className="mt-1 text-xs text-slate-400">1-3 letters, e.g. A → A001</p>
              {errors.prefix && <p className="mt-1 text-xs text-rose-600">{errors.prefix}</p>}
            </div>
            <div>
              <label className="label" htmlFor="svc-duration">Avg minutes per customer</label>
              <input id="svc-duration" type="number" min={1} max={240} className="input" value={form.avgDurationMinutes} onChange={(e) => setForm({ ...form, avgDurationMinutes: e.target.value })} />
              {errors.avgDurationMinutes && <p className="mt-1 text-xs text-rose-600">{errors.avgDurationMinutes}</p>}
            </div>
            <div>
              <label className="label" htmlFor="svc-max">Max tokens / day (optional)</label>
              <input id="svc-max" type="number" min={1} max={5000} className="input" value={form.maxDailyTokens} onChange={(e) => setForm({ ...form, maxDailyTokens: e.target.value })} placeholder="Unlimited" />
              {errors.maxDailyTokens && <p className="mt-1 text-xs text-rose-600">{errors.maxDailyTokens}</p>}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <label className="flex items-center gap-2 text-sm">
              <span className="font-medium text-ink">Colour</span>
              <input type="color" className="h-9 w-14 cursor-pointer rounded-lg border border-slate-200 bg-white p-1" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} />
              <span className="font-mono text-xs text-slate-500">{form.color}</span>
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-600" checked={form.priorityEnabled} onChange={(e) => setForm({ ...form, priorityEnabled: e.target.checked })} />
              <span className="font-medium text-ink">Allow priority tokens</span>
            </label>
            {editing && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-600" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
                <span className="font-medium text-ink">Service is active</span>
              </label>
            )}
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        title="Delete service?"
        size="sm"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setDeleting(null)}>Cancel</button>
            <button className="btn-danger" disabled={busy} onClick={remove}>{busy ? 'Deleting...' : 'Delete service'}</button>
          </>
        }
      >
        <p className="text-sm text-slate-600">Deleting <span className="font-semibold text-ink">{deleting?.name}</span> archives its queue and removes it from the join page. Historical tokens are preserved.</p>
      </Modal>
    </DashboardShell>
  );
}
