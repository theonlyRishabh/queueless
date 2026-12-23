'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  BarChart3,
  Bell,
  CheckCircle2,
  Clock,
  MonitorPlay,
  QrCode,
  Smartphone,
  Sparkles,
  Timer,
  Users,
} from 'lucide-react';

const stats = [
  { value: '58%', label: 'shorter perceived wait' },
  { value: '3.2x', label: 'faster check-in' },
  { value: '0', label: 'app installs for customers' },
  { value: '99.9%', label: 'live queue uptime' },
];

const features = [
  {
    icon: QrCode,
    title: 'QR & link check-in',
    body: 'Customers scan a poster or tap a link, pick a service and get a digital token in seconds. No app to download, no account required.',
  },
  {
    icon: Timer,
    title: 'Honest wait estimates',
    body: 'Wait times recalculate after every call using live queue length, service pace and your historical service durations.',
  },
  {
    icon: Users,
    title: 'A console built for the front desk',
    body: 'One screen to call next, start, complete, re-call or skip tokens across multiple counters. Keyboard friendly and instant.',
  },
  {
    icon: MonitorPlay,
    title: 'TV displays that stay in sync',
    body: 'Turn any browser or smart TV into a waiting-room display with your branding, now-serving tokens and optional voice announcements.',
  },
  {
    icon: Bell,
    title: 'Notifications that actually arrive',
    body: 'WhatsApp, SMS and email updates when a token is created, approaching, called or when the queue is paused or closed.',
  },
  {
    icon: BarChart3,
    title: 'Analytics for better staffing',
    body: 'Track footfall, peak hours, service times, no-shows and abandonment across branches. Export CSVs in one click.',
  },
];

const steps = [
  { n: '01', title: 'Set up your branch', body: 'Add your business, branch, services and counters. Bring your own logo and brand colour.', icon: Sparkles },
  { n: '02', title: 'Share your queue link', body: 'Print the QR poster at reception, share on WhatsApp or embed the link in your bio.', icon: Smartphone },
  { n: '03', title: 'Call customers when ready', body: 'Staff call the next token, customers watch live progress from anywhere and walk in on time.', icon: CheckCircle2 },
];

const personas = [
  {
    tag: 'For customers',
    title: 'Wait anywhere, arrive on time',
    points: ['Join from a QR scan in 15 seconds', 'Track position and ETA live from the phone', 'Get notified before the turn is called', 'Cancel with one tap if plans change'],
    href: '/join/citycare-sonipat',
    cta: 'Try the customer portal',
    accent: 'from-brand-500 to-brand-700',
  },
  {
    tag: 'For staff',
    title: 'Busy desks, calmer queues',
    points: ['Call next token per counter', 'Start, complete, skip or recall in one tap', 'Walk-ins and appointments in one list', 'Pause or close queues with clear reasons'],
    href: '/login',
    cta: 'Open the staff console',
    accent: 'from-teal-500 to-emerald-600',
  },
  {
    tag: 'For owners & managers',
    title: 'Every branch, one live view',
    points: ['Live overview of wait times and load', 'Staff roles, permissions and branch scope', 'Plan limits, billing and invoices', 'Peak-hour and service-level analytics'],
    href: '/register',
    cta: 'Create your workspace',
    accent: 'from-slate-800 to-slate-950',
  },
];

const industries = ['Clinics & diagnostics', 'Salons & spas', 'Banks & NBFCs', 'Government service centres', 'Restaurants & cafes', 'Repair & service centres', 'Educational institutes', 'Retail stores'];

