'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import type { AuthSessionResponse } from '@queueless/shared';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ErrorBanner, SkeletonRows } from '@/components/ui';

interface InviteInfo {
  organizationName: string;
  organizationLogoUrl: string | null;
  email: string;
  name: string;
  role: string;
  roleLabel: string;
  title: string | null;
  branches: string[];
}

export default function AcceptInvitePage() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? '';
  const router = useRouter();
  const { applySession } = useAuth();
  const inviteQuery = useQuery({
    queryKey: ['invite', token],
    queryFn: () => api<InviteInfo>(`/auth/invite/${encodeURIComponent(token)}`, { auth: false, org: false, retry: false }),
    enabled: Boolean(token),
  });
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (inviteQuery.data?.name) setName(inviteQuery.data.name);
  }, [inviteQuery.data]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setErrors({});
    try {
      const session = await api<AuthSessionResponse>('/auth/accept-invite', {
        method: 'POST',
        body: { token, name: name.trim(), password },
        auth: false,
        org: false,
      });
      applySession(session);
      router.replace('/dashboard');
    } catch (err) {
      setError(errorMessage(err));
      setErrors(fieldErrors(err));
    } finally {
      setBusy(false);
    }
  }

  if (inviteQuery.isLoading) {
    return <div className="card"><SkeletonRows rows={5} /></div>;
  }

  if (inviteQuery.isError) {
    return (
      <div className="card p-6 text-center sm:p-8">
        <h1 className="text-xl font-bold text-ink">Invitation unavailable</h1>
        <p className="mt-2 text-sm text-slate-500">{errorMessage(inviteQuery.error)} Ask your workspace owner to resend the invitation.</p>
        <Link href="/login" className="btn-primary mt-6 w-full">Go to sign in</Link>
      </div>
    );
  }

  const info = inviteQuery.data!;

  return (
    <div className="card p-6 sm:p-8">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-xl bg-brand-50 text-sm font-bold text-brand-300">
          {info.organizationLogoUrl ? <img src={info.organizationLogoUrl} alt="" className="h-full w-full object-cover" /> : info.organizationName.slice(0, 2).toUpperCase()}
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-brand-400">You&apos;re invited</p>
          <h1 className="text-xl font-bold text-ink">Join {info.organizationName}</h1>
        </div>
      </div>
      <p className="mt-4 text-sm text-slate-600">
        You&apos;ve been invited as <span className="font-semibold text-ink">{info.title || info.roleLabel}</span>
        {info.branches.length > 0 ? ` at ${info.branches.join(', ')}` : ''}. Set your name and a password to accept.
      </p>
      {error && <div className="mt-4"><ErrorBanner message={error} /></div>}
      <form onSubmit={submit} className="mt-6 space-y-4">
        <div>
          <label htmlFor="inv-email" className="label">Email</label>
          <input id="inv-email" className="input" value={info.email} disabled />
        </div>
        <div>
          <label htmlFor="inv-name" className="label">Your name</label>
          <input id="inv-name" required minLength={2} className="input" value={name} onChange={(e) => setName(e.target.value)} />
          {errors.name && <p className="mt-1 text-xs text-rose-600">{errors.name}</p>}
        </div>
        <div>
          <label htmlFor="inv-pass" className="label">Create a password</label>
          <input id="inv-pass" type="password" required minLength={8} className="input" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" autoComplete="new-password" />
          {errors.password && <p className="mt-1 text-xs text-rose-600">{errors.password}</p>}
        </div>
        <button disabled={busy} className="btn-primary w-full">{busy ? 'Joining...' : 'Accept invitation'}</button>
      </form>
      <p className="mt-5 text-center text-xs text-slate-400">Already accepted? <Link href="/login" className="font-semibold text-brand-400 hover:underline">Sign in</Link></p>
    </div>
  );
}
