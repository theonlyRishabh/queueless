'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Mail, Pencil, Plus, Send, Trash2, UserCog } from 'lucide-react';
import type { BranchDto, CounterDto, StaffMemberDto } from '@queueless/shared';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { APP_URL } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { copyText, formatDate } from '@/lib/format';
import { DashboardShell } from '@/components/dashboard-shell';
import { EmptyState, ErrorBanner, Modal, PageHeader, SkeletonRows, StatusPill } from '@/components/ui';
import { useToast } from '@/components/toast';

const ROLES = [
  { value: 'BRANCH_MANAGER', label: 'Branch manager' },
  { value: 'RECEPTIONIST', label: 'Receptionist' },
  { value: 'SERVICE_STAFF', label: 'Service staff' },
];

interface StaffForm {
  name: string;
  email: string;
  phone: string;
  role: string;
  title: string;
  status: 'ACTIVE' | 'SUSPENDED';
  branchIds: string[];
  counterIds: string[];
}

const emptyForm: StaffForm = { name: '', email: '', phone: '', role: 'RECEPTIONIST', title: '', status: 'ACTIVE', branchIds: [], counterIds: [] };

export default function StaffPage() {
  const { activeOrgId, can, user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StaffMemberDto | null>(null);
  const [form, setForm] = useState<StaffForm>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<StaffMemberDto | null>(null);
  const [inviteLink, setInviteLink] = useState<string | null>(null);

  const staffQuery = useQuery({ queryKey: ['staff', activeOrgId], queryFn: () => api<StaffMemberDto[]>('/staff') });
  const branchesQuery = useQuery({ queryKey: ['branches', activeOrgId], queryFn: () => api<BranchDto[]>('/branches') });
  const countersQuery = useQuery({ queryKey: ['counters', activeOrgId], queryFn: () => api<CounterDto[]>('/counters') });
  const staff = staffQuery.data ?? [];
  const branches = branchesQuery.data ?? [];
  const counters = countersQuery.data ?? [];
  const canManage = can('staff:manage');
  const branchName = (id: string) => branches.find((b) => b.id === id)?.name ?? 'Unknown branch';
  const counterName = (id: string) => counters.find((c) => c.id === id)?.name ?? 'Unknown counter';

  function openInvite() {
    setEditing(null);
    setForm({ ...emptyForm, branchIds: branches[0] ? [branches[0].id] : [] });
    setErrors({}); setError(null); setModalOpen(true);
  }

  function openEdit(s: StaffMemberDto) {
    setEditing(s);
    setForm({ name: s.name, email: s.email, phone: s.phone ?? '', role: s.role, title: s.title ?? '', status: s.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE', branchIds: s.branchIds, counterIds: s.counterIds });
    setErrors({}); setError(null); setModalOpen(true);
  }

  function toggle(key: 'branchIds' | 'counterIds', id: string) {
    setForm((f) => {
      const next = f[key].includes(id) ? f[key].filter((x) => x !== id) : [...f[key], id];
      const patch: Partial<StaffForm> = { [key]: next };
      if (key === 'branchIds') patch.counterIds = f.counterIds.filter((cid) => counters.find((c) => c.id === cid && next.includes(c.branchId)));
      return { ...f, ...patch };
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null); setErrors({});
    try {
      if (editing) {
        const body: Record<string, unknown> = { name: form.name.trim(), role: form.role, branchIds: form.branchIds, counterIds: form.counterIds, status: form.status };
        if (form.phone.trim()) body.phone = form.phone.trim();
        if (form.title.trim()) body.title = form.title.trim();
        await api(`/staff/${editing.id}`, { method: 'PATCH', body });
        toast.success('Staff member updated.');
      } else {
        const body: Record<string, unknown> = { name: form.name.trim(), email: form.email.trim(), role: form.role, branchIds: form.branchIds, counterIds: form.counterIds };
        if (form.phone.trim()) body.phone = form.phone.trim();
        if (form.title.trim()) body.title = form.title.trim();
        const res = await api<{ member: StaffMemberDto; devInviteToken?: string }>('/staff', { method: 'POST', body });
        toast.success(`Invitation sent to ${res.member.email}.`);
        if (res.devInviteToken) setInviteLink(`${APP_URL}/invite/${res.devInviteToken}`);
      }
      await qc.invalidateQueries({ queryKey: ['staff'] });
      setModalOpen(false);
    } catch (err) {
      setError(errorMessage(err)); setErrors(fieldErrors(err));
    } finally {
      setBusy(false);
    }
  }

  async function resend(s: StaffMemberDto) {
    try {
      const res = await api<{ ok: true; devInviteToken?: string }>(`/staff/${s.id}/resend`, { method: 'POST', body: {} });
      toast.success(`Invitation resent to ${s.email}.`);
      if (res.devInviteToken) setInviteLink(`${APP_URL}/invite/${res.devInviteToken}`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      await api(`/staff/${deleting.id}`, { method: 'DELETE' });
      toast.success('Staff member removed.');
      await qc.invalidateQueries({ queryKey: ['staff'] });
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
        title="Staff"
        subtitle="Invite team members and control what they can access at each branch."
        actions={canManage ? <button className="btn-primary" onClick={openInvite} disabled={branches.length === 0}><Plus className="h-4 w-4" /> Invite staff</button> : undefined}
      />

      {inviteLink && (
        <div className="mb-4 flex flex-col gap-2 rounded-xl border border-brand-200 bg-brand-50 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-semibold text-brand-300">Test mode invite link</p>
            <p className="break-all font-mono text-xs text-slate-600">{inviteLink}</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <button
              className="btn-primary btn-sm"
              onClick={async () => {
                const ok = await copyText(inviteLink);
                if (ok) toast.success('Invite link copied.'); else toast.error('Could not copy link.');
              }}
            >
              <Copy className="h-3.5 w-3.5" /> Copy link
            </button>
            <button className="btn-secondary btn-sm" onClick={() => setInviteLink(null)}>Dismiss</button>
          </div>
        </div>
      )}

      {staffQuery.isError && <ErrorBanner message={errorMessage(staffQuery.error)} onRetry={() => staffQuery.refetch()} />}

      {staffQuery.isLoading ? (
        <div className="card"><SkeletonRows rows={5} /></div>
      ) : staff.length === 0 ? (
        <EmptyState icon={<UserCog className="h-5 w-5" />} title="No staff yet" description="Invite receptionists and service staff so they can run queues from their own login." action={canManage ? <button className="btn-primary" onClick={openInvite}><Plus className="h-4 w-4" /> Invite staff</button> : undefined} />
      ) : (
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr><th>Member</th><th>Role</th><th>Branches</th><th>Counters</th><th>Status</th><th>Last login</th><th></th></tr>
            </thead>
            <tbody>
              {staff.map((s) => {
                const isOwner = s.role === 'OWNER';
                return (
                  <tr key={s.id}>
                    <td>
                      <p className="font-semibold text-ink">{s.name} {s.userId === user?.id && <span className="badge-brand ml-1">You</span>}</p>
                      <p className="text-xs text-slate-500">{s.email}{s.title ? ` · ${s.title}` : ''}</p>
                    </td>
                    <td><span className={isOwner ? 'badge-brand' : 'badge-slate'}>{s.role.replace('_', ' ').toLowerCase()}</span></td>
                    <td><div className="flex flex-wrap gap-1">{s.branchIds.slice(0, 3).map((id) => <span key={id} className="badge-slate">{branchName(id)}</span>)}{s.branchIds.length > 3 && <span className="badge-slate">+{s.branchIds.length - 3}</span>}{s.branchIds.length === 0 && <span className="text-xs text-slate-400">All branches</span>}</div></td>
                    <td><div className="flex flex-wrap gap-1">{s.counterIds.slice(0, 3).map((id) => <span key={id} className="badge-slate">{counterName(id)}</span>)}{s.counterIds.length === 0 && <span className="text-xs text-slate-400">-</span>}</div></td>
                    <td><StatusPill status={s.status} /></td>
                    <td className="text-xs text-slate-500">{s.lastLoginAt ? formatDate(s.lastLoginAt) : 'Never'}</td>
                    <td>
                      {canManage && !isOwner && (
                        <div className="flex justify-end gap-1">
                          {s.status === 'INVITED' && <button className="btn-ghost btn-sm" onClick={() => resend(s)} title="Resend invite"><Send className="h-3.5 w-3.5" /> Resend</button>}
                          <button className="btn-ghost btn-sm" onClick={() => openEdit(s)}><Pencil className="h-3.5 w-3.5" /> Edit</button>
                          <button className="btn-ghost btn-sm text-rose-600 hover:bg-rose-50" onClick={() => setDeleting(s)}><Trash2 className="h-3.5 w-3.5" /></button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'Invite a team member'}
        description={editing ? undefined : 'They will receive an email link to set their password and join your workspace.'}
        size="lg"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button className="btn-primary" type="submit" form="staff-form" disabled={busy}>{busy ? 'Saving...' : editing ? 'Save changes' : 'Send invitation'}</button>
          </>
        }
      >
        {error && <ErrorBanner message={error} />}
        <form id="staff-form" onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label className="label" htmlFor="st-name">Full name</label><input id="st-name" required minLength={2} className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Priya Verma" />{errors.name && <p className="mt-1 text-xs text-rose-600">{errors.name}</p>}</div>
            <div><label className="label" htmlFor="st-email">Email</label><input id="st-email" type="email" required className="input" value={form.email} disabled={Boolean(editing)} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="priya@clinic.in" />{errors.email && <p className="mt-1 text-xs text-rose-600">{errors.email}</p>}</div>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="st-role">Role</label>
              <select id="st-role" className="select" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
              </select>
              {errors.role && <p className="mt-1 text-xs text-rose-600">{errors.role}</p>}
            </div>
            <div><label className="label" htmlFor="st-title">Job title (optional)</label><input id="st-title" className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Front desk lead" /></div>
            <div><label className="label" htmlFor="st-phone">Phone (optional)</label><input id="st-phone" className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+91 98765 43210" />{errors.phone && <p className="mt-1 text-xs text-rose-600">{errors.phone}</p>}</div>
          </div>
          {editing && (
            <div>
              <label className="label" htmlFor="st-status">Account status</label>
              <select id="st-status" className="select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as 'ACTIVE' | 'SUSPENDED' })}>
                <option value="ACTIVE">Active</option>
                <option value="SUSPENDED">Suspended (cannot sign in)</option>
              </select>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="label">Branch access (at least one)</p>
              <div className="space-y-1.5 rounded-xl border border-slate-200 p-3">
                {branches.map((b) => (
                  <label key={b.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-400" checked={form.branchIds.includes(b.id)} onChange={() => toggle('branchIds', b.id)} />
                    <span>{b.name} <span className="text-xs text-slate-400">· {b.city}</span></span>
                  </label>
                ))}
              </div>
              {errors.branchIds && <p className="mt-1 text-xs text-rose-600">{errors.branchIds}</p>}
            </div>
            <div>
              <p className="label">Counters (optional)</p>
              <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 p-3">
                {counters.filter((c) => form.branchIds.includes(c.branchId)).length === 0 ? <p className="text-xs text-slate-400">Select branches to see their counters.</p> : counters.filter((c) => form.branchIds.includes(c.branchId)).map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-400" checked={form.counterIds.includes(c.id)} onChange={() => toggle('counterIds', c.id)} />
                    <span>{c.name} <span className="text-xs text-slate-400">· {c.branchName}</span></span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          {!editing && <p className="text-xs text-slate-500"><Mail className="mr-1 inline h-3.5 w-3.5" /> In test mode the invite link is shown here after sending instead of a real email.</p>}
        </form>
      </Modal>

      <Modal
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        title="Remove staff member?"
        size="sm"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setDeleting(null)}>Cancel</button>
            <button className="btn-danger" disabled={busy} onClick={remove}>{busy ? 'Removing...' : 'Remove access'}</button>
          </>
        }
      >
        <p className="text-sm text-slate-600">Remove <span className="font-semibold text-ink">{deleting?.name}</span> from this workspace? They will lose access immediately. Their past activity stays in audit logs.</p>
      </Modal>
    </DashboardShell>
  );
}
