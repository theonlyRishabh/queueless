'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Clock, Copy, ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react';
import type { BranchDto, OperatingHourDto } from '@queueless/shared';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { copyText } from '@/lib/format';
import { DashboardShell } from '@/components/dashboard-shell';
import { EmptyState, ErrorBanner, Modal, PageHeader, SkeletonRows } from '@/components/ui';
import { useToast } from '@/components/toast';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DISPLAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const TIMEZONES = ['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'America/New_York', 'UTC'];

function defaultHours(): OperatingHourDto[] {
  return [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, openTime: '09:00', closeTime: '18:00', isClosed: d === 0 }));
}

interface BranchForm {
  name: string;
  code: string;
  addressLine: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  phone: string;
  email: string;
  timezone: string;
  isActive: boolean;
  operatingHours: OperatingHourDto[];
}

const emptyForm: BranchForm = { name: '', code: '', addressLine: '', city: '', state: '', country: 'India', postalCode: '', phone: '', email: '', timezone: 'Asia/Kolkata', isActive: true, operatingHours: defaultHours() };

export default function BranchesPage() {
  const { activeOrgId, can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BranchDto | null>(null);
  const [form, setForm] = useState<BranchForm>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<BranchDto | null>(null);

  const branchesQuery = useQuery({
    queryKey: ['branches', activeOrgId],
    queryFn: () => api<BranchDto[]>('/branches'),
  });
  const branches = branchesQuery.data ?? [];
  const canManage = can('branch:manage');

  function openCreate() {
    setEditing(null);
    setForm({ ...emptyForm, operatingHours: defaultHours() });
    setErrors({});
    setError(null);
    setModalOpen(true);
  }

  function openEdit(b: BranchDto) {
    setEditing(b);
    const hours = defaultHours().map((h) => b.operatingHours.find((x) => x.dayOfWeek === h.dayOfWeek) ?? h);
    setForm({
      name: b.name,
      code: b.code ?? '',
      addressLine: b.addressLine,
      city: b.city,
      state: b.state,
      country: b.country,
      postalCode: b.postalCode ?? '',
      phone: b.phone ?? '',
      email: b.email ?? '',
      timezone: b.timezone,
      isActive: b.isActive,
      operatingHours: hours,
    });
    setErrors({});
    setError(null);
    setModalOpen(true);
  }

  function updateHour(day: number, patch: Partial<OperatingHourDto>) {
    setForm((f) => ({ ...f, operatingHours: f.operatingHours.map((h) => (h.dayOfWeek === day ? { ...h, ...patch } : h)) }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setErrors({});
    try {
      const body: Record<string, unknown> = {
        name: form.name.trim(),
        addressLine: form.addressLine.trim(),
        city: form.city.trim(),
        state: form.state.trim(),
        country: form.country.trim() || 'India',
        timezone: form.timezone,
        operatingHours: form.operatingHours,
      };
      if (form.code.trim()) body.code = form.code.trim();
      if (form.postalCode.trim()) body.postalCode = form.postalCode.trim();
      if (form.phone.trim()) body.phone = form.phone.trim();
      if (form.email.trim()) body.email = form.email.trim();
      if (editing) body.isActive = form.isActive;
      if (editing) await api(`/branches/${editing.id}`, { method: 'PATCH', body });
      else await api('/branches', { method: 'POST', body });
      toast.success(editing ? 'Branch updated.' : 'Branch created.');
      await qc.invalidateQueries({ queryKey: ['branches'] });
      setModalOpen(false);
    } catch (err) {
      setError(errorMessage(err));
      setErrors(fieldErrors(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      await api(`/branches/${deleting.id}`, { method: 'DELETE' });
      toast.success('Branch deleted.');
      await qc.invalidateQueries({ queryKey: ['branches'] });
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
        title="Branches"
        subtitle="Locations where customers can join your queues. Each branch gets its own QR join page."
        actions={canManage ? <button className="btn-primary" onClick={openCreate}><Plus className="h-4 w-4" /> New branch</button> : undefined}
      />

      {branchesQuery.isError && <ErrorBanner message={errorMessage(branchesQuery.error)} onRetry={() => branchesQuery.refetch()} />}

      {branchesQuery.isLoading ? (
        <div className="card"><SkeletonRows rows={4} /></div>
      ) : branches.length === 0 ? (
        <EmptyState icon={<Building2 className="h-5 w-5" />} title="No branches yet" description="Create your first branch to start accepting customers." action={canManage ? <button className="btn-primary" onClick={openCreate}><Plus className="h-4 w-4" /> New branch</button> : undefined} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {branches.map((b) => {
            const joinUrl = typeof window !== 'undefined' ? `${window.location.origin}/join/${b.publicId}` : '';
            const today = new Date().getDay();
            const todayHours = b.operatingHours.find((h) => h.dayOfWeek === today);
            return (
              <div key={b.id} className="card p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-bold text-ink">{b.name}</h3>
                      {b.code && <span className="badge-slate">{b.code}</span>}
                      <span className={b.isActive ? 'badge-green' : 'badge-slate'}>{b.isActive ? 'Active' : 'Inactive'}</span>
                    </div>
                    <p className="mt-1 text-sm text-slate-600">{b.addressLine}, {b.city}, {b.state} {b.postalCode ?? ''}, {b.country}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {b.phone ?? 'No phone'} · {b.email ?? 'No email'} · {b.timezone}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-1.5 text-xs text-slate-500">
                  <Clock className="h-3.5 w-3.5" /> Today: {todayHours ? (todayHours.isClosed ? 'Closed' : `${todayHours.openTime} - ${todayHours.closeTime}`) : 'Not set'}
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    className="btn-secondary btn-sm"
                    onClick={async () => {
                      const ok = await copyText(joinUrl);
                      if (ok) toast.success('Join page link copied.'); else toast.error('Could not copy link.');
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy join link
                  </button>
                  <a href={`/join/${b.publicId}`} target="_blank" rel="noreferrer" className="btn-secondary btn-sm"><ExternalLink className="h-3.5 w-3.5" /> Open join page</a>
                  {canManage && (
                    <>
                      <button className="btn-ghost btn-sm" onClick={() => openEdit(b)}><Pencil className="h-3.5 w-3.5" /> Edit</button>
                      <button className="btn-ghost btn-sm text-rose-600 hover:bg-rose-50" onClick={() => setDeleting(b)}><Trash2 className="h-3.5 w-3.5" /> Delete</button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'New branch'}
        description="Customers will use this branch's join page to pick a service and get a token."
        size="lg"
        footer={
          <>
            <button className="btn-secondary" type="button" onClick={() => setModalOpen(false)}>Cancel</button>
            <button className="btn-primary" type="submit" form="branch-form" disabled={busy}>{busy ? 'Saving...' : editing ? 'Save changes' : 'Create branch'}</button>
          </>
        }
      >
        {error && <ErrorBanner message={error} />}
        <form id="branch-form" onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
            <div><label className="label" htmlFor="br-name">Branch name</label><input id="br-name" required minLength={2} className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Sonipat Main" />{errors.name && <p className="mt-1 text-xs text-rose-600">{errors.name}</p>}</div>
            <div><label className="label" htmlFor="br-code">Code</label><input id="br-code" className="input" maxLength={12} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="SNP" /></div>
          </div>
          <div><label className="label" htmlFor="br-address">Address line</label><input id="br-address" required minLength={3} className="input" value={form.addressLine} onChange={(e) => setForm({ ...form, addressLine: e.target.value })} placeholder="12, Model Town" />{errors.addressLine && <p className="mt-1 text-xs text-rose-600">{errors.addressLine}</p>}</div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div><label className="label" htmlFor="br-city">City</label><input id="br-city" required className="input" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />{errors.city && <p className="mt-1 text-xs text-rose-600">{errors.city}</p>}</div>
            <div><label className="label" htmlFor="br-state">State</label><input id="br-state" required className="input" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} />{errors.state && <p className="mt-1 text-xs text-rose-600">{errors.state}</p>}</div>
            <div><label className="label" htmlFor="br-pin">Postal code</label><input id="br-pin" className="input" value={form.postalCode} onChange={(e) => setForm({ ...form, postalCode: e.target.value })} /></div>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div><label className="label" htmlFor="br-phone">Phone</label><input id="br-phone" className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+91 98765 43210" />{errors.phone && <p className="mt-1 text-xs text-rose-600">{errors.phone}</p>}</div>
            <div><label className="label" htmlFor="br-email">Email</label><input id="br-email" type="email" className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="sonipat@clinic.in" />{errors.email && <p className="mt-1 text-xs text-rose-600">{errors.email}</p>}</div>
            <div>
              <label className="label" htmlFor="br-tz">Timezone</label>
              <select id="br-tz" className="select" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })}>
                {TIMEZONES.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
              </select>
            </div>
          </div>
          <div>
            <p className="label">Operating hours</p>
            <div className="space-y-2 rounded-xl border border-slate-200 p-3">
              {DISPLAY_ORDER.map((day) => {
                const h = form.operatingHours.find((x) => x.dayOfWeek === day)!;
                return (
                  <div key={day} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="w-24 font-medium text-slate-600">{DAYS[day]}</span>
                    <input type="time" aria-label={`${DAYS[day]} opening time`} className="input w-[120px] px-2 py-1.5" value={h.openTime} disabled={h.isClosed} onChange={(e) => updateHour(day, { openTime: e.target.value })} />
                    <span className="text-slate-400">to</span>
                    <input type="time" aria-label={`${DAYS[day]} closing time`} className="input w-[120px] px-2 py-1.5" value={h.closeTime} disabled={h.isClosed} onChange={(e) => updateHour(day, { closeTime: e.target.value })} />
                    <label className="ml-auto inline-flex items-center gap-1.5 text-xs text-slate-500">
                      <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-600" checked={h.isClosed} onChange={(e) => updateHour(day, { isClosed: e.target.checked })} /> Closed
                    </label>
                  </div>
                );
              })}
            </div>
          </div>
          {editing && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-600" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
              <span className="font-medium text-ink">Branch is active (accepting customers)</span>
            </label>
          )}
        </form>
      </Modal>

      <Modal
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        title="Delete branch?"
        size="sm"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setDeleting(null)}>Cancel</button>
            <button className="btn-danger" disabled={busy} onClick={remove}>{busy ? 'Deleting...' : 'Delete branch'}</button>
          </>
        }
      >
        <p className="text-sm text-slate-600">This will archive <span className="font-semibold text-ink">{deleting?.name}</span> and its services and queues will stop accepting customers. Existing tokens and history are retained. Branches with active queues may need to be closed first.</p>
      </Modal>
    </DashboardShell>
  );
}
