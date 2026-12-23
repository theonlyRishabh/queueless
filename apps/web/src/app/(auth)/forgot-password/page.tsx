'use client';

import Link from 'next/link';
import { useState } from 'react';
import { MailCheck } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { ErrorBanner } from '@/components/ui';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [devToken, setDevToken] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ ok: true; devToken?: string }>('/auth/forgot-password', { method: 'POST', body: { email: email.trim() }, auth: false, org: false });
      setDevToken(res.devToken ?? null);
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card p-6 sm:p-8">
      {done ? (
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600"><MailCheck className="h-5 w-5" /></div>
          <h1 className="mt-4 text-xl font-bold text-ink">Check your inbox</h1>
          <p className="mt-2 text-sm text-slate-500">If an account exists for <span className="font-semibold text-ink">{email}</span>, we&apos;ve sent a link to reset your password. The link expires in 30 minutes.</p>
          {devToken && (
            <div className="mt-5 rounded-xl border border-dashed border-brand-200 bg-brand-50/60 p-4 text-left">
              <p className="text-xs font-semibold uppercase tracking-wider text-brand-700">Test mode</p>
              <p className="mt-1 text-xs text-slate-600">Email delivery is simulated. Use this link directly:</p>
              <Link href={`/reset-password?token=${encodeURIComponent(devToken)}`} className="btn-primary btn-sm mt-3 w-full">Open reset link</Link>
            </div>
          )}
          <Link href="/login" className="btn-secondary mt-6 w-full">Back to sign in</Link>
        </div>
      ) : (
        <>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Forgot your password?</h1>
          <p className="mt-1 text-sm text-slate-500">Enter the email you registered with and we&apos;ll send you a secure reset link.</p>
          {error && <div className="mt-4"><ErrorBanner message={error} /></div>}
          <form onSubmit={submit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="fp-email" className="label">Email address</label>
              <input id="fp-email" type="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@business.com" />
            </div>
            <button disabled={busy} className="btn-primary w-full">{busy ? 'Sending...' : 'Send reset link'}</button>
          </form>
          <p className="mt-6 text-center text-sm text-slate-500">Remembered it? <Link href="/login" className="font-semibold text-brand-600 hover:underline">Sign in</Link></p>
        </>
      )}
    </div>
  );
}
