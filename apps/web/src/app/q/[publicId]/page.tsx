'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, BellRing, CheckCircle2, Clock, MapPin, ShieldCheck, Ticket, Users } from 'lucide-react';
import type { PublicJoinInfo } from '@queueless/shared';
import { api, errorMessage } from '@/lib/api';
import { saveTicketRef } from '@/lib/format';
import { CustomerFooter, CustomerHeader } from '@/components/customer-shell';
import { ErrorBanner, Spinner } from '@/components/ui';

interface JoinResponse {
  publicId: string;
  tokenNumber: string;
  accessKey?: string;
  ticket?: unknown;
}

export default function QueueJoinPage() {
  const params = useParams();
  const router = useRouter();
  const publicId = String(params.publicId);
  const idempotencyKey = useRef<string>(typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `join-${Date.now()}-${Math.random().toString(36).slice(2)}`);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [whatsapp, setWhatsapp] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joined, setJoined] = useState<JoinResponse | null>(null);

  const infoQuery = useQuery({
    queryKey: ['public-queue', publicId],
    queryFn: () => api<PublicJoinInfo>(`/public/queues/${encodeURIComponent(publicId)}`, { auth: false, org: false }),
    retry: false,
  });

  const info = infoQuery.data;
  const service = info?.services.find((s) => s.queuePublicId === publicId);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) return setError('Please enter your name.');
    if (info?.requirePhone && phone.replace(/\D/g, '').length < 8) return setError('Please enter a valid phone number so we can notify you when it is your turn.');
    if (!consent) return setError('Please accept the privacy notice to join the queue.');
    setBusy(true);
    try {
      const res = await api<JoinResponse>(`/public/queues/${encodeURIComponent(publicId)}/join`, {
        method: 'POST',
        auth: false,
        org: false,
        body: {
          customerName: name.trim(),
          customerPhone: phone.trim() || undefined,
          customerEmail: email.trim() || undefined,
          consent: true,
          whatsappConsent: whatsapp && !!phone.trim(),
          idempotencyKey: idempotencyKey.current,
        },
      });
      if (res.accessKey) {
        saveTicketRef({ publicId: res.publicId, key: res.accessKey, tokenNumber: res.tokenNumber, serviceName: service?.name, organizationName: info?.organization.name });
        router.push(`/ticket/${res.publicId}`);
        return;
      }
      setJoined(res);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (infoQuery.isLoading) {
    return (
      <div className="flex min-h-screen flex-col bg-surface">
        <CustomerHeader />
        <main className="flex flex-1 items-center justify-center"><Spinner className="h-7 w-7" /></main>
      </div>
    );
  }

  if (infoQuery.isError || !info || !service) {
    return (
      <div className="flex min-h-screen flex-col bg-surface">
        <CustomerHeader />
        <main className="container-page flex flex-1 items-center justify-center py-16">
          <div className="card max-w-md p-8 text-center">
            <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600"><Ticket className="h-6 w-6" /></span>
            <h1 className="text-xl font-bold text-ink">Queue not available</h1>
            <p className="mt-2 text-sm text-slate-600">{infoQuery.isError ? errorMessage(infoQuery.error) : 'This service is no longer accepting online tokens.'}</p>
            <div className="mt-5 flex justify-center gap-2">
              <Link href={`/join/${info?.branch.publicId ?? ''}`} className="btn-secondary"><ArrowLeft className="h-4 w-4" /> All services</Link>
              <Link href="/help" className="btn-primary">Get help</Link>
            </div>
          </div>
        </main>
        <CustomerFooter />
      </div>
    );
  }

  const brand = info.organization.brandColor || '#3565F2';
  const open = service.queueStatus === 'OPEN';
  const address = [info.branch.addressLine, info.branch.city, info.branch.state].filter(Boolean).join(', ');

  if (joined) {
    return (
      <div className="flex min-h-screen flex-col bg-surface">
        <CustomerHeader />
        <main className="container-page flex flex-1 items-center justify-center py-14">
          <div className="card w-full max-w-md p-8 text-center">
            <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600"><CheckCircle2 className="h-7 w-7" /></span>
            <h1 className="text-xl font-bold text-ink">You&apos;re in the queue!</h1>
            <p className="mt-1 text-sm text-slate-600">Your token for {service.name}</p>
            <p className="my-5 text-5xl font-extrabold tracking-tight" style={{ color: brand }}>{joined.tokenNumber}</p>
            <p className="text-sm text-slate-600">Your ticket link was opened in this window. Keep this page open or check <Link href="/my-tickets" className="font-semibold text-brand-400 hover:underline">My tickets</Link> on the same device.</p>
            <Link href={`/ticket/${joined.publicId}`} className="btn-primary mt-5 w-full" style={{ background: brand }}>Track my token</Link>
          </div>
        </main>
        <CustomerFooter />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-surface">
      <CustomerHeader />
      <main className="flex-1">
        <div className="border-b border-slate-200/70 bg-panel">
          <div className="container-page flex flex-wrap items-center justify-between gap-3 py-4">
            <div className="flex min-w-0 items-center gap-3">
              <Link href={`/join/${info.branch.publicId}`} className="btn-ghost btn-sm shrink-0"><ArrowLeft className="h-4 w-4" /> Back</Link>
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-slate-500">{info.organization.name} · {info.branch.name}</p>
                <h1 className="truncate text-lg font-bold text-ink">{service.name}</h1>
              </div>
            </div>
            <span className={`badge ${open ? 'badge-green' : service.queueStatus === 'PAUSED' ? 'badge-amber' : 'badge-slate'}`}>{open ? 'Open now' : service.queueStatus === 'PAUSED' ? 'Paused' : 'Closed'}</span>
          </div>
        </div>

        <div className="container-page grid gap-6 py-6 lg:grid-cols-5 lg:py-10">
          <div className="space-y-5 lg:col-span-3">
            <div className="card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 p-5" style={{ background: `linear-gradient(135deg, ${brand}12, transparent)` }}>
                <div>
                  <p className="text-sm font-semibold text-ink">{service.name}</p>
                  {service.description && <p className="mt-0.5 text-sm text-slate-600">{service.description}</p>}
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500"><MapPin className="h-3.5 w-3.5" /> {address} · {info.branch.name}</p>
                </div>
                <div className="flex gap-2">
                  <div className="rounded-xl bg-panel px-3.5 py-2.5 text-center shadow-sm ring-1 ring-slate-100">
                    <p className="text-lg font-extrabold leading-tight text-ink">{service.waitingCount}</p>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Waiting</p>
                  </div>
                  <div className="rounded-xl bg-panel px-3.5 py-2.5 text-center shadow-sm ring-1 ring-slate-100">
                    <p className="text-lg font-extrabold leading-tight text-ink">{service.waitingCount === 0 ? '0' : `${service.eta.minMinutes}-${service.eta.maxMinutes}`}</p>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Min wait</p>
                  </div>
                </div>
              </div>
            </div>

            <form onSubmit={submit} className="card p-5 sm:p-6">
              <h2 className="text-lg font-bold text-ink">Your details</h2>
              <p className="mt-0.5 text-sm text-slate-500">We only use these to send updates about your token.</p>
              {error && <div className="mt-4"><ErrorBanner message={error} /></div>}
              <div className="mt-4 space-y-4">
                <div>
                  <label className="label" htmlFor="join-name">Full name</label>
                  <input id="join-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Priya Sharma" autoComplete="name" required maxLength={80} />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="label" htmlFor="join-phone">Phone number {info.requirePhone ? <span className="text-rose-500">*</span> : <span className="font-normal text-slate-400">(optional)</span>}</label>
                    <input id="join-phone" className="input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" inputMode="tel" autoComplete="tel" required={info.requirePhone} maxLength={24} />
                  </div>
                  <div>
                    <label className="label" htmlFor="join-email">Email <span className="font-normal text-slate-400">(optional)</span></label>
                    <input id="join-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" maxLength={254} />
                  </div>
                </div>

                {phone.trim() && (
                  <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 p-3 text-sm">
                    <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-400" checked={whatsapp} onChange={(e) => setWhatsapp(e.target.checked)} />
                    <span><span className="font-medium text-ink">Send updates on WhatsApp</span><span className="block text-xs text-slate-500">Get a message when you&apos;re a few spots away and when it&apos;s your turn.</span></span>
                  </label>
                )}

                <label className="flex cursor-pointer items-start gap-2.5 text-sm text-slate-600">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-400" checked={consent} onChange={(e) => setConsent(e.target.checked)} required />
                  <span>I agree to QueueLess processing my details to manage my place in this queue, as described in the <Link href="/privacy" className="font-semibold text-brand-400 hover:underline" target="_blank">privacy policy</Link>.</span>
                </label>
              </div>

              {!open && (
                <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                  {service.queueStatus === 'PAUSED' ? 'This queue is temporarily paused by the business. Please check back in a few minutes or ask the front desk.' : 'This queue is currently closed. Online joining will reopen when the business starts accepting tokens again.'}
                </div>
              )}

              <button type="submit" className="btn-primary mt-5 w-full !py-3 text-base" style={{ background: brand }} disabled={busy || !open || !consent}>
                {busy ? <><Spinner className="h-5 w-5 !text-white" /> Reserving your spot...</> : <><Ticket className="h-5 w-5" /> Get my token</>}
              </button>
              <p className="mt-3 flex items-center justify-center gap-1.5 text-center text-xs text-slate-500"><ShieldCheck className="h-3.5 w-3.5" /> No payment required. You&apos;ll see your position immediately.</p>
            </form>
          </div>

          <aside className="space-y-4 lg:col-span-2">
            <div className="card p-5">
              <h3 className="font-bold text-ink">How it works</h3>
              <ol className="mt-4 space-y-4">
                {[
                  { icon: <Ticket className="h-4 w-4" />, title: 'Get your token', text: 'Join from your phone in seconds - no app needed.' },
                  { icon: <BellRing className="h-4 w-4" />, title: 'Track your position live', text: 'See how many people are ahead and your estimated wait time.' },
                  { icon: <CheckCircle2 className="h-4 w-4" />, title: 'Arrive when it\'s your turn', text: 'We alert you before your token is called so you don\'t have to wait in line.' },
                ].map((step, i) => (
                  <li key={step.title} className="flex gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-sm font-bold" style={{ background: `${brand}18`, color: brand }}>{i + 1}</span>
                    <div>
                      <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">{step.title}</p>
                      <p className="text-xs text-slate-500">{step.text}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            <div className="card flex items-start gap-3 p-5 text-sm">
              <Users className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
              <p className="text-slate-600">Already have a token? <Link href="/my-tickets" className="font-semibold text-brand-400 hover:underline">See my tickets</Link> on this device.</p>
            </div>
            <div className="card flex items-start gap-3 p-5 text-sm">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
              <p className="text-slate-600">Estimated wait is based on current queue activity and updates automatically. Please reach the branch when you&apos;re within 3 tokens of your turn.</p>
            </div>
          </aside>
        </div>
      </main>
      <CustomerFooter />
    </div>
  );
}
