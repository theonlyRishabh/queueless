'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CalendarClock, CalendarPlus, CheckCircle2, Plus, XCircle } from 'lucide-react';
import type { BranchDto, ServiceDto } from '@queueless/shared';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDateTime, todayInputValue } from '@/lib/format';
import { DashboardShell } from '@/components/dashboard-shell';
import { EmptyState, ErrorBanner, Modal, PageHeader, Pagination, SkeletonRows, StatusPill } from '@/components/ui';
import { useToast } from '@/components/toast';

interface AppointmentDto {
  id: string;
  branchId: string;
  branchName: string;
  serviceId: string;
  serviceName: string;
  customerName: string;
  customerPhone: string;
  scheduledAt: string;
  status: string;
  notes: string | null;
  token: { id: string; publicId: string; tokenNumber: string; status: string } | null;
  createdAt: string;
}
interface AppointmentPage { items: AppointmentDto[]; total: number; page: number; pageSize: number; totalPages: number }
interface CheckInResult { token: { tokenNumber: string; customerName: string }; snapshot: { queue: { id: string; serviceName: string } } }

export default function AppointmentsPage() {
  const { activeOrgId, can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [date, setDate] = useState(todayInputValue());
  const [branchId, setBranchId] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [modalOpen, setModalOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [lastCheckIn, setLastCheckIn] = useState<{ tokenNumber: string; queueId: string; serviceName: string } | null>(null);
  const [form, setForm] = useState({ branchId: '', serviceId: '', customerName: '', customerPhone: '', scheduledAt: '', notes: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const branchesQuery = useQuery({ queryKey: ['branches', activeOrgId], queryFn: () => api<BranchDto[]>('/branches') });
  const servicesQuery = useQuery({ queryKey: ['services', activeOrgId], queryFn: () => api<ServiceDto[]>('/services') });
  const params = new URLSearchParams({ page: String(page), pageSize: '20' });
  if (date) params.set('date', date);
  if (branchId) params.set('branchId', branchId);
  if (status) params.set('status', status);
  const appointmentsQuery = useQuery({
    queryKey: ['appointments', activeOrgId, date, branchId, status, page],
    queryFn: () => api<AppointmentPage>(`/appointments?${params.toString()}`),
  });
  const branches = branchesQuery.data ?? [];
  const services = servicesQuery.data ?? [];
  const data = appointmentsQuery.data;
  const canManage = can('customer:manage');

  function openCreate() {
    const firstBranch = branches[0]?.id ?? '';
    const firstService = services.find((s) => s.branchId === firstBranch)?.id ?? '';
    setForm({ branchId: firstBranch, serviceId: firstService, customerName: '', customerPhone: '', scheduledAt: '', notes: '' });
    setErrors({}); setFormError(null); setModalOpen(true);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true); setFormError(null); setErrors({});
    try {
      const scheduledIso = new Date(form.scheduledAt).toISOString();
      const body: Record<string, unknown> = { branchId: form.branchId, serviceId: form.serviceId, customerName: form.customerName.trim(), customerPhone: form.customerPhone.trim(), scheduledAt: scheduledIso };
      if (form.notes.trim()) body.notes = form.notes.trim();
      await api('/appointments', { method: 'POST', body });
      toast.success('Appointment booked.');
      await qc.invalidateQueries({ queryKey: ['appointments'] });
      setModalOpen(false);
    } catch (err) {
      setFormError(errorMessage(err)); setErrors(fieldErrors(err));
    } finally {
      setSaving(false);
    }
  }

  async function checkIn(a: AppointmentDto) {
    setBusy(`${a.id}:checkin`);
    try {
      const res = await api<CheckInResult>(`/appointments/${a.id}/check-in`, { method: 'POST', body: {} });
      toast.success(`${a.customerName} checked in — token ${res.token.tokenNumber}.`);
      setLastCheckIn({ tokenNumber: res.token.tokenNumber, queueId: res.snapshot.queue.id, serviceName: res.snapshot.queue.serviceName });
      await qc.invalidateQueries({ queryKey: ['appointments'] });
      await qc.invalidateQueries({ queryKey: ['queues'] });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function updateStatus(a: AppointmentDto, next: 'CANCELLED' | 'NO_SHOW' | 'COMPLETED') {
    setBusy(`${a.id}:${next}`);
    try {
      await api(`/appointments/${a.id}`, { method: 'PATCH', body: { status: next } });
      toast.success(`Appointment marked ${next.replace('_', ' ').toLowerCase()}.`);
      await qc.invalidateQueries({ queryKey: ['appointments'] });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const formServices = services.filter((s) => s.branchId === form.branchId && s.isActive);

  return (
    <DashboardShell>
      <PageHeader
        title="Appointments"
        subtitle="Book customers ahead of time and check them into the live queue with one tap."
        actions={canManage ? <button className="btn-primary" onClick={openCreate} disabled={branches.length === 0 || services.length === 0}><Plus className="h-4 w-4" /> New appointment</button> : undefined}
      />

      {lastCheckIn && (
        <div className="mb-4 flex flex-col gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 sm:flex-row sm:items-center sm:justify-between">
          <span className="inline-flex items-center gap-2"><CheckCircle2 className="h-4 w-4" /> Token <span className="font-mono font-bold">{lastCheckIn.tokenNumber}</span> added to the {lastCheckIn.serviceName} queue.</span>
          <Link href={`/dashboard/queue/${lastCheckIn.queueId}`} className="btn-primary btn-sm shrink-0">Open queue console <ArrowRight className="h-3.5 w-3.5" /></Link>
        </div>
      )}

      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <div><label className="label" htmlFor="ap-date">Date</label><input id="ap-date" type="date" className="input w-auto" value={date} onChange={(e) => { setDate(e.target.value); setPage(1); }} /></div>
        <div>
          <label className="label" htmlFor="ap-branch">Branch</label>
          <select id="ap-branch" className="select w-auto min-w-[160px]" value={branchId} onChange={(e) => { setBranchId(e.target.value); setPage(1); }}>
            <option value="">All branches</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ap-status">Status</label>
          <select id="ap-status" className="select w-auto min-w-[150px]" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">Any status</option>
            {['BOOKED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED', 'NO_SHOW'].map((s) => <option key={s} value={s}>{s.replace('_', ' ').toLowerCase()}</option>)}
          </select>
        </div>
        <button className="btn-ghost btn-sm" onClick={() => { setDate(''); setBranchId(''); setStatus(''); setPage(1); }}>Clear filters</button>
      </div>

      {appointmentsQuery.isError && <ErrorBanner message={errorMessage(appointmentsQuery.error)} onRetry={() => appointmentsQuery.refetch()} />}

      <div className="card overflow-hidden">
        {appointmentsQuery.isLoading ? (
          <SkeletonRows rows={5} />
        ) : !data || data.items.length === 0 ? (
          <div className="p-4">
            <EmptyState icon={<CalendarClock className="h-5 w-5" />} title="No appointments found" description="Try a different date or create a new appointment." action={canManage ? <button className="btn-primary" onClick={openCreate}><CalendarPlus className="h-4 w-4" /> New appointment</button> : undefined} />
          </div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Scheduled</th><th>Customer</th><th>Service</th><th>Branch</th><th>Status</th><th>Token</th><th></th></tr></thead>
                <tbody>
                  {data.items.map((a) => (
                    <tr key={a.id}>
                      <td className="whitespace-nowrap font-medium text-ink">{formatDateTime(a.scheduledAt)}</td>
                      <td><p className="font-semibold text-ink">{a.customerName}</p><p className="text-xs text-slate-500">{a.customerPhone}</p></td>
                      <td>{a.serviceName}</td>
                      <td>{a.branchName}</td>
                      <td><StatusPill status={a.status} /></td>
                      <td>{a.token ? <span className="font-mono font-bold text-ink">{a.token.tokenNumber}</span> : <span className="text-slate-400">-</span>}</td>
                      <td>
                        {canManage && (
                          <div className="flex justify-end gap-1.5">
                            {a.status === 'BOOKED' && (
                              <>
                                <button className="btn-primary btn-sm" disabled={Boolean(busy)} onClick={() => checkIn(a)}><CheckCircle2 className="h-3.5 w-3.5" /> {busy === `${a.id}:checkin` ? 'Checking in...' : 'Check in'}</button>
                                <button className="btn-ghost btn-sm text-rose-600" disabled={Boolean(busy)} onClick={() => updateStatus(a, 'CANCELLED')}><XCircle className="h-3.5 w-3.5" /> Cancel</button>
                                <button className="btn-ghost btn-sm text-slate-500" disabled={Boolean(busy)} onClick={() => updateStatus(a, 'NO_SHOW')}>No-show</button>
                              </>
                            )}
                          </div>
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

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="New appointment"
        size="lg"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button className="btn-primary" type="submit" form="appointment-form" disabled={saving}>{saving ? 'Booking...' : 'Book appointment'}</button>
          </>
        }
      >
        {formError && <ErrorBanner message={formError} />}
        <form id="appointment-form" onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="apf-branch">Branch</label>
              <select id="apf-branch" className="select" required value={form.branchId} onChange={(e) => { const b = e.target.value; setForm({ ...form, branchId: b, serviceId: services.find((s) => s.branchId === b && s.isActive)?.id ?? '' }); }}>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              {errors.branchId && <p className="mt-1 text-xs text-rose-600">{errors.branchId}</p>}
            </div>
            <div>
              <label className="label" htmlFor="apf-service">Service</label>
              <select id="apf-service" className="select" required value={form.serviceId} onChange={(e) => setForm({ ...form, serviceId: e.target.value })}>
                <option value="" disabled>Select a service</option>
                {formServices.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              {errors.serviceId && <p className="mt-1 text-xs text-rose-600">{errors.serviceId}</p>}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label className="label" htmlFor="apf-name">Customer name</label><input id="apf-name" required minLength={2} className="input" value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} placeholder="Sunita Devi" />{errors.customerName && <p className="mt-1 text-xs text-rose-600">{errors.customerName}</p>}</div>
            <div><label className="label" htmlFor="apf-phone">Phone</label><input id="apf-phone" required minLength={8} className="input" value={form.customerPhone} onChange={(e) => setForm({ ...form, customerPhone: e.target.value })} placeholder="+91 98765 43210" />{errors.customerPhone && <p className="mt-1 text-xs text-rose-600">{errors.customerPhone}</p>}</div>
          </div>
          <div><label className="label" htmlFor="apf-when">Date &amp; time</label><input id="apf-when" type="datetime-local" required className="input" value={form.scheduledAt} onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })} />{errors.scheduledAt && <p className="mt-1 text-xs text-rose-600">{errors.scheduledAt}</p>}</div>
          <div><label className="label" htmlFor="apf-notes">Notes (optional)</label><textarea id="apf-notes" className="textarea" rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Reason for visit or special requests" />{errors.notes && <p className="mt-1 text-xs text-rose-600">{errors.notes}</p>}</div>
        </form>
      </Modal>
    </DashboardShell>
  );
}
