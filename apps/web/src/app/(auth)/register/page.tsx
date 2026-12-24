'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { AuthSessionResponse } from '@queueless/shared';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ErrorBanner } from '@/components/ui';

export default function RegisterPage() {
  const router = useRouter();
  const { applySession } = useAuth();
  const [accountType, setAccountType] = useState<'business' | 'customer'>('business');
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '', businessName: '', businessCategory: 'Clinic' });
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setErrors({});
    try {
      const body: Record<string, unknown> = {
        accountType,
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
      };
      if (form.phone.trim()) body.phone = form.phone.trim();
      if (accountType === 'business') {
        body.businessName = form.businessName.trim();
        body.businessCategory = form.businessCategory;
      }
      const session = await api<AuthSessionResponse>('/auth/register', { method: 'POST', body, auth: false, org: false });
      applySession(session);
      router.replace(accountType === 'business' && session.memberships.length > 0 ? '/onboarding' : '/my-tickets');
    } catch (err) {
      setError(errorMessage(err));
      setErrors(fieldErrors(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card p-6 sm:p-8">
      <h1 className="text-2xl font-bold tracking-tight text-ink">Create your account</h1>
      <p className="mt-1 text-sm text-slate-500">Free forever plan. No credit card required.</p>

      <div className="mt-5 grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
        <button type="button" onClick={() => setAccountType('business')} className={`rounded-lg px-3 py-2 text-sm font-semibold transition ${accountType === 'business' ? 'bg-brand-500 text-white shadow-sm' : 'text-slate-500 hover:text-ink'}`}>I run a business</button>
        <button type="button" onClick={() => setAccountType('customer')} className={`rounded-lg px-3 py-2 text-sm font-semibold transition ${accountType === 'customer' ? 'bg-brand-500 text-white shadow-sm' : 'text-slate-500 hover:text-ink'}`}>I&apos;m a customer</button>
      </div>

      {error && <div className="mt-4"><ErrorBanner message={error} /></div>}

      <form onSubmit={submit} className="mt-5 space-y-4">
        <div>
          <label htmlFor="reg-name" className="label">Full name</label>
          <input id="reg-name" required minLength={2} className="input" value={form.name} onChange={set('name')} placeholder="Anita Sharma" autoComplete="name" />
          {errors.name && <p className="mt-1 text-xs text-rose-600">{errors.name}</p>}
        </div>
        {accountType === 'business' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="reg-business" className="label">Business name</label>
              <input id="reg-business" required minLength={2} className="input" value={form.businessName} onChange={set('businessName')} placeholder="City Care Clinic" autoComplete="organization" />
              {errors.businessName && <p className="mt-1 text-xs text-rose-600">{errors.businessName}</p>}
            </div>
            <div>
              <label htmlFor="reg-category" className="label">Category</label>
              <select id="reg-category" className="select" value={form.businessCategory} onChange={set('businessCategory')}>
                {['Clinic', 'Salon & Spa', 'Bank & Finance', 'Government Services', 'Restaurant', 'Repair & Service', 'Education', 'Retail', 'Other'].map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="reg-email" className="label">Email address</label>
            <input id="reg-email" type="email" required className="input" value={form.email} onChange={set('email')} placeholder="you@business.com" autoComplete="email" />
            {errors.email && <p className="mt-1 text-xs text-rose-600">{errors.email}</p>}
          </div>
          <div>
            <label htmlFor="reg-phone" className="label">Phone {accountType === 'business' ? '' : '(optional)'}</label>
            <input id="reg-phone" required={accountType === 'business'} className="input" value={form.phone} onChange={set('phone')} placeholder="+91 98765 43210" autoComplete="tel" />
            {errors.phone && <p className="mt-1 text-xs text-rose-600">{errors.phone}</p>}
          </div>
        </div>
        <div>
          <label htmlFor="reg-password" className="label">Password</label>
          <input id="reg-password" type="password" required minLength={8} className="input" value={form.password} onChange={set('password')} placeholder="At least 8 characters" autoComplete="new-password" />
          {errors.password ? <p className="mt-1 text-xs text-rose-600">{errors.password}</p> : <p className="mt-1 text-xs text-slate-400">Use 8+ characters with a letter and a number.</p>}
        </div>
        <button type="submit" disabled={busy} className="btn-primary w-full">{busy ? 'Creating account...' : accountType === 'business' ? 'Create my workspace' : 'Create customer account'}</button>
      </form>

      <p className="mt-6 text-center text-sm text-slate-500">
        Already have an account? <Link href="/login" className="font-semibold text-brand-400 hover:underline">Sign in</Link>
      </p>
    </div>
  );
}
