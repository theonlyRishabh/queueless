'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, Building2, FileClock, KeyRound, Lock, Mail, MessageSquare, Save, ScrollText, ShieldCheck, Smartphone, UserRound } from 'lucide-react';
import type { AuditLogDto, NotificationPrefsDto, NotificationTemplateDto, OrgDto, Paginated } from '@queueless/shared';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDateTime, titleCase } from '@/lib/format';
import { DashboardShell } from '@/components/dashboard-shell';
import { EmptyState, ErrorBanner, Modal, PageHeader, Pagination, SkeletonRows } from '@/components/ui';
import { useToast } from '@/components/toast';

type TabKey = 'profile' | 'notifications' | 'audit' | 'account';

const TABS: Array<{ key: TabKey; label: string; icon: React.ReactNode }> = [
  { key: 'profile', label: 'Organization', icon: <Building2 className="h-4 w-4" /> },
  { key: 'notifications', label: 'Notifications', icon: <BellRing className="h-4 w-4" /> },
  { key: 'audit', label: 'Audit logs', icon: <ScrollText className="h-4 w-4" /> },
  { key: 'account', label: 'My account', icon: <UserRound className="h-4 w-4" /> },
];

const EVENTS = ['TOKEN_CREATED', 'TURN_APPROACHING', 'TURN_CALLED', 'QUEUE_PAUSED', 'QUEUE_CLOSED', 'TOKEN_CANCELLED'] as const;
const CHANNELS = ['WHATSAPP', 'SMS', 'EMAIL'] as const;
const EVENT_COPY: Record<string, string> = {
  TOKEN_CREATED: 'Token confirmed after joining a queue',
  TURN_APPROACHING: 'A few people ahead - time to head over',
  TURN_CALLED: 'Your token is being called now',
  QUEUE_PAUSED: 'Queue was paused by staff',
  QUEUE_CLOSED: 'Queue closed for the day',
  TOKEN_CANCELLED: 'Token was cancelled',
};

function SettingsContent() {
  const searchParams = useSearchParams();
  const initial = (searchParams.get('tab') as TabKey | null) ?? 'profile';
  const [tab, setTab] = useState<TabKey>(TABS.some((t) => t.key === initial) ? initial : 'profile');

  return (
    <DashboardShell>
      <PageHeader title="Settings" subtitle="Organization profile, customer notifications, audit trail and your account." />
      <div className="mb-6 flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-semibold transition ${tab === t.key ? 'bg-brand-500 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>
      {tab === 'profile' && <OrgProfileSection />}
      {tab === 'notifications' && <NotificationPrefsSection />}
      {tab === 'audit' && <AuditLogsSection />}
      {tab === 'account' && <AccountSection />}
    </DashboardShell>
  );
}

export default function SettingsPage() {
  return (
    <Suspense
      fallback={
        <DashboardShell>
          <PageHeader title="Settings" />
          <div className="card"><SkeletonRows rows={6} /></div>
        </DashboardShell>
      }
    >
      <SettingsContent />
    </Suspense>
  );
}

/* -------------------------------------------------------------------------- */
/* Organization profile                                                        */
/* -------------------------------------------------------------------------- */

function OrgProfileSection() {
  const { activeOrgId, can } = useAuth();
  const orgQuery = useQuery({
    queryKey: ['org', activeOrgId],
    queryFn: () => api<OrgDto>('/organizations/current'),
  });

  if (orgQuery.isLoading) return <div className="card"><SkeletonRows rows={7} /></div>;
  if (orgQuery.isError || !orgQuery.data) {
    return <div className="card p-5"><ErrorBanner message={errorMessage(orgQuery.error)} onRetry={() => orgQuery.refetch()} /></div>;
  }
  return <OrgProfileForm key={orgQuery.data.id} org={orgQuery.data} canEdit={can('org:update')} />;
}

