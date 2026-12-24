'use client';

import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { BadgeCheck, MailWarning } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { ErrorBanner, Spinner } from '@/components/ui';

function VerifyInner() {
  const params = useSearchParams();
  const token = params.get('token') ?? '';
  const [state, setState] = useState<'idle' | 'working' | 'done' | 'error'>(token ? 'working' : 'idle');
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [devToken, setDevToken] = useState<string | null>(null);
  const [resendMsg, setResendMsg] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    api('/auth/verify-email', { method: 'POST', body: { token }, auth: false, org: false })
      .then(() => setState('done'))
      .catch((err) => {
        setError(errorMessage(err));
        setState('error');
      });
  }, [token]);

  async function resend(e: React.FormEvent) {
    e.preventDefault();
    setResendMsg(null);
    setError(null);
    try {
      const res = await api<{ ok: true; devToken?: string }>('/auth/resend-verification', { method: 'POST', body: { email: email.trim() }, auth: false, org: false });
      setResendMsg('If the account exists and is unverified, a fresh link has been sent.');
      if (res.devToken) setDevToken(res.devToken);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="card p-6 sm:p-8">
      {state === 'working' && (
        <div className="flex flex-col items-center py-8 text-center">
          <Spinner className="h-8 w-8" />
          <p className="mt-4 text-sm text-slate-500">Verifying your email...</p>
        </div>
      )}
      {state === 'done' && (
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600"><BadgeCheck className="h-6 w-6" /></div>
          <h1 className="mt-4 text-xl font-bold text-ink">Email verified</h1>
          <p className="mt-2 text-sm text-slate-500">Thanks! Your email address is now verified. You can continue using your dashboard.</p>
          <Link href="/dashboard" className="btn-primary mt-6 w-full">Go to dashboard</Link>
        </div>
      )}
      {(state === 'idle' || state === 'error') && (
        <>
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-amber-600"><MailWarning className="h-6 w-6" /></div>
          <h1 className="mt-4 text-center text-xl font-bold text-ink">{state === 'error' ? 'Link expired or invalid' : 'Verify your email'}</h1>
          <p className="mt-2 text-center text-sm text-slate-500">{state === 'error' ? error : 'Open the verification link from your inbox, or request a fresh one below.'}</p>
          {error && state === 'idle' && <div className="mt-4"><ErrorBanner message={error} /></div>}
          <form onSubmit={resend} className="mt-6 space-y-4">
            <div>
              <label htmlFor="ve-email" className="label">Email address</label>
              <input id="ve-email" type="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@business.com" />
            </div>
            <button className="btn-primary w-full">Resend verification email</button>
          </form>
          {resendMsg && <p className="mt-3 text-center text-xs text-emerald-600">{resendMsg}</p>}
          {devToken && (
            <div className="mt-4 rounded-xl border border-dashed border-brand-200 bg-brand-50/60 p-4 text-center">
              <p className="text-xs text-slate-600">Test mode: email delivery is simulated.</p>
              <Link href={`/verify-email?token=${encodeURIComponent(devToken)}`} className="btn-primary btn-sm mt-2">Open verification link</Link>
            </div>
          )}
          <p className="mt-6 text-center text-sm text-slate-500"><Link href="/login" className="font-semibold text-brand-400 hover:underline">Back to sign in</Link></p>
        </>
      )}
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={null}>
      <VerifyInner />
    </Suspense>
  );
}
