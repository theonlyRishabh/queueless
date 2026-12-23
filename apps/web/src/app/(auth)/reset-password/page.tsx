'use client';

import Link from 'next/link';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2 } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { ErrorBanner } from '@/components/ui';

function ResetInner() {
  const params = useSearchParams();
  const token = params.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api('/auth/reset-password', { method: 'POST', body: { token, password }, auth: false, org: false });
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <div className="card p-6 text-center sm:p-8">
        <h1 className="text-xl font-bold text-ink">Missing reset link</h1>
        <p className="mt-2 text-sm text-slate-500">Open the reset link from your email, or request a new one.</p>
        <Link href="/forgot-password" className="btn-primary mt-5 w-full">Request a new link</Link>
      </div>
    );
  }

  return (
    <div className="card p-6 sm:p-8">
      {done ? (
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600"><CheckCircle2 className="h-6 w-6" /></div>
          <h1 className="mt-4 text-xl font-bold text-ink">Password updated</h1>
          <p className="mt-2 text-sm text-slate-500">Your password has been changed and existing sessions were signed out.</p>
          <Link href="/login" className="btn-primary mt-6 w-full">Sign in with your new password</Link>
        </div>
      ) : (
        <>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Set a new password</h1>
          <p className="mt-1 text-sm text-slate-500">Choose a strong password you haven&apos;t used before.</p>
          {error && <div className="mt-4"><ErrorBanner message={error} /></div>}
          <form onSubmit={submit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="rp-pass" className="label">New password</label>
              <input id="rp-pass" type="password" required minLength={8} className="input" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" placeholder="At least 8 characters" />
            </div>
            <div>
              <label htmlFor="rp-confirm" className="label">Confirm new password</label>
              <input id="rp-confirm" type="password" required minLength={8} className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" placeholder="Repeat your password" />
            </div>
            <button disabled={busy} className="btn-primary w-full">{busy ? 'Updating...' : 'Update password'}</button>
          </form>
        </>
      )}
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetInner />
    </Suspense>
  );
}
