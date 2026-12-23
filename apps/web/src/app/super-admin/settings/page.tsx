'use client';

import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Save, Settings } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import type { PlatformSetting } from '@/lib/platform';
import { EmptyState, ErrorBanner, Modal, PageHeader, SkeletonRows } from '@/components/ui';
import { useToast } from '@/components/toast';

const SUGGESTED_KEYS = ['maintenance_mode', 'signup_enabled', 'support_email', 'announcement'];

export default function SuperAdminSettingsPage() {
  const toast = useToast();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<PlatformSetting | null>(null);
  const [creating, setCreating] = useState(false);

  const settingsQuery = useQuery({
    queryKey: ['sa-settings'],
    queryFn: () => api<PlatformSetting[]>('/super-admin/settings'),
  });
  const settings = settingsQuery.data ?? [];

  return (
    <div>
      <PageHeader
        title="Platform settings"
        subtitle="Key-value configuration stored for the platform (feature flags, contact details, announcements)."
        actions={<button className="btn-primary" onClick={() => setCreating(true)}><Plus className="h-4 w-4" /> Add setting</button>}
      />

      {settingsQuery.isError && <ErrorBanner message={errorMessage(settingsQuery.error)} onRetry={() => settingsQuery.refetch()} />}

      <div className="card overflow-hidden">
        {settingsQuery.isLoading ? (
          <SkeletonRows rows={4} />
        ) : settings.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={<Settings className="h-5 w-5" />}
              title="No platform settings yet"
              description={'Store values as JSON, e.g. true, "support@queueless.app" or {"enabled": true}.'}
              action={<button className="btn-primary" onClick={() => setCreating(true)}><Plus className="h-4 w-4" /> Add setting</button>}
            />
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Key</th><th>Value</th><th>Updated</th><th /></tr></thead>
              <tbody>
                {settings.map((s) => (
                  <tr key={s.key}>
                    <td className="font-mono text-xs font-semibold text-ink">{s.key}</td>
                    <td className="max-w-[420px]"><code className="block truncate rounded-md bg-slate-100 px-2 py-1 font-mono text-[11px] text-slate-700" title={JSON.stringify(s.value)}>{JSON.stringify(s.value)}</code></td>
                    <td className="whitespace-nowrap text-xs text-slate-500">{formatDateTime(s.updatedAt)}</td>
                    <td className="text-right"><button className="btn-secondary btn-sm" onClick={() => setEditing(s)}>Edit</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="mt-3 text-xs text-slate-500">Values must be valid JSON. Strings need quotes, booleans and numbers do not.</p>

      {(editing || creating) && (
        <SettingModal
          setting={editing}
          existingKeys={settings.map((s) => s.key)}
          onClose={() => { setEditing(null); setCreating(false); }}
          onSaved={async () => {
            setEditing(null);
            setCreating(false);
            toast.success('Platform setting saved.');
            await qc.invalidateQueries({ queryKey: ['sa-settings'] });
          }}
          onError={(m) => toast.error(m)}
        />
      )}
    </div>
  );
}

function SettingModal({
  setting,
  existingKeys,
  onClose,
  onSaved,
  onError,
}: {
  setting: PlatformSetting | null;
  existingKeys: string[];
  onClose: () => void;
  onSaved: () => void;
  onError: (m: string) => void;
}) {
  const [key, setKey] = useState('');
  const [valueText, setValueText] = useState('true');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (setting) {
      setKey(setting.key);
      setValueText(JSON.stringify(setting.value, null, 2));
    } else {
      setKey('');
      setValueText('true');
    }
    setError(null);
  }, [setting]);

  async function save() {
    setError(null);
    const cleanKey = key.trim();
    if (!/^[a-z0-9_]{2,60}$/.test(cleanKey)) return setError('Key must be 2-60 characters: lowercase letters, digits or underscores.');
    let parsed: unknown;
    try {
      parsed = JSON.parse(valueText);
    } catch {
      return setError('Value must be valid JSON (e.g. true, "text", 42 or {"a": 1}).');
    }
    setBusy(true);
    try {
      await api('/super-admin/settings', { method: 'PUT', body: { key: cleanKey, value: parsed } });
      onSaved();
    } catch (err) {
      const m = errorMessage(err);
      setError(m);
      onError(m);
    } finally {
      setBusy(false);
    }
  }

  const suggestions = SUGGESTED_KEYS.filter((k) => !existingKeys.includes(k) && !setting);

  return (
    <Modal
      open
      onClose={onClose}
      title={setting ? `Edit setting · ${setting.key}` : 'Add platform setting'}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}><Save className="h-4 w-4" /> {busy ? 'Saving...' : 'Save setting'}</button></>}
    >
      {error && <ErrorBanner message={error} />}
      <div className="space-y-4">
        <div>
          <label className="label">Key</label>
          <input className="input font-mono" value={key} onChange={(e) => setKey(e.target.value.toLowerCase())} disabled={!!setting} placeholder="maintenance_mode" maxLength={60} />
          {suggestions.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {suggestions.map((k) => <button key={k} type="button" className="rounded-full bg-slate-100 px-2.5 py-1 font-mono text-[11px] text-slate-600 hover:bg-slate-200" onClick={() => setKey(k)}>{k}</button>)}
            </div>
          )}
        </div>
        <div>
          <label className="label">Value (JSON)</label>
          <textarea className="textarea font-mono text-xs" rows={5} value={valueText} onChange={(e) => setValueText(e.target.value)} spellCheck={false} />
        </div>
      </div>
    </Modal>
  );
}
