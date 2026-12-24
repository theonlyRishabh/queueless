'use client';

import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Package, Pencil, Plus } from 'lucide-react';
import type { PlanDto } from '@queueless/shared';
import { api, errorMessage } from '@/lib/api';
import { formatCurrency } from '@/lib/format';
import { EmptyState, ErrorBanner, Modal, PageHeader, SkeletonRows } from '@/components/ui';
import { useToast } from '@/components/toast';

interface PlanForm {
  code: string;
  name: string;
  description: string;
  priceMonthly: string;
  priceYearly: string;
  maxBranches: string;
  maxStaff: string;
  maxCounters: string;
  maxMonthlyTokens: string;
  features: string;
  isActive: boolean;
  isPublic: boolean;
  sortOrder: string;
}

const EMPTY_FORM: PlanForm = {
  code: '',
  name: '',
  description: '',
  priceMonthly: '0',
  priceYearly: '0',
  maxBranches: '1',
  maxStaff: '5',
  maxCounters: '2',
  maxMonthlyTokens: '1000',
  features: '',
  isActive: true,
  isPublic: true,
  sortOrder: '0',
};

function limitLabel(n: number, unit: string) {
  return n >= 1000000 ? `Unlimited ${unit}` : `${n.toLocaleString('en-IN')} ${unit}`;
}