function OrgProfileForm({ org, canEdit }: { org: OrgDto; canEdit: boolean }) {
  const { activeOrgId, refresh } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: org.name,
    category: org.category ?? '',
    description: org.description ?? '',
    tagline: org.settings?.tagline ?? '',
    brandColor: org.settings?.brandColor ?? '#3565F2',
    email: org.email ?? '',
    phone: org.phone ?? '',
    website: org.website ?? '',
    logoUrl: org.logoUrl ?? '',
    addressLine: org.addressLine ?? '',
    city: org.city ?? '',
    state: org.state ?? '',
    postalCode: org.postalCode ?? '',
    country: org.country ?? 'India',
    timezone: org.timezone ?? 'Asia/Kolkata',
    allowGuestJoin: org.settings?.allowGuestJoin ?? true,
    requirePhone: org.settings?.requirePhone ?? true,
  });

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api('/organizations/current', {
        method: 'PATCH',
        body: {
          name: form.name.trim(),
          category: form.category.trim(),
          description: form.description.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          website: form.website.trim(),
          logoUrl: form.logoUrl.trim(),
          addressLine: form.addressLine.trim(),
          city: form.city.trim(),
          state: form.state.trim(),
          postalCode: form.postalCode.trim(),
          country: form.country.trim(),
          timezone: form.timezone.trim(),
          settings: {
            ...org.settings,
            brandColor: form.brandColor,
            tagline: form.tagline.trim(),
            allowGuestJoin: form.allowGuestJoin,
            requirePhone: form.requirePhone,
          },
        },
      });
      toast.success('Organization profile saved.');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['org'] }),
        qc.invalidateQueries({ queryKey: ['onboarding'] }),
      ]);
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        {error && <ErrorBanner message={error} />}
        {!canEdit && <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">You have read-only access. Ask an owner to change organization settings.</div>}

        <div className="card p-5">
          <h2 className="mb-4 font-bold text-ink">Business profile</h2>
          <fieldset disabled={!canEdit} className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label">Business name</label>
              <input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} required minLength={2} maxLength={120} />
            </div>
            <div>
              <label className="label">Category</label>
              <input className="input" value={form.category} onChange={(e) => set('category', e.target.value)} placeholder="Clinic, Salon, Bank, Government office..." maxLength={80} />
            </div>
            <div>
              <label className="label">Tagline</label>
              <input className="input" value={form.tagline} onChange={(e) => set('tagline', e.target.value)} placeholder="Short line shown to customers" maxLength={120} />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Description</label>
              <textarea className="textarea" rows={3} value={form.description} onChange={(e) => set('description', e.target.value)} maxLength={600} />
            </div>
            <div>
              <label className="label">Contact email</label>
              <input className="input" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="hello@business.com" />
            </div>
            <div>
              <label className="label">Phone</label>
              <input className="input" value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="+91 98765 43210" maxLength={24} />
            </div>
            <div>
              <label className="label">Website</label>
              <input className="input" value={form.website} onChange={(e) => set('website', e.target.value)} placeholder="https://example.com" />
            </div>
            <div>
              <label className="label">Logo URL</label>
              <input className="input" value={form.logoUrl} onChange={(e) => set('logoUrl', e.target.value)} placeholder="https://example.com/logo.png" />
            </div>
          </fieldset>
        </div>

        <div className="card p-5">
          <h2 className="mb-4 font-bold text-ink">Address & locale</h2>
          <fieldset disabled={!canEdit} className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label">Address line</label>
              <input className="input" value={form.addressLine} onChange={(e) => set('addressLine', e.target.value)} maxLength={200} />
            </div>
            <div>
              <label className="label">City</label>
              <input className="input" value={form.city} onChange={(e) => set('city', e.target.value)} maxLength={80} />
            </div>
            <div>
              <label className="label">State</label>
              <input className="input" value={form.state} onChange={(e) => set('state', e.target.value)} maxLength={80} />
            </div>
            <div>
              <label className="label">Postal code</label>
              <input className="input" value={form.postalCode} onChange={(e) => set('postalCode', e.target.value)} maxLength={16} />
            </div>
            <div>
              <label className="label">Country</label>
              <input className="input" value={form.country} onChange={(e) => set('country', e.target.value)} maxLength={80} />
            </div>
            <div>
              <label className="label">Timezone</label>
              <input className="input" value={form.timezone} onChange={(e) => set('timezone', e.target.value)} placeholder="Asia/Kolkata" />
              <p className="mt-1 text-xs text-slate-500">IANA timezone used for reports and operating hours.</p>
            </div>
            <div>
              <label className="label">Brand color</label>
              <div className="flex items-center gap-2">
                <input type="color" className="h-10 w-12 cursor-pointer rounded-lg border border-slate-200 bg-panel p-1" value={form.brandColor} onChange={(e) => set('brandColor', e.target.value.toUpperCase())} disabled={!canEdit} />
                <input className="input font-mono" value={form.brandColor} onChange={(e) => set('brandColor', e.target.value.toUpperCase())} maxLength={7} />
              </div>
            </div>
          </fieldset>
        </div>
      </div>

      <div className="space-y-6">
        <div className="card p-5">
          <h2 className="mb-1 font-bold text-ink">Customer join rules</h2>
          <p className="mb-4 text-xs text-slate-500">Applied to every public queue page.</p>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3">
            <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-400" checked={form.allowGuestJoin} onChange={(e) => set('allowGuestJoin', e.target.checked)} disabled={!canEdit} />
            <span>
              <span className="block text-sm font-semibold text-ink">Allow guest joins</span>
              <span className="text-xs text-slate-500">Customers can join with just a name, without creating an account.</span>
            </span>
          </label>
          <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3">
            <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-400" checked={form.requirePhone} onChange={(e) => set('requirePhone', e.target.checked)} disabled={!canEdit} />
            <span>
              <span className="block text-sm font-semibold text-ink">Require phone number</span>
              <span className="text-xs text-slate-500">Needed to deliver WhatsApp and SMS updates about a customer&apos;s turn.</span>
            </span>
          </label>
        </div>

        <div className="card p-5">
          <h2 className="mb-3 font-bold text-ink">Workspace details</h2>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Slug</dt><dd className="font-mono text-xs font-semibold text-ink">{org.slug}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Currency</dt><dd className="font-semibold text-ink">{org.currency}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Status</dt><dd className="font-semibold text-ink">{titleCase(org.status)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Created</dt><dd className="text-ink">{formatDateTime(org.createdAt)}</dd></div>
          </dl>
        </div>

        {canEdit && (
          <button type="submit" className="btn-primary w-full" disabled={saving}>
            <Save className="h-4 w-4" /> {saving ? 'Saving...' : 'Save changes'}
          </button>
        )}
      </div>
    </form>
  );
}