export default function LandingPage() {
  return (
    <>
      <section className="relative overflow-hidden bg-gradient-to-b from-brand-50/70 via-white to-white">
        <div className="pointer-events-none absolute inset-0 bg-grid opacity-60 [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" />
        <div className="pointer-events-none absolute -left-32 top-10 h-72 w-72 rounded-full bg-brand-300/30 blur-3xl" />
        <div className="pointer-events-none absolute -right-24 top-40 h-80 w-80 rounded-full bg-teal-200/40 blur-3xl" />
        <div className="container-page relative grid items-center gap-14 pb-20 pt-14 lg:grid-cols-[1.05fr_0.95fr] lg:pt-20">
          <div>
            <motion.span initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45 }} className="eyebrow">
              <Sparkles className="h-3.5 w-3.5" /> Virtual queue management
            </motion.span>
            <motion.h1
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.05 }}
              className="mt-5 text-4xl font-extrabold leading-[1.08] tracking-tight text-ink sm:text-5xl lg:text-[3.4rem]"
            >
              Your customers hate lines.
              <span className="block bg-gradient-to-r from-brand-600 via-brand-500 to-teal-500 bg-clip-text text-transparent">Give them their time back.</span>
            </motion.h1>
            <motion.p initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.55, delay: 0.12 }} className="mt-6 max-w-xl text-lg leading-relaxed text-slate-600">
              QueueLess turns your waiting room into a live virtual queue. Customers join by QR, wait wherever they like and walk in exactly when their token is called. Your staff get a fast, joyful console.
            </motion.p>
            <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.55, delay: 0.18 }} className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/register" className="btn-primary btn-lg">
                Start free <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/join/citycare-sonipat" className="btn-secondary btn-lg">
                See a live queue
              </Link>
            </motion.div>
            <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-500">
              <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4 text-emerald-500" /> Free forever plan</span>
              <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4 text-emerald-500" /> No credit card</span>
              <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4 text-emerald-500" /> Live in 10 minutes</span>
            </div>
          </div>

          <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.15 }} className="relative mx-auto w-full max-w-md">
            <div className="relative rounded-[2rem] border border-slate-200/80 bg-white p-5 shadow-lift">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-sm font-bold text-emerald-700">CC</div>
                  <div>
                    <p className="text-sm font-semibold text-ink">City Care Clinic</p>
                    <p className="text-xs text-slate-500">Sonipat · General Consultation</p>
                  </div>
                </div>
                <span className="badge-green"><span className="relative flex h-1.5 w-1.5"><span className="pulse-dot relative inline-flex h-1.5 w-1.5 rounded-full text-emerald-500" /></span>Open</span>
              </div>

              <div className="mt-5 rounded-2xl bg-gradient-to-br from-brand-600 to-brand-800 p-5 text-white">
                <p className="text-xs font-medium uppercase tracking-wider text-white/70">Your token</p>
                <div className="mt-1 flex items-end justify-between">
                  <p className="text-5xl font-extrabold tracking-tight">A024</p>
                  <span className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-semibold">You are next</span>
                </div>
                <div className="mt-4 grid grid-cols-3 gap-3 border-t border-white/15 pt-4 text-center">
                  <div><p className="text-[11px] text-white/70">Now serving</p><p className="mt-0.5 text-lg font-bold">A023</p></div>
                  <div><p className="text-[11px] text-white/70">People ahead</p><p className="mt-0.5 text-lg font-bold">1</p></div>
                  <div><p className="text-[11px] text-white/70">Est. wait</p><p className="mt-0.5 text-lg font-bold">6 min</p></div>
                </div>
              </div>

              <div className="mt-4 space-y-2.5">
                <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-xs font-bold text-slate-500 shadow-sm">A023</span>
                    <div><p className="text-sm font-semibold text-ink">Now serving</p><p className="text-xs text-slate-500">Counter 2 · Room 2</p></div>
                  </div>
                  <span className="badge-sky">Serving</span>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-slate-100 px-3.5 py-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-xs font-bold text-slate-500">A022</span>
                    <div><p className="text-sm font-semibold text-ink">Next in line</p><p className="text-xs text-slate-500">Wait ~2 min</p></div>
                  </div>
                  <Clock className="h-4 w-4 text-slate-400" />
                </div>
              </div>
              <p className="mt-4 text-center text-[11px] text-slate-400">Live view from the customer portal</p>
            </div>

            <div className="absolute -left-6 top-24 hidden rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs shadow-card sm:block">
              <p className="font-semibold text-ink">A023 is ready</p>
              <p className="text-slate-500">WhatsApp sent · 0s ago</p>
            </div>
            <div className="absolute -right-4 bottom-24 hidden rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs shadow-card sm:block">
              <p className="font-semibold text-ink">Avg wait today</p>
              <p className="text-emerald-600">11 min · down 42%</p>
            </div>
          </motion.div>
        </div>

        <div className="container-page relative pb-14">
          <div className="grid grid-cols-2 gap-4 rounded-2xl border border-slate-200/70 bg-white/80 p-6 shadow-card backdrop-blur sm:grid-cols-4">
            {stats.map((s) => (
              <div key={s.label} className="text-center">
                <p className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">{s.value}</p>
                <p className="mt-1 text-xs text-slate-500 sm:text-sm">{s.label}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="features" className="scroll-mt-20 py-20">
        <div className="container-page">
          <div className="max-w-2xl">
            <span className="eyebrow">Everything you need</span>
            <h2 className="section-title mt-4">Run queues that feel effortless for everyone</h2>
            <p className="section-sub">From the first QR scan to the final report, QueueLess covers the full journey without duct-taping five different tools together.</p>
          </div>
          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((f) => (
              <div key={f.title} className="card group p-6 transition hover:-translate-y-0.5 hover:shadow-lift">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600 transition group-hover:bg-brand-500 group-hover:text-white">
                  <f.icon className="h-5 w-5" />
                </div>
                <h3 className="mt-4 font-bold text-ink">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{f.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="how-it-works" className="scroll-mt-20 bg-slate-50/70 py-20">
        <div className="container-page">
          <div className="mx-auto max-w-2xl text-center">
            <span className="eyebrow">How it works</span>
            <h2 className="section-title mt-4">Live in three simple steps</h2>
            <p className="section-sub mx-auto">No hardware, no installation, no training week. If your team can use a browser, they can run QueueLess.</p>
          </div>
          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {steps.map((s) => (
              <div key={s.n} className="card relative p-6">
                <span className="absolute right-5 top-5 text-4xl font-extrabold tracking-tight text-slate-100">{s.n}</span>
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-ink text-white"><s.icon className="h-5 w-5" /></div>
                <h3 className="mt-4 font-bold text-ink">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{s.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="py-20">
        <div className="container-page">
          <div className="max-w-2xl">
            <span className="eyebrow">Built for every role</span>
            <h2 className="section-title mt-4">One platform, three superpowers</h2>
          </div>
          <div className="mt-10 grid gap-5 lg:grid-cols-3">
            {personas.map((p) => (
              <div key={p.tag} className="card flex flex-col overflow-hidden">
                <div className={`bg-gradient-to-br ${p.accent} px-6 py-5 text-white`}>
                  <p className="text-xs font-semibold uppercase tracking-wider text-white/70">{p.tag}</p>
                  <h3 className="mt-1 text-xl font-bold">{p.title}</h3>
                </div>
                <div className="flex flex-1 flex-col p-6">
                  <ul className="space-y-2.5 text-sm text-slate-600">
                    {p.points.map((pt) => (
                      <li key={pt} className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />{pt}</li>
                    ))}
                  </ul>
                  <Link href={p.href} className="btn-dark mt-6 w-full">{p.cta} <ArrowRight className="h-4 w-4" /></Link>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="pb-20">
        <div className="container-page">
          <div className="relative overflow-hidden rounded-3xl bg-ink px-6 py-10 text-white sm:px-10">
            <div className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-brand-500/30 blur-3xl" />
            <div className="relative grid gap-8 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-white/80">Try the demo workspace</span>
                <h2 className="mt-4 text-3xl font-bold tracking-tight">Kick the tyres before you sign up</h2>
                <p className="mt-3 max-w-lg text-sm leading-relaxed text-white/70">The seeded City Care Clinic workspace is fully interactive: join a queue as a customer, call tokens from the staff console and watch the TV display update live.</p>
                <div className="mt-6 flex flex-wrap gap-3">
                  <Link href="/login" className="btn-primary">Open demo dashboard</Link>
                  <Link href="/join/citycare-sonipat" className="btn border border-white/20 bg-white/10 text-white hover:bg-white/20">Join as a customer</Link>
                  <Link href="/display/citycare-sonipat-display" className="btn border border-white/20 bg-white/10 text-white hover:bg-white/20">View TV display</Link>
                </div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-5 font-mono text-xs leading-relaxed text-white/80">
                <p><span className="text-white/40"># business owner</span></p>
                <p>owner@citycare.dev</p>
                <p>DemoPass!234</p>
                <p className="mt-3"><span className="text-white/40"># platform super admin</span></p>
                <p>admin@queueless.app</p>
                <p>SuperAdmin!234</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="bg-slate-50/70 py-16">
        <div className="container-page">
          <p className="text-center text-xs font-semibold uppercase tracking-wider text-slate-400">Built for every kind of front desk</p>
          <div className="mt-6 flex flex-wrap justify-center gap-2.5">
            {industries.map((i) => (
              <span key={i} className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-600">{i}</span>
            ))}
          </div>
        </div>
      </section>

      <section className="py-20">
        <div className="container-page">
          <div className="card relative overflow-hidden bg-gradient-to-br from-brand-50 via-white to-teal-50 p-8 text-center sm:p-12">
            <h2 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">Ready to retire the waiting line?</h2>
            <p className="mx-auto mt-3 max-w-xl text-slate-600">Create your workspace, add your first service and share your queue link today. The Free plan is yours forever.</p>
            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <Link href="/register" className="btn-primary btn-lg">Start free <ArrowRight className="h-4 w-4" /></Link>
              <Link href="/pricing" className="btn-secondary btn-lg">Compare plans</Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
