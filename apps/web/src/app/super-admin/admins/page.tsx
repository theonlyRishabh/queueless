'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, ShieldCheck, UserPlus } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import type { PlatformAdmin } from '@/lib/platform';
import { EmptyState, ErrorBanner, Modal, PageHeader, SkeletonRows } from '@/components/ui';
import { useToast } from '@/components/toast';

export default function SuperAdminAdminsPage() {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [grantOpen, setGrantOpen] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<PlatformAdmin | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const adminsQuery = useQuery({ queryKey: ['sa-admins'], queryFn: () => api<PlatformAdmin[]>('/super-admin/admins') });
  const admins = adminsQuery.data ?? [];

  async function revoke() {
    if (!revokeTarget) return;
    setBusy(revokeTarget.userId);
    try {
      await api(`/super-admin/admins/${revokeTarget.userId}`, { method: 'DELETE' });
      toast.success(`${revokeTarget.name} is no longer a platform admin.`);
      setRevokeTarget(null);
      await qc.invalidateQueries({ queryKey: ['sa-admins'] });
      await refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <PageHeader
        title="Platform admins"
        subtitle="People who can access this super admin console."
        actions={
          <>
            <button className="btn-secondary" onClick={() => setGrantOpen(true)}><UserPlus className="h-4 w-4" /> Grant existing user</button>
            <button className="btn-primary" onClick={() => setCreateOpen(true)}><Plus className="h-4 w-4" /> New admin</button>
          </>
        }
      />

      {adminsQuery.isError && <ErrorBanner message={errorMessage(adminsQuery.error)} onRetry={() => adminsQuery.refetch()} />}

      <div className="card overflow-hidden">
        {adminsQuery.isLoading ? (
          <SkeletonRows rows={4} />
        ) : admins.length === 0 ? (
          <div className="p-4"><EmptyState icon={<ShieldCheck className="h-5 w-5" />} title="No platform admins" description="Add someone to help manage the platform." /></div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Admin</th><th>Email</th><th>Added</th><th /></tr></thead>
              <tbody>
                {admins.map((a) => (
                  <tr key={a.userId}>
                    <td>
                      <p className="font-semibold text-ink">{a.name}{a.userId === user?.id && <span className="badge-brand ml-2">You</span>}</p>
                    </td>
                    <td className="text-xs text-slate-600">{a.email}</td>
                    <td className="whitespace-nowrap text-xs text-slate-500">{formatDate(a.createdAt)}</td>
                    <td className="text-right">
                      <button className="btn-ghost btn-sm text-rose-600" disabled={a.userId === user?.id || busy === a.userId} onClick={() => setRevokeTarget(a)}>Revoke access</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {createOpen && (
        <CreateAdminModal
          onClose={() => setCreateOpen(false)}
          onCreated={async () => {
            setCreateOpen(false);
            toast.success('Platform admin created.');
            await qc.invalidateQueries({ queryKey: ['sa-admins'] });
          }}
          onError={(m) => toast.error(m)}
        />
      )}

      {grantOpen && (
        <GrantAdminModal
          onClose={() => setGrantOpen(false)}
          onGranted={async () => {
            setGrantOpen(false);
            toast.success('Admin access granted.');
            await qc.invalidateQueries({ queryKey: ['sa-admins'] });
          }}
          onError={(m) => toast.error(m)}
        />
      )}

      <Modal
        open={!!revokeTarget}
        onClose={() => setRevokeTarget(null)}
        title={revokeTarget ? `Revoke admin access for ${revokeTarget.name}?` : 'Revoke access'}
        size="sm"
        footer={<><button className="btn-secondary" onClick={() => setRevokeTarget(null)}>Cancel</button><button className="btn-danger" disabled={!!busy} onClick={revoke}>{busy ? 'Revoking...' : 'Revoke access'}</button></>}
      >
        <p className="text-sm text-slate-600">{revokeTarget?.email} will immediately lose access to the super admin console. Their regular business and customer accounts are not affected.</p>
      </Modal>
    </div>
  );
}

function CreateAdminModal({ onClose, onCreated, onError }: { onClose: () => void; onCreated: () => void; onError: (m: string) => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setError(null);
    if (name.trim().length < 2) return setError('Enter the admin name.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setError('Enter a valid email.');
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return setError('Password must be 8+ characters with a letter and a number.');
    setBusy(true);
    try {
      await api('/super-admin/admins', { method: 'POST', body: { name: name.trim(), email: email.trim(), password } });
      onCreated();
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
      title="Create platform admin"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={submit}>{busy ? 'Creating...' : 'Create admin'}</button></>}
    >
      {error && <ErrorBanner message={error} />}
      <div className="space-y-4">
        <div><label className="label">Full name</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></div>
        <div><label className="label">Email</label><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div><label className="label">Temporary password</label><input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} /><p className="mt-1 text-xs text-slate-500">Share it securely. They can change it after signing in.</p></div>
      </div>
    </Modal>
  );
}

function GrantAdminModal({ onClose, onGranted, onError }: { onClose: () => void; onGranted: () => void; onError: (m: string) => void }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setError(null);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setError('Enter a valid email.');
    setBusy(true);
    try {
      await api('/super-admin/admins/grant', { method: 'POST', body: { email: email.trim() } });
      onGranted();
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
      title="Grant admin access"
      size="sm"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={submit}>{busy ? 'Granting...' : 'Grant access'}</button></>}
    >
      {error && <ErrorBanner message={error} />}
      <p className="mb-3 text-sm text-slate-600">Promote an existing QueueLess user to platform administrator. They must already have a verified account.</p>
      <label className="label">User email</label>
      <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="person@example.com" />
    </Modal>
  );
}
