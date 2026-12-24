'use client';

import { useState } from 'react';
import { Mail, MapPin, MessageSquare, Phone } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { ErrorBanner } from '@/components/ui';

export default function ContactPage() {
  const [form, setForm] = useState({ name: '', email: '', phone: '', subject: '', message: '' });
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/public/contact', {
        method: 'POST',
        body: { name: form.name, email: form.email, phone: form.phone || undefined, subject: form.subject, message: form.message },
        auth: false,
        org: false,
      });
      setSent(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="py-14">
      <div className="container-page grid gap-10 lg:grid-cols-[0.9fr_1.1fr]">
        <div>
          <span className="eyebrow">Contact</span>
          <h1 className="mt-4 text-4xl font-extrabold tracking-tight text-ink">Let&apos;s talk about your queue</h1>
          <p className="mt-4 text-slate-600">Planning a multi-branch rollout, need a custom integration or just want a walkthrough? Our team usually replies within one business day.</p>
          <div className="mt-8 space-y-4 text-sm">
            <div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-400"><Mail className="h-5 w-5" /></span><div><p className="font-semibold text-ink">Email us</p><p className="text-slate-500">hello@queueless.app</p></div></div>
            <div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-400"><Phone className="h-5 w-5" /></span><div><p className="font-semibold text-ink">Call us</p><p className="text-slate-500">+91 98765 43210 · Mon-Sat, 10am-7pm IST</p></div></div>
            <div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-400"><MapPin className="h-5 w-5" /></span><div><p className="font-semibold text-ink">Visit us</p><p className="text-slate-500">Sonipat, Haryana, India</p></div></div>
            <div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-400"><MessageSquare className="h-5 w-5" /></span><div><p className="font-semibold text-ink">Already a customer?</p><p className="text-slate-500">Raise a support ticket from your dashboard for fastest help.</p></div></div>
          </div>
        </div>

        <div className="card p-6 sm:p-8">
          {sent ? (
            <div className="flex h-full flex-col items-center justify-center py-12 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600"><MessageSquare className="h-6 w-6" /></div>
              <h2 className="mt-4 text-xl font-bold text-ink">Message received</h2>
              <p className="mt-2 max-w-sm text-sm text-slate-600">Thanks for reaching out, {form.name.split(' ')[0]}. Our team will get back to you at {form.email} shortly.</p>
              <button className="btn-secondary mt-6" onClick={() => { setSent(false); setForm({ name: '', email: '', phone: '', subject: '', message: '' }); }}>Send another message</button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <ErrorBanner message={error} />
              <div className="grid gap-4 sm:grid-cols-2">
                <div><label className="label" htmlFor="c-name">Full name</label><input id="c-name" required minLength={2} className="input" value={form.name} onChange={set('name')} placeholder="Anita Sharma" /></div>
                <div><label className="label" htmlFor="c-email">Work email</label><input id="c-email" type="email" required className="input" value={form.email} onChange={set('email')} placeholder="anita@clinic.in" /></div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div><label className="label" htmlFor="c-phone">Phone (optional)</label><input id="c-phone" className="input" value={form.phone} onChange={set('phone')} placeholder="+91 98765 43210" /></div>
                <div><label className="label" htmlFor="c-subject">Subject</label><input id="c-subject" required minLength={2} className="input" value={form.subject} onChange={set('subject')} placeholder="Multi-branch rollout" /></div>
              </div>
              <div><label className="label" htmlFor="c-message">How can we help?</label><textarea id="c-message" required minLength={10} className="textarea" rows={5} value={form.message} onChange={set('message')} placeholder="Tell us about your business, branches and what you want to solve..." /></div>
              <button type="submit" disabled={busy} className="btn-primary w-full">{busy ? 'Sending...' : 'Send message'}</button>
              <p className="text-center text-xs text-slate-400">By submitting, you agree to our privacy policy.</p>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
