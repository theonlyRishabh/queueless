'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, ExternalLink, MonitorPlay, Pencil, Plus, Trash2 } from 'lucide-react';
import type { BranchDto, DisplayDeviceDto, QueueListItem } from '@queueless/shared';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { copyText, relativeTime } from '@/lib/format';
import { DashboardShell } from '@/components/dashboard-shell';
import { EmptyState, ErrorBanner, Modal, PageHeader, SkeletonRows } from '@/components/ui';
import { useToast } from '@/components/toast';

interface DisplayForm {
  branchId: string;
  queueId: string;
  name: string;
  layout: 'CLASSIC' | 'GRID' | 'COMPACT';
  theme: 'dark' | 'light';
  showNextCount: string;
  audioEnabled: boolean;
  isActive: boolean;
}

const emptyForm: DisplayForm = { branchId: '', queueId: '', name: '', layout: 'CLASSIC', theme: 'dark', showNextCount: '5', audioEnabled: true, isActive: true };

export default function DisplaysPage() {
  const { activeOrgId, can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DisplayDeviceDto | null>(null);
  const [form, setForm] = useState<DisplayForm>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<DisplayDeviceDto | null>(null);

  const displaysQuery = useQuery({ queryKey: ['displays', activeOrgId], queryFn: () => api<DisplayDeviceDto[]>('/displays') });
  const branchesQuery = useQuery({ queryKey: ['branches', activeOrgId], queryFn: () => api<BranchDto[]>('/branches') });
  const queuesQuery = useQuery({ queryKey: ['queues', activeOrgId], queryFn: () => api<QueueListItem[]>('/queues') });
  const displays = displaysQuery.data ?? [];
  const branches = branchesQuery.data ?? [];
  const queues = queuesQuery.data ?? [];
  const canManage = can('display:manage');

  function openCreate() {
    setEditing(null);
    const b = branches[0]?.id ?? '';
    setForm({ ...emptyForm, branchId: b, queueId: queues.find((q) => q.branchId === b)?.id ?? '' });
    setErrors({}); setError(null); setModalOpen(true);
  }

  function openEdit(d: DisplayDeviceDto) {
    setEditing(d);
    setForm({ branchId: d.branchId, queueId: d.queueId ?? '', name: d.name, layout: d.layout, theme: d.theme === 'light' ? 'light' : 'dark', showNextCount: String(d.showNextCount), audioEnabled: d.audioEnabled, isActive: d.isActive });
    setErrors({}); setError(null); setModalOpen(true);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null); setErrors({});
    try {
      const body: Record<string, unknown> = { name: form.name.trim(), queueId: form.queueId, layout: form.layout, theme: form.theme, showNextCount: Number(form.showNextCount) || 5, audioEnabled: form.audioEnabled };
      if (editing) {
        body.isActive = form.isActive;
        await api(`/displays/${editing.id}`, { method: 'PATCH', body });
        toast.success('Display updated.');
      } else {
        body.branchId = form.branchId;
        await api('/displays', { method: 'POST', body });
        toast.success('Display created. Open its URL on any TV or browser.');
      }
      await qc.invalidateQueries({ queryKey: ['displays'] });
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
      await api(`/displays/${deleting.id}`, { method: 'DELETE' });
      toast.success('Display removed.');
      await qc.invalidateQueries({ queryKey: ['displays'] });
      setDeleting(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const formQueues = queues.filter((q) => q.branchId === form.branchId);

  return (
    <DashboardShell>
      <PageHeader
        title="TV Displays"
        subtitle="Show now-serving tokens and the up-next list on a waiting-room screen. No special hardware needed."
        actions={canManage ? <button className="btn-primary" onClick={openCreate} disabled={branches.length === 0 || queues.length === 0}><Plus className="h-4 w-4" /> New display</button> : undefined}
      />

      {displaysQuery.isError && <ErrorBanner message={errorMessage(displaysQuery.error)} onRetry={() => displaysQuery.refetch()} />}

      {displaysQuery.isLoading ? (
        <div className="card"><SkeletonRows rows={4} /></div>
      ) : displays.length === 0 ? (
        <EmptyState icon={<MonitorPlay className="h-5 w-5" />} title="No displays yet" description="Create a display, then open its private URL full-screen on a TV, tablet or monitor near the waiting area." action={canManage && queues.length > 0 ? <button className="btn-primary" onClick={openCreate}><Plus className="h-4 w-4" /> New display</button> : undefined} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {displays.map((d) => {
            const url = typeof window !== 'undefined' ? `${window.location.origin}/display/${d.publicDisplayId}` : '';
            return (
              <div key={d.id} className="card flex flex-col p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-500 text-white"><MonitorPlay className="h-5 w-5" /></span>
                    <div><h3 className="font-bold text-ink">{d.name}</h3><p className="text-xs text-slate-500">{d.branchName} · {d.queueName ?? 'No queue linked'}</p></div>
                  </div>
                  <span className={(d.isActive ? 'badge-green' : 'badge-slate')}>{d.isActive ? 'Active' : 'Disabled'}</span>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
                  <span className="badge-slate">{d.layout.toLowerCase()} layout</span>
                  <span className="badge-slate">{d.theme} theme</span>
                  <span className="badge-slate">next {d.showNextCount}</span>
                  {d.audioEnabled && <span className="badge-brand">audio on</span>}
                </div>
                <p className="mt-3 text-xs text-slate-500">Last heartbeat: {d.lastSeenAt ? relativeTime(d.lastSeenAt) : 'never'}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <a href={`/display/${d.publicDisplayId}`} target="_blank" rel="noreferrer" className="btn-primary btn-sm"><ExternalLink className="h-3.5 w-3.5" /> Open display</a>
                  <button
                    className="btn-secondary btn-sm"
                    onClick={async () => {
                      const ok = await copyText(url);
                      if (ok) toast.success('Display URL copied.'); else toast.error('Could not copy URL.');
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy URL
                  </button>
                  {canManage && (
                    <>
                      <button className="btn-ghost btn-sm" onClick={() => openEdit(d)}><Pencil className="h-3.5 w-3.5" /> Edit</button>
                      <button className="btn-ghost btn-sm text-rose-600 hover:bg-rose-50" onClick={() => setDeleting(d)}><Trash2 className="h-3.5 w-3.5" /></button>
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
        title={editing ? `Edit ${editing.name}` : 'New display'}
        size="lg"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button className="btn-primary" type="submit" form="display-form" disabled={busy}>{busy ? 'Saving...' : editing ? 'Save changes' : 'Create display'}</button>
          </>
        }
      >
        {error && <ErrorBanner message={error} />}
        <form id="display-form" onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="dsp-branch">Branch</label>
              <select id="dsp-branch" className="select" required value={form.branchId} disabled={Boolean(editing)} onChange={(e) => { const b = e.target.value; setForm({ ...form, branchId: b, queueId: queues.find((q) => q.branchId === b)?.id ?? '' }); }}>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              {errors.branchId && <p className="mt-1 text-xs text-rose-600">{errors.branchId}</p>}
            </div>
            <div>
              <label className="label" htmlFor="dsp-queue">Queue to display</label>
              <select id="dsp-queue" className="select" required value={form.queueId} onChange={(e) => setForm({ ...form, queueId: e.target.value })}>
                <option value="" disabled>Select a queue</option>
                {formQueues.map((q) => <option key={q.id} value={q.id}>{q.serviceName} · {q.name}</option>)}
              </select>
              {errors.queueId && <p className="mt-1 text-xs text-rose-600">{errors.queueId}</p>}
            </div>
          </div>
          <div><label className="label" htmlFor="dsp-name">Display name</label><input id="dsp-name" required minLength={2} className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Reception TV - Ground floor" />{errors.name && <p className="mt-1 text-xs text-rose-600">{errors.name}</p>}</div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="dsp-layout">Layout</label>
              <select id="dsp-layout" className="select" value={form.layout} onChange={(e) => setForm({ ...form, layout: e.target.value as DisplayForm['layout'] })}>
                <option value="CLASSIC">Classic (big now-serving + list)</option>
                <option value="GRID">Grid (cards)</option>
                <option value="COMPACT">Compact (dense list)</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="dsp-theme">Theme</label>
              <select id="dsp-theme" className="select" value={form.theme} onChange={(e) => setForm({ ...form, theme: e.target.value as 'dark' | 'light' })}>
                <option value="dark">Dark</option>
                <option value="light">Light</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="dsp-next">Up-next tokens shown</label>
              <input id="dsp-next" type="number" min={1} max={15} className="input" value={form.showNextCount} onChange={(e) => setForm({ ...form, showNextCount: e.target.value })} />
              {errors.showNextCount && <p className="mt-1 text-xs text-rose-600">{errors.showNextCount}</p>}
            </div>
          </div>
          <div className="flex flex-wrap gap-6">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-400" checked={form.audioEnabled} onChange={(e) => setForm({ ...form, audioEnabled: e.target.checked })} /><span className="font-medium text-ink">Voice announcements</span></label>
            {editing && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-400" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} /><span className="font-medium text-ink">Display is active</span></label>}
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(deleting)} onClose={() => setDeleting(null)} title="Remove display?" size="sm" footer={<><button className="btn-secondary" onClick={() => setDeleting(null)}>Cancel</button><button className="btn-danger" disabled={busy} onClick={remove}>{busy ? 'Removing...' : 'Remove display'}</button></>}>
        <p className="text-sm text-slate-600">Remove <span className="font-semibold text-ink">{deleting?.name}</span>? Its URL will stop showing queue updates immediately.</p>
      </Modal>
    </DashboardShell>
  );
}