/* -------------------------------------------------------------------------- */
/* Notification preferences + templates                                        */
/* -------------------------------------------------------------------------- */

function channelIcon(channel: string) {
  if (channel === 'WHATSAPP') return <MessageSquare className="h-4 w-4 text-emerald-600" />;
  if (channel === 'SMS') return <Smartphone className="h-4 w-4 text-sky-600" />;
  return <Mail className="h-4 w-4 text-brand-400" />;
}

function NotificationPrefsSection() {
  const { activeOrgId, can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const canManage = can('notifications:manage');

  const prefsQuery = useQuery({
    queryKey: ['notification-prefs', activeOrgId],
    queryFn: () => api<NotificationPrefsDto>('/organizations/current/notification-prefs'),
  });

  const [prefs, setPrefs] = useState<Record<string, string[]>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<NotificationTemplateDto | null>(null);

  useEffect(() => {
    if (prefsQuery.data) {
      const next: Record<string, string[]> = {};
      for (const ev of EVENTS) next[ev] = [...(prefsQuery.data.prefs[ev] ?? [])];
      setPrefs(next);
    }
  }, [prefsQuery.data]);

  function toggle(event: string, channel: string) {
    setPrefs((p) => {
      const current = new Set(p[event] ?? []);
      if (current.has(channel)) current.delete(channel);
      else current.add(channel);
      return { ...p, [event]: Array.from(current) };
    });
  }

  async function savePrefs() {
    setSaving(true);
    setError(null);
    try {
      const cleaned: Record<string, string[]> = {};
      for (const ev of EVENTS) cleaned[ev] = (prefs[ev] ?? []).filter((c) => (CHANNELS as readonly string[]).includes(c));
      await api('/organizations/current/notification-prefs', { method: 'PUT', body: { prefs: cleaned } });
      toast.success('Notification preferences saved.');
      await qc.invalidateQueries({ queryKey: ['notification-prefs'] });
      await qc.invalidateQueries({ queryKey: ['org'] });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const dirty = useMemo(() => {
    const original = prefsQuery.data?.prefs ?? {};
    return EVENTS.some((ev) => {
      const a = [...(prefs[ev] ?? [])].sort().join(',');
      const b = [...(original[ev] ?? [])].sort().join(',');
      return a !== b;
    });
  }, [prefs, prefsQuery.data]);

  if (prefsQuery.isLoading) return <div className="card"><SkeletonRows rows={6} /></div>;
  if (prefsQuery.isError || !prefsQuery.data) {
    return <div className="card p-5"><ErrorBanner message={errorMessage(prefsQuery.error)} onRetry={() => prefsQuery.refetch()} /></div>;
  }

  const data = prefsQuery.data;
  const templates = data.templates;

  return (
    <div className="space-y-6">
      {error && <ErrorBanner message={error} />}

      <div className="card p-5">
        <div className="mb-1 flex items-start justify-between gap-3">
          <div>
            <h2 className="font-bold text-ink">Delivery channels</h2>
            <p className="text-xs text-slate-500">Status of each messaging provider. Unconfigured channels run in test mode and never send real messages.</p>
          </div>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {data.channels.map((c) => (
            <div key={c.channel} className="flex items-center justify-between rounded-xl border border-slate-200 px-4 py-3">
              <span className="flex items-center gap-2 text-sm font-semibold text-ink">{channelIcon(c.channel)} {titleCase(c.channel)}</span>
              <span className={`badge ${c.configured && c.mode === 'live' ? 'badge-green' : 'badge-amber'}`}>{c.configured && c.mode === 'live' ? 'Live' : 'Test mode'}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="font-bold text-ink">When should customers hear from us?</h2>
            <p className="text-xs text-slate-500">Pick the channels for each queue event.</p>
          </div>
          {canManage && (
            <button className="btn-primary btn-sm" disabled={saving || !dirty} onClick={savePrefs}>
              <Save className="h-3.5 w-3.5" /> {saving ? 'Saving...' : dirty ? 'Save preferences' : 'Saved'}
            </button>
          )}
        </div>
        {!canManage && <div className="border-b border-amber-100 bg-amber-50 px-5 py-2.5 text-xs text-amber-800">Only the workspace owner can change notification preferences.</div>}
        <div className="table-wrap">
          <table className="table !min-w-[560px]">
            <thead>
              <tr>
                <th>Event</th>
                {CHANNELS.map((c) => <th key={c} className="text-center">{titleCase(c)}</th>)}
              </tr>
            </thead>
            <tbody>
              {EVENTS.map((ev) => (
                <tr key={ev}>
                  <td>
                    <p className="font-semibold text-ink">{titleCase(ev)}</p>
                    <p className="text-xs text-slate-500">{EVENT_COPY[ev]}</p>
                  </td>
                  {CHANNELS.map((c) => (
                    <td key={c} className="text-center">
                      <input
                        type="checkbox"
                        aria-label={`${ev} via ${c}`}
                        className="h-4 w-4 rounded border-slate-300 text-brand-400 disabled:opacity-50"
                        checked={(prefs[ev] ?? []).includes(c)}
                        onChange={() => toggle(ev, c)}
                        disabled={!canManage}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="font-bold text-ink">Message templates</h2>
          <p className="text-xs text-slate-500">Use placeholders like <code className="rounded bg-slate-100 px-1">{'{customer_name}'}</code>, <code className="rounded bg-slate-100 px-1">{'{token_number}'}</code>, <code className="rounded bg-slate-100 px-1">{'{business_name}'}</code>, <code className="rounded bg-slate-100 px-1">{'{queue_name}'}</code>, <code className="rounded bg-slate-100 px-1">{'{position}'}</code> and <code className="rounded bg-slate-100 px-1">{'{counter_name}'}</code>.</p>
        </div>
        {templates.length === 0 ? (
          <div className="p-4"><EmptyState icon={<BellRing className="h-5 w-5" />} title="No templates found" description="Templates are created with your organization defaults." /></div>
        ) : (
          <div className="table-wrap">
            <table className="table !min-w-[720px]">
              <thead><tr><th>Event</th><th>Channel</th><th>Subject</th><th>Body</th><th>Status</th><th /></tr></thead>
              <tbody>
                {templates.map((t) => (
                  <tr key={t.id}>
                    <td className="whitespace-nowrap font-semibold text-ink">{titleCase(t.key)}</td>
                    <td><span className="badge-slate">{t.channel}</span></td>
                    <td className="max-w-[200px] truncate text-xs text-slate-600">{t.subject ?? '-'}</td>
                    <td className="max-w-[300px] truncate text-xs text-slate-600" title={t.body}>{t.body}</td>
                    <td><span className={`badge ${t.isActive ? 'badge-green' : 'badge-slate'}`}>{t.isActive ? 'Active' : 'Inactive'}</span></td>
                    <td className="text-right">{canManage && <button className="btn-secondary btn-sm" onClick={() => setEditing(t)}>Edit</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <TemplateModal
        template={editing}
        onClose={() => setEditing(null)}
        onSaved={async () => {
          setEditing(null);
          toast.success('Template updated.');
          await qc.invalidateQueries({ queryKey: ['notification-prefs'] });
        }}
        onError={(m) => toast.error(m)}
      />
    </div>
  );
}

function TemplateModal({ template, onClose, onSaved, onError }: { template: NotificationTemplateDto | null; onClose: () => void; onSaved: () => void; onError: (m: string) => void }) {
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (template) {
      setSubject(template.subject ?? '');
      setBody(template.body);
      setIsActive(template.isActive);
    }
  }, [template]);

  async function save() {
    if (!template) return;
    if (body.trim().length < 5) return onError('Template body is too short.');
    setBusy(true);
    try {
      await api(`/organizations/current/notification-templates/${template.id}`, {
        method: 'PATCH',
        body: { subject: subject.trim() || undefined, body: body.trim(), isActive },
      });
      onSaved();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={!!template}
      onClose={onClose}
      title={template ? `Edit template · ${titleCase(template.key)} (${template.channel})` : 'Edit template'}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving...' : 'Save template'}</button></>}
    >
      <div className="space-y-4">
        {template?.channel === 'EMAIL' && (
          <div><label className="label">Subject</label><input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={160} /></div>
        )}
        <div><label className="label">Body</label><textarea className="textarea font-mono text-xs" rows={7} value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} /><p className="mt-1 text-xs text-slate-500">{body.length} / 2000 characters</p></div>
        <label className="inline-flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-400" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> Template is active</label>
      </div>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* Audit logs                                                                  */
/* -------------------------------------------------------------------------- */

function AuditLogsSection() {
  const { activeOrgId, can } = useAuth();
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');

  const allowed = can('org:settings');
  const logsQuery = useQuery({
    queryKey: ['audit-logs', activeOrgId, page, search],
    queryFn: () => api<Paginated<AuditLogDto>>(`/organizations/current/audit-logs?page=${page}&pageSize=20${search ? `&search=${encodeURIComponent(search)}` : ''}`),
    enabled: allowed,
  });

  if (!allowed) {
    return (
      <div className="card p-4">
        <EmptyState icon={<Lock className="h-5 w-5" />} title="Audit logs are restricted" description="Only workspace owners and admins with organization settings access can view the audit trail." />
      </div>
    );
  }

  const logs = logsQuery.data;

  return (
    <div>
      <form
        className="mb-4 flex flex-wrap gap-2"
        onSubmit={(e) => { e.preventDefault(); setPage(1); setSearch(searchInput.trim()); }}
      >
        <input className="input max-w-sm" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Search action, actor or entity..." />
        <button type="submit" className="btn-secondary">Search</button>
        {search && <button type="button" className="btn-ghost" onClick={() => { setSearchInput(''); setSearch(''); setPage(1); }}>Clear</button>}
      </form>
      {logsQuery.isError && <ErrorBanner message={errorMessage(logsQuery.error)} onRetry={() => logsQuery.refetch()} />}
      <div className="card overflow-hidden">
        {logsQuery.isLoading ? (
          <SkeletonRows rows={6} />
        ) : !logs || logs.items.length === 0 ? (
          <div className="p-4"><EmptyState icon={<FileClock className="h-5 w-5" />} title="No audit events" description="Security-relevant actions like logins, staff changes and billing updates are recorded here." /></div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="table !min-w-[760px]">
                <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Entity</th><th>IP</th></tr></thead>
                <tbody>
                  {logs.items.map((l) => (
                    <tr key={l.id}>
                      <td className="whitespace-nowrap text-xs text-slate-500">{formatDateTime(l.createdAt)}</td>
                      <td>
                        <p className="font-medium text-ink">{l.actorName ?? titleCase(l.actorType)}</p>
                        <p className="text-[11px] text-slate-400">{l.actorType}</p>
                      </td>
                      <td><span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">{l.action}</span></td>
                      <td className="text-xs text-slate-600">{l.entityType ? `${l.entityType}${l.entityId ? ` · ${l.entityId.slice(0, 8)}` : ''}` : '-'}</td>
                      <td className="font-mono text-xs text-slate-500">{l.ip ?? '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={logs.page} totalPages={logs.totalPages} total={logs.total} onChange={setPage} />
          </>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Account                                                                     */
/* -------------------------------------------------------------------------- */

function AccountSection() {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const [name, setName] = useState(user?.name ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    setProfileError(null);
    try {
      await api('/auth/me', { method: 'PATCH', body: { name: name.trim(), phone: phone.trim() } });
      await refresh();
      toast.success('Profile updated.');
    } catch (err) {
      setProfileError(errorMessage(err));
    } finally {
      setSavingProfile(false);
    }
  }

  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    setPasswordError(null);
    if (newPassword.length < 8) return setPasswordError('New password must be at least 8 characters.');
    if (newPassword !== confirmPassword) return setPasswordError('New passwords do not match.');
    setSavingPassword(true);
    try {
      await api('/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success('Password changed. Other sessions have been signed out.');
    } catch (err) {
      setPasswordError(errorMessage(err));
    } finally {
      setSavingPassword(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <form onSubmit={saveProfile} className="card p-5">
        <h2 className="mb-1 flex items-center gap-2 font-bold text-ink"><UserRound className="h-4 w-4 text-brand-400" /> Your profile</h2>
        <p className="mb-4 text-xs text-slate-500">Shown to teammates in activity and audit logs.</p>
        {profileError && <ErrorBanner message={profileError} />}
        <div className="space-y-4">
          <div><label className="label">Full name</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80} /></div>
          <div><label className="label">Email</label><input className="input bg-slate-50" value={user?.email ?? ''} disabled /><p className="mt-1 text-xs text-slate-500">Email is used to sign in and cannot be changed here.</p></div>
          <div><label className="label">Phone</label><input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" maxLength={24} /></div>
          <button type="submit" className="btn-primary" disabled={savingProfile}><Save className="h-4 w-4" /> {savingProfile ? 'Saving...' : 'Save profile'}</button>
        </div>
      </form>

      <form onSubmit={savePassword} className="card p-5">
        <h2 className="mb-1 flex items-center gap-2 font-bold text-ink"><KeyRound className="h-4 w-4 text-brand-400" /> Change password</h2>
        <p className="mb-4 text-xs text-slate-500">Changing your password signs out every other device.</p>
        {passwordError && <ErrorBanner message={passwordError} />}
        <div className="space-y-4">
          <div><label className="label">Current password</label><input className="input" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required /></div>
          <div><label className="label">New password</label><input className="input" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required minLength={8} /><p className="mt-1 text-xs text-slate-500">At least 8 characters with a letter and a number.</p></div>
          <div><label className="label">Confirm new password</label><input className="input" type="password" autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required /></div>
          <button type="submit" className="btn-primary" disabled={savingPassword}><ShieldCheck className="h-4 w-4" /> {savingPassword ? 'Updating...' : 'Update password'}</button>
        </div>
      </form>
    </div>
  );
}
