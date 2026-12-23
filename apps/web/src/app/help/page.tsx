'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, LifeBuoy, Mail, MessageCircle, Send, Smartphone, Ticket } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { CustomerFooter, CustomerHeader } from '@/components/customer-shell';
import { ErrorBanner, Spinner } from '@/components/ui';

const FAQS: Array<{ q: string; a: string }> = [
  {
    q: 'How do I join a queue?',
    a: 'Scan the QR code at the business or open the link they shared. Pick the service you need, enter your name and phone number, and accept the privacy notice. You will get a token immediately.',
  },
  {
    q: 'Do I need to install an app or create an account?',
    a: 'No. QueueLess works in your phone browser. There is no app to download and no account needed to join a queue or track a token.',
  },
  {
    q: 'How will I know when it is my turn?',
    a: 'Keep the ticket page open - it refreshes automatically with your position and estimated wait. If you opted in to WhatsApp or SMS, we also message you when you are a few spots away and again when your token is called.',
  },
  {
    q: 'What do the token statuses mean?',
    a: 'Waiting means you are in line. Called means staff have called your token - go to the counter shown. Serving means you are at the counter. Completed means your visit is done. Cancelled, Skipped, No-show and Expired are final states.',
  },
  {
    q: 'Can I cancel or leave the queue?',
    a: 'Yes. Open your ticket and tap "Cancel my token" while the status is Waiting or Called. This frees your spot for the next person.',
  },
  {
    q: 'I lost my ticket link. Can I find it again?',
    a: 'Open "My tickets" on the same phone and browser you used to join - tickets are saved there automatically. On a new device, paste the ticket link you received into "My tickets" to add it.',
  },
  {
    q: 'I run a business. How do I get QueueLess?',
    a: 'Create a free workspace from the pricing page. You can set up branches, services, counters, staff and TV displays in a few minutes. Paid plans unlock more branches, staff and customer messaging.',
  },
];

export default function HelpPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) return setError('Please enter your name.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setError('Please enter a valid email address.');
    if (message.trim().length < 10) return setError('Tell us a little more (at least 10 characters).');
    setBusy(true);
    try {
      await api('/public/contact', {
        method: 'POST',
        auth: false,
        org: false,
        body: {
          name: name.trim(),
          email: email.trim(),
          phone: phone.trim() || undefined,
          businessName: businessName.trim() || undefined,
          message: message.trim(),
          source: 'CONTACT',
        },
      });
      setSent(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-surface">
      <CustomerHeader />
      <main className="flex-1">
        <section className="border-b border-slate-200/70 bg-white">
          <div className="container-page py-10 sm:py-12">
            <span className="eyebrow"><LifeBuoy className="h-3.5 w-3.5" /> Help centre</span>
            <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">How can we help?</h1>
            <p className="mt-2 max-w-xl text-slate-600">Answers for customers using QueueLess, and a direct line to our team if you need a hand.</p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Link href="/my-tickets" className="btn-secondary btn-sm"><Ticket className="h-4 w-4" /> Track my tickets</Link>
              <a href="#contact" className="btn-primary btn-sm"><Send className="h-4 w-4" /> Contact us</a>
            </div>
          </div>
        </section>

        <div className="container-page grid gap-6 py-8 lg:grid-cols-5 lg:py-10">
          <div className="lg:col-span-3">
            <h2 className="mb-4 text-lg font-bold text-ink">Frequently asked questions</h2>
            <div className="space-y-3">
              {FAQS.map((f) => (
                <details key={f.q} className="card group p-0 open:shadow-md">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 font-semibold text-ink [&::-webkit-details-marker]:hidden">
                    {f.q}
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500 transition group-open:rotate-45">+</span>
                  </summary>
                  <p className="px-5 pb-4 text-sm leading-relaxed text-slate-600">{f.a}</p>
                </details>
              ))}
            </div>
          </div>

          <div id="contact" className="lg:col-span-2">
            <div className="card p-5 sm:p-6">
              {sent ? (
                <div className="py-6 text-center">
                  <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600"><CheckCircle2 className="h-6 w-6" /></span>
                  <h2 className="text-lg font-bold text-ink">Message sent</h2>
                  <p className="mt-1 text-sm text-slate-600">Thanks for reaching out. Our team will reply to <span className="font-semibold text-ink">{email}</span> as soon as possible.</p>
                  <button className="btn-secondary mt-5" onClick={() => { setSent(false); setMessage(''); }}>Send another message</button>
                </div>
              ) : (
                <>
                  <h2 className="text-lg font-bold text-ink">Contact us</h2>
                  <p className="mt-0.5 text-sm text-slate-500">Can&apos;t find what you need? Drop us a message.</p>
                  {error && <div className="mt-4"><ErrorBanner message={error} /></div>}
                  <form onSubmit={submit} className="mt-4 space-y-3.5">
                    <div><label className="label" htmlFor="help-name">Your name</label><input id="help-name" className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} autoComplete="name" /></div>
                    <div><label className="label" htmlFor="help-email">Email</label><input id="help-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={254} autoComplete="email" /></div>
                    <div className="grid grid-cols-2 gap-3">
                      <div><label className="label" htmlFor="help-phone">Phone <span className="font-normal text-slate-400">(optional)</span></label><input id="help-phone" className="input" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={24} autoComplete="tel" /></div>
                      <div><label className="label" htmlFor="help-business">Business <span className="font-normal text-slate-400">(optional)</span></label><input id="help-business" className="input" value={businessName} onChange={(e) => setBusinessName(e.target.value)} maxLength={120} /></div>
                    </div>
                    <div><label className="label" htmlFor="help-message">How can we help?</label><textarea id="help-message" className="textarea" rows={4} value={message} onChange={(e) => setMessage(e.target.value)} required minLength={10} maxLength={2000} placeholder="Tell us what happened or what you need help with..." /></div>
                    <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? <><Spinner className="h-4 w-4 !text-white" /> Sending...</> : <><Send className="h-4 w-4" /> Send message</>}</button>
                  </form>
                </>
              )}
            </div>

            <div className="card mt-4 space-y-3 p-5 text-sm">
              <p className="flex items-center gap-2 font-semibold text-ink"><MessageCircle className="h-4 w-4 text-brand-500" /> For businesses</p>
              <p className="text-xs text-slate-500">Already using QueueLess? Raise a ticket from <span className="font-medium text-ink">Dashboard → Help & support</span> to keep the conversation in your workspace.</p>
              <div className="grid gap-2 text-xs text-slate-600">
                <span className="inline-flex items-center gap-2"><Mail className="h-3.5 w-3.5 text-slate-400" /> Replies come to your email inbox</span>
                <span className="inline-flex items-center gap-2"><Smartphone className="h-3.5 w-3.5 text-slate-400" /> Include your ticket number if you have one</span>
              </div>
            </div>
          </div>
        </div>
      </main>
      <CustomerFooter />
    </div>
  );
}