export default function SuperAdminPlansPage() {
  const toast = useToast();
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PlanDto | null>(null);

  const plansQuery = useQuery({ queryKey: ['sa-plans'], queryFn: () => api<PlanDto[]>('/super-admin/plans') });
  const plans = plansQuery.data ?? [];

  async function refresh() {
    await Promise.all([qc.invalidateQueries({ queryKey: ['sa-plans'] }), qc.invalidateQueries({ queryKey: ['plans'] })]);
  }

  return (
    <div>
      <PageHeader
        title="Plans"
        subtitle="Subscription plans shown on pricing and in-app billing."
        actions={<button className="btn-primary" onClick={() => { setEditing(null); setModalOpen(true); }}><Plus className="h-4 w-4" /> New plan</button>}
      />

      {plansQuery.isError && <ErrorBanner message={errorMessage(plansQuery.error)} onRetry={() => plansQuery.refetch()} />}

      <div className="card overflow-hidden">
        {plansQuery.isLoading ? (
          <SkeletonRows rows={5} />
        ) : plans.length === 0 ? (
          <div className="p-4"><EmptyState icon={<Package className="h-5 w-5" />} title="No plans yet" description="Create a plan so organizations can subscribe." /></div>
        ) : (
          <div className="table-wrap">
            <table className="table !min-w-[980px]">
              <thead><tr><th>Plan</th><th className="text-right">Monthly</th><th className="text-right">Yearly</th><th>Branches</th><th>Staff</th><th>Counters</th><th>Tokens / mo</th><th>Visibility</th><th /></tr></thead>
              <tbody>
                {plans.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <p className="font-semibold text-ink">{p.name} <span className="ml-1 font-mono text-[11px] font-normal text-slate-400">{p.code}</span></p>
                      <p className="text-xs text-slate-500">{p.description ?? '-'}</p>
                    </td>
                    <td className="text-right font-semibold">{formatCurrency(p.priceMonthlyInPaise)}</td>
                    <td className="text-right">{formatCurrency(p.priceYearlyInPaise)}</td>
                    <td>{limitLabel(p.maxBranches, '')}</td>
                    <td>{limitLabel(p.maxStaff, '')}</td>
                    <td>{limitLabel(p.maxCounters, '')}</td>
                    <td>{p.maxMonthlyTokens === 0 ? 'Unlimited' : p.maxMonthlyTokens.toLocaleString('en-IN')}</td>
                    <td>
                      <span className={`badge ${p.isActive ? 'badge-green' : 'badge-slate'}`}>{p.isActive ? 'Active' : 'Inactive'}</span>
                      {!p.isPublic && <span className="badge-slate ml-1">Hidden</span>}
                    </td>
                    <td className="text-right"><button className="btn-secondary btn-sm" onClick={() => { setEditing(p); setModalOpen(true); }}><Pencil className="h-3.5 w-3.5" /> Edit</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <PlanModal
          plan={editing}
          onClose={() => setModalOpen(false)}
          onSaved={async () => { setModalOpen(false); toast.success(editing ? 'Plan updated.' : 'Plan created.'); await refresh(); }}
          onError={(m) => toast.error(m)}
        />
      )}
    </div>
  );
}

function PlanModal({ plan, onClose, onSaved, onError }: { plan: PlanDto | null; onClose: () => void; onSaved: () => void; onError: (m: string) => void }) {
  const [form, setForm] = useState<PlanForm>(EMPTY_FORM);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (plan) {
      setForm({
        code: plan.code,
        name: plan.name,
        description: plan.description ?? '',
        priceMonthly: String(plan.priceMonthlyInPaise / 100),
        priceYearly: String(plan.priceYearlyInPaise / 100),
        maxBranches: String(plan.maxBranches),
        maxStaff: String(plan.maxStaff),
        maxCounters: String(plan.maxCounters),
        maxMonthlyTokens: String(plan.maxMonthlyTokens),
        features: plan.features.join('\n'),
        isActive: plan.isActive,
        isPublic: plan.isPublic,
        sortOrder: String(plan.sortOrder),
      });
    } else {
      setForm(EMPTY_FORM);
    }
    setError(null);
  }, [plan]);

  function set<K extends keyof PlanForm>(key: K, value: PlanForm[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function save() {
    setError(null);
    const monthly = Number(form.priceMonthly);
    const yearly = Number(form.priceYearly);
    if (!form.name.trim() || form.name.trim().length < 2) return setError('Plan name is required.');
    if (!plan && !/^[A-Z][A-Z0-9_]{1,31}$/.test(form.code.trim().toUpperCase())) return setError('Code must be uppercase letters, digits or underscores (e.g. STARTER).');
    if (!Number.isFinite(monthly) || monthly < 0 || !Number.isFinite(yearly) || yearly < 0) return setError('Prices must be zero or positive.');
    setBusy(true);
    try {
      const body: Record<string, unknown> = {
        name: form.name.trim(),
        description: form.description.trim() || undefined,
        priceMonthlyInPaise: Math.round(monthly * 100),
        priceYearlyInPaise: Math.round(yearly * 100),
        currency: 'INR',
        maxBranches: Number(form.maxBranches) || 1,
        maxStaff: Number(form.maxStaff) || 1,
        maxCounters: Number(form.maxCounters) || 1,
        maxMonthlyTokens: Number(form.maxMonthlyTokens) || 0,
        features: form.features.split('\n').map((f) => f.trim()).filter(Boolean),
        isActive: form.isActive,
        isPublic: form.isPublic,
        sortOrder: Number(form.sortOrder) || 0,
      };
      if (plan) {
        await api(`/super-admin/plans/${plan.id}`, { method: 'PATCH', body });
      } else {
        await api('/super-admin/plans', { method: 'POST', body: { ...body, code: form.code.trim().toUpperCase() } });
      }
      onSaved();
    } catch (err) {
      const m = errorMessage(err);
      setError(m);
      onError(m);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={plan ? `Edit plan · ${plan.name}` : 'New plan'}
      size="lg"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving...' : plan ? 'Save plan' : 'Create plan'}</button></>}
    >
      {error && <ErrorBanner message={error} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label className="label">Plan name</label><input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Growth" maxLength={60} /></div>
        <div><label className="label">Code</label><input className="input font-mono" value={form.code} onChange={(e) => set('code', e.target.value.toUpperCase())} disabled={!!plan} placeholder="GROWTH" /></div>
        <div className="sm:col-span-2"><label className="label">Description</label><input className="input" value={form.description} onChange={(e) => set('description', e.target.value)} maxLength={300} /></div>
        <div><label className="label">Monthly price (INR)</label><input className="input" type="number" min={0} step="1" value={form.priceMonthly} onChange={(e) => set('priceMonthly', e.target.value)} /><p className="mt-1 text-xs text-slate-500">Stored as {formatCurrency(Math.round((Number(form.priceMonthly) || 0) * 100))} / month</p></div>
        <div><label className="label">Yearly price (INR)</label><input className="input" type="number" min={0} step="1" value={form.priceYearly} onChange={(e) => set('priceYearly', e.target.value)} /></div>
        <div><label className="label">Max branches</label><input className="input" type="number" min={1} value={form.maxBranches} onChange={(e) => set('maxBranches', e.target.value)} /></div>
        <div><label className="label">Max staff</label><input className="input" type="number" min={1} value={form.maxStaff} onChange={(e) => set('maxStaff', e.target.value)} /></div>
        <div><label className="label">Max counters</label><input className="input" type="number" min={1} value={form.maxCounters} onChange={(e) => set('maxCounters', e.target.value)} /></div>
        <div><label className="label">Max monthly tokens</label><input className="input" type="number" min={0} value={form.maxMonthlyTokens} onChange={(e) => set('maxMonthlyTokens', e.target.value)} /><p className="mt-1 text-xs text-slate-500">Use 0 for unlimited.</p></div>
        <div className="sm:col-span-2"><label className="label">Features (one per line)</label><textarea className="textarea" rows={4} value={form.features} onChange={(e) => set('features', e.target.value)} placeholder={'WhatsApp notifications\nCustom branding\nPriority support'} /></div>
        <div className="flex items-center gap-5 sm:col-span-2">
          <label className="inline-flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-400" checked={form.isActive} onChange={(e) => set('isActive', e.target.checked)} /> Active</label>
          <label className="inline-flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-400" checked={form.isPublic} onChange={(e) => set('isPublic', e.target.checked)} /> Visible on pricing page</label>
          <label className="ml-auto inline-flex items-center gap-2 text-xs text-slate-500">Sort order <input className="input w-20" type="number" min={0} value={form.sortOrder} onChange={(e) => set('sortOrder', e.target.value)} /></label>
        </div>
      </div>
    </Modal>
  );
}
