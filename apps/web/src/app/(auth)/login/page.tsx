'use client';

import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { UserRound } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/api';
import { ErrorBanner } from '@/components/ui';

function LoginInner() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get('next');
  const { login, user, loading } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const manualRedirect = useRef(false);

  useEffect(() => {
    if (!loading && user && !manualRedirect.current) {
      router.replace(next ?? '/dashboard');
    }
  }, [user, loading, next, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    manualRedirect.current = true;
    try {
      const session = await login(email.trim(), password);
      const dest = next ?? (session.memberships.length > 0 ? '/dashboard' : '/my-tickets');
      router.replace(dest);
    } catch (err) {
      manualRedirect.current = false;
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card p-6 sm:p-8">
      <h1 className="text-2xl font-bold tracking-tight text-ink">Welcome back</h1>
      <p className="mt-1 text-sm text-slate-500">Sign in to manage your queues or track your tickets.</p>
      {error && <div className="mt-4"><ErrorBanner message={error} /></div>}
      <form onSubmit={submit} className="mt-6 space-y-4">
        <div>
          <label htmlFor="login-email" className="label">Email address</label>
          <input id="login-email" type="email" autoComplete="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@business.com" />
        </div>
        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="login-password" className="label">Password</label>
            <Link href="/forgot-password" className="mb-1.5 text-xs font-semibold text-brand-400 hover:underline">Forgot password?</Link>
          </div>
          <input id="login-password" type="password" autoComplete="current-password" required className="input" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter your password" />
        </div>
        <button type="submit" disabled={busy} className="btn-primary w-full">{busy ? 'Signing in...' : 'Sign in'}</button>
      </form>

      <p className="mt-6 text-center text-sm text-slate-500">
        New to QueueLess? <Link href="/register" className="font-semibold text-brand-400 hover:underline">Create your workspace</Link>
      </p>
      <p className="mt-3 text-center text-xs text-slate-400">
        <Link href="/my-tickets" className="inline-flex items-center gap-1 hover:text-slate-600"><UserRound className="h-3.5 w-3.5" /> Looking for your ticket? View my tickets</Link>
      </p>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginInner />
    </Suspense>
  );
}
