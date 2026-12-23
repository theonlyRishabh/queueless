'use client';

import { useState } from 'react';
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

import ActivityRibbon, { type ActivityPoint } from '@/components/react-bits/ActivityRibbon';
import AgentRelay, { type RelayAgent } from '@/components/react-bits/AgentRelay';
import CircularText from '@/components/react-bits/CircularText';
import FlexCarousel, { type FlexCarouselItem } from '@/components/react-bits/FlexCarousel';
import ParticleRays from '@/components/react-bits/ParticleRays';
import ScrambledText from '@/components/react-bits/ScrambledText';
import Shuffle from '@/components/react-bits/Shuffle';
import TextLoop from '@/components/react-bits/TextLoop';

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
    id: 'customers',
    tag: 'For customers',
    title: 'Wait anywhere, arrive on time',
    points: ['Join from a QR scan in 15 seconds', 'Track position and ETA live from the phone', 'Get notified before the turn is called', 'Cancel with one tap if plans change'],
    href: '/join/citycare-sonipat',
    cta: 'Try the customer portal',
    accent: 'from-brand-500 to-brand-700',
  },
  {
    id: 'staff',
    tag: 'For staff',
    title: 'Busy desks, calmer queues',
    points: ['Call next token per counter', 'Start, complete, skip or recall in one tap', 'Walk-ins and appointments in one list', 'Pause or close queues with clear reasons'],
    href: '/login',
    cta: 'Open the staff console',
    accent: 'from-teal-500 to-emerald-600',
  },
  {
    id: 'owners',
    tag: 'For owners & managers',
    title: 'Every branch, one live view',
    points: ['Live overview of wait times and load', 'Staff roles, permissions and branch scope', 'Plan limits, billing and invoices', 'Peak-hour and service-level analytics'],
    href: '/register',
    cta: 'Create your workspace',
    accent: 'from-slate-800 to-slate-950',
  },
];

const relayAgents: RelayAgent[] = [
  { id: 'customers', name: 'Customers', task: 'Wait anywhere', color: '#635BFF', icon: <Smartphone className="h-4 w-4" /> },
  { id: 'staff', name: 'Staff', task: 'Run the front desk', color: '#14B8A6', icon: <MonitorPlay className="h-4 w-4" /> },
  { id: 'owners', name: 'Owners', task: 'See every branch', color: '#F59E0B', icon: <BarChart3 className="h-4 w-4" /> },
];

const halfHourJoins = [24, 31, 46, 62, 88, 104, 96, 82, 74, 69, 71, 84, 98, 112, 121, 109, 95, 81, 66, 52, 41, 32, 26, 18];

const footfall: ActivityPoint[] = (() => {
  let total = 0;
  return halfHourJoins.map((joins, i) => {
    total += joins;
    const minutes = 8 * 60 + i * 30;
    return {
      label: `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`,
      value: total,
    };
  });
})();

const industries = ['Clinics & diagnostics', 'Salons & spas', 'Banks & NBFCs', 'Government service centres', 'Restaurants & cafes', 'Repair & service centres', 'Educational institutes', 'Retail stores'];

const escapeXml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function makeSlide({ token, title, subtitle, from, to }: { token: string; title: string; subtitle: string; from: string; to: string }) {
  const lines = title.split('\n');
  const titleStart = 846;
  const titleSvg = lines
    .map(
      (line, i) =>
        `<text x="62" y="${titleStart + i * 92}" font-family="'Segoe UI', system-ui, -apple-system, sans-serif" font-size="84" font-weight="800" letter-spacing="-2.5" fill="#ffffff">${escapeXml(line)}</text>`,
    )
    .join('');
  const subtitleY = titleStart + (lines.length - 1) * 92 + 78;
  const queueDots = Array.from({ length: 7 }, (_, i) => `<circle cx="${124 + i * 46}" cy="${614}" r="13" fill="#ffffff" fill-opacity="${i === 0 ? '0.95' : '0.28'}" />`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200" viewBox="0 0 900 1200">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${from}"/>
      <stop offset="1" stop-color="${to}"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.86" cy="0.1" r="0.8">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.46"/>
      <stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="900" height="1200" fill="url(#bg)"/>
  <rect width="900" height="1200" fill="url(#glow)"/>
  <circle cx="790" cy="150" r="250" fill="#ffffff" fill-opacity="0.08"/>
  <circle cx="70" cy="1120" r="310" fill="#000000" fill-opacity="0.14"/>
  <g stroke="#ffffff" stroke-opacity="0.07" stroke-width="2">
    <path d="M-80 940 L980 -40"/>
    <path d="M-80 1080 L980 60"/>
    <path d="M-80 800 L880 -120"/>
  </g>
  <rect x="60" y="62" width="256" height="70" rx="35" fill="#ffffff" fill-opacity="0.18"/>
  <circle cx="104" cy="97" r="16" fill="#ffffff"/>
  <text x="134" y="109" font-family="'Segoe UI', system-ui, -apple-system, sans-serif" font-size="34" font-weight="700" letter-spacing="0.5" fill="#ffffff">QueueLess</text>
  <rect x="60" y="190" width="780" height="500" rx="48" fill="#ffffff" fill-opacity="0.13"/>
  <rect x="60.75" y="190.75" width="778.5" height="498.5" rx="47.25" fill="none" stroke="#ffffff" stroke-opacity="0.32" stroke-width="1.5"/>
  <text x="110" y="280" font-family="'Segoe UI', system-ui, -apple-system, sans-serif" font-size="32" font-weight="700" letter-spacing="6" fill="#ffffff" fill-opacity="0.72">YOUR TOKEN</text>
  <text x="100" y="502" font-family="'Segoe UI', system-ui, -apple-system, sans-serif" font-size="200" font-weight="800" letter-spacing="-8" fill="#ffffff">${escapeXml(token)}</text>
  <path d="M108 552 H792" stroke="#ffffff" stroke-opacity="0.26" stroke-width="2" stroke-dasharray="10 12"/>
  ${queueDots}
  <text x="792" y="626" text-anchor="end" font-family="'Segoe UI', system-ui, -apple-system, sans-serif" font-size="34" font-weight="600" fill="#ffffff" fill-opacity="0.85">Live queue</text>
  ${titleSvg}
  <text x="64" y="${subtitleY}" font-family="'Segoe UI', system-ui, -apple-system, sans-serif" font-size="42" font-weight="500" fill="#ffffff" fill-opacity="0.82">${escapeXml(subtitle)}</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const showcaseItems: FlexCarouselItem[] = [
  { title: 'Clinics & diagnostics', subtitle: 'Calmer waiting rooms, happier patients', src: makeSlide({ token: 'A024', title: 'Clinics &\ndiagnostics', subtitle: 'Calmer waiting rooms', from: '#635BFF', to: '#4338CA' }) },
  { title: 'Salons & spas', subtitle: 'Guests relax while chairs stay full', src: makeSlide({ token: 'S018', title: 'Salons &\nspas', subtitle: 'Chairs stay full', from: '#0D9488', to: '#14B8A6' }) },
  { title: 'Banks & NBFCs', subtitle: 'Orderly branches, even at peak hours', src: makeSlide({ token: 'B107', title: 'Banks &\nNBFCs', subtitle: 'Calm even at peak hours', from: '#0F172A', to: '#3B4A63' }) },
  { title: 'Restaurants & cafés', subtitle: 'Walk in when your table is ready', src: makeSlide({ token: 'T032', title: 'Restaurants\n& cafés', subtitle: 'Walk in when ready', from: '#EA580C', to: '#F59E0B' }) },
  { title: 'Government service centres', subtitle: 'Fair turns for every citizen', src: makeSlide({ token: 'G045', title: 'Government\nservice centres', subtitle: 'Fair turns for citizens', from: '#1D4ED8', to: '#38BDF8' }) },
  { title: 'Repair & service centres', subtitle: 'Drop-offs without the crowd', src: makeSlide({ token: 'V009', title: 'Repair &\nservice centres', subtitle: 'Drop-offs without crowds', from: '#6D28D9', to: '#C084FC' }) },
  { title: 'Educational institutes', subtitle: 'Admissions and fees, without queues', src: makeSlide({ token: 'E014', title: 'Educational\ninstitutes', subtitle: 'Admissions without queues', from: '#BE185D', to: '#F472B6' }) },
  { title: 'Retail stores', subtitle: 'Try-ons and checkouts, on time', src: makeSlide({ token: 'R021', title: 'Retail\nstores', subtitle: 'Checkouts on time', from: '#7C2D12', to: '#FB923C' }) },
  { title: 'Any front desk', subtitle: 'If people wait, QueueLess fits', src: makeSlide({ token: 'Q001', title: 'Any front\ndesk', subtitle: 'If people wait, it fits', from: '#111827', to: '#635BFF' }) },
];

export default function LandingPage() {
  const [activePersona, setActivePersona] = useState('customers');

  return (
    <>
      <section className="relative overflow-hidden bg-gradient-to-b from-brand-50/70 via-white to-white">
        <div className="pointer-events-none absolute inset-0 bg-grid opacity-60 [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" />
        <div className="pointer-events-none absolute -left-32 top-10 h-72 w-72 rounded-full bg-brand-300/30 blur-3xl" />
        <div className="pointer-events-none absolute -right-24 top-40 h-80 w-80 rounded-full bg-teal-200/40 blur-3xl" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[500px] opacity-60 sm:h-[88%] sm:opacity-100">
          <ParticleRays
            className="h-full w-full"
            color="#635BFF"
            particleColor="#14B8A6"
            lightMode
            intensity={0.82}
            rayCount={10}
            spread={1}
            length={1}
            originX={0.68}
            angle={-4}
            particleCount={7000}
            particleSize={1}
            speed={0.8}
            sparkle={0.9}
            intro
            introDuration={1.8}
            style={{
              maskImage: 'linear-gradient(to bottom, #000 0%, #000 56%, transparent 96%)',
              WebkitMaskImage: 'linear-gradient(to bottom, #000 0%, #000 56%, transparent 96%)',
            }}
          />
        </div>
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

      <section aria-label="QueueLess highlights" className="relative overflow-hidden bg-white">
        <div className="relative w-full overflow-hidden" style={{ aspectRatio: '1200 / 200' }}>
          <TextLoop
            text="Join from your phone, watch your place live, walk in when you're called, skip the waiting line"
            shape="wave"
            curviness={22}
            ribbon
            ribbonColor="#635BFF"
            ribbonWidth={76}
            fontSize={38}
            fontWeight={800}
            letterSpacing={1.5}
            color="#ffffff"
            edgeFade={0.1}
            speed={68}
            separator="✦"
            pauseOnHover
            style={{
              position: 'absolute',
              left: 0,
              top: '50%',
              width: '100%',
              transform: 'translateY(-50%)',
            }}
          />
        </div>
      </section>

      <section id="features" className="scroll-mt-20 py-20">
        <div className="container-page">
          <div className="max-w-2xl">
            <span className="eyebrow">Everything you need</span>
            <Shuffle
              tag="h2"
              text="Run queues that feel effortless for everyone"
              effect="slide"
              shuffleDirection="right"
              duration={0.55}
              stagger={0.024}
              threshold={0.15}
              rootMargin="0px"
              textAlign="left"
              style={{
                fontFamily: 'inherit',
                fontSize: 'clamp(1.55rem, 3.4vw, 2.25rem)',
                fontWeight: 800,
                lineHeight: 1.12,
                letterSpacing: '-0.025em',
                textTransform: 'none',
                color: '#0B1220',
                maxWidth: '40rem',
                marginTop: '1rem',
              }}
            />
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

      <section id="insights" className="relative overflow-hidden bg-white py-20">
        <div className="pointer-events-none absolute -left-24 top-1/2 h-80 w-80 -translate-y-1/2 rounded-full bg-teal-100/70 blur-3xl" />
        <div className="pointer-events-none absolute -right-16 top-10 h-72 w-72 rounded-full bg-brand-200/40 blur-3xl" />
        <div className="container-page relative grid grid-cols-1 items-center gap-12 lg:grid-cols-[1.02fr_0.98fr]">
          <div className="min-w-0">
            <span className="eyebrow">Live insights</span>
            <h2 className="section-title mt-4">Every token tells you a story</h2>
            <ScrambledText
              className="mt-5"
              radius={130}
              duration={1.1}
              speed={0.55}
              scrambleChars="01#/<>"
              scrambleColor="#635BFF"
              intro
              style={{
                margin: '1rem 0 0',
                maxWidth: 'none',
                fontFamily: 'inherit',
                fontSize: 'clamp(1.1rem, 1.7vw, 1.4rem)',
                fontWeight: 600,
                lineHeight: 1.45,
                letterSpacing: '-0.015em',
                color: '#1E293B',
              }}
            >
              Every dip and spike in your queue is a staffing decision waiting to happen.
            </ScrambledText>
            <p className="mt-4 text-base leading-relaxed text-slate-600">
              QueueLess reads your queue the same way: footfall, wait times and service pace update live after every call, so you can open another counter before the line builds.
            </p>
            <ul className="mt-6 grid gap-3 text-sm text-slate-600 sm:grid-cols-2">
              {['Peak-hour & footfall trends', 'Service-time benchmarks per counter', 'No-show & abandonment alerts', 'One-click CSV exports'].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                  {item}
                </li>
              ))}
            </ul>
          </div>

          <div className="relative mx-auto w-full min-w-0 max-w-[460px]">
            <div className="pointer-events-none absolute -inset-8 rounded-[2.5rem] bg-gradient-to-br from-brand-200/60 via-white to-teal-100/70 blur-2xl" />
            <ActivityRibbon
              className="relative"
              data={footfall}
              label="Tokens joined today"
              unit="tokens"
              color="#635BFF"
              width={440}
              height={124}
              defaultIndex={14}
            />
            <div className="relative mt-4 flex flex-wrap items-center justify-between gap-2 px-1 text-xs font-medium text-slate-500">
              <span>City Care Clinic · Sonipat</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="pulse-dot relative inline-flex h-1.5 w-1.5 rounded-full text-emerald-500" />
                </span>
                Live sample data
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="py-20">
        <div className="container-page">
          <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl">
              <span className="eyebrow">Built for every role</span>
              <h2 className="section-title mt-4">One platform, three superpowers</h2>
              <p className="section-sub">Pick a role to see the QueueLess view built for their day.</p>
            </div>
            <div className="shrink-0">
              <AgentRelay
                agents={relayAgents}
                value={activePersona}
                onChange={setActivePersona}
                label="Role"
                width={380}
                spacing={12}
                duration={680}
              />
            </div>
          </div>
          <div className="mt-10 grid gap-5 lg:grid-cols-3">
            {personas.map((p) => (
              <div
                key={p.id}
                className={`card flex flex-col overflow-hidden transition duration-300 ${
                  activePersona === p.id ? 'shadow-lift ring-2 ring-brand-500 lg:-translate-y-1' : 'opacity-95'
                }`}
              >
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
            <div className="pointer-events-none absolute inset-0 opacity-80">
              <ParticleRays
                className="h-full w-full"
                color="#8A80FF"
                particleColor="#5EEAD4"
                intensity={0.9}
                rayCount={9}
                originX={0.82}
                angle={-6}
                particleCount={6000}
                particleSize={1}
                speed={0.7}
                intro
                introDuration={1.6}
                style={{
                  maskImage: 'linear-gradient(to bottom, #000 0%, #000 68%, transparent 100%)',
                  WebkitMaskImage: 'linear-gradient(to bottom, #000 0%, #000 68%, transparent 100%)',
                }}
              />
            </div>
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
              <div className="rounded-2xl border border-white/10 bg-white/5 p-5 font-mono text-xs leading-relaxed text-white/80 backdrop-blur-sm">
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

      <section id="industries" className="relative overflow-hidden bg-gradient-to-b from-slate-50/70 via-white to-white py-20">
        <div className="container-page relative">
          <div className="mx-auto max-w-2xl text-center">
            <span className="eyebrow">Built for every kind of front desk</span>
            <h2 className="section-title mt-4">One queue engine, endless storefronts</h2>
            <p className="section-sub mx-auto">Clinics, salons, banks, campuses and more run calmer waiting rooms on QueueLess. Drag the cards, scroll sideways or use your arrow keys.</p>
          </div>
        </div>
        <div className="relative mx-auto mt-6 h-[440px] w-full max-w-6xl sm:h-[500px] lg:h-[520px]">
          <FlexCarousel
            items={showcaseItems}
            preset="liquid"
            intro="rise"
            cardHeight={0.56}
            gap={16}
            radius={22}
            fit="portrait"
            squeeze={0.22}
            captions
            autoplay
            interval={4.5}
            captureWheel={false}
            focusOnClick={false}
          />
        </div>
        <div className="container-page relative mt-4">
          <div className="flex flex-wrap justify-center gap-2.5">
            {industries.map((i) => (
              <span key={i} className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-600">{i}</span>
            ))}
          </div>
        </div>
      </section>

      <section className="py-20">
        <div className="container-page">
          <div className="card relative overflow-hidden bg-gradient-to-br from-brand-50 via-white to-teal-50 p-8 sm:p-12">
            <div className="pointer-events-none absolute -right-10 -top-10 h-56 w-56 rounded-full bg-brand-200/40 blur-3xl" />
            <div className="relative grid items-center gap-10 lg:grid-cols-[1fr_auto]">
              <div className="text-center lg:text-left">
                <h2 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">Ready to retire the waiting line?</h2>
                <p className="mx-auto mt-3 max-w-xl text-slate-600 lg:mx-0">Create your workspace, add your first service and share your queue link today. The Free plan is yours forever.</p>
                <div className="mt-7 flex flex-wrap justify-center gap-3 lg:justify-start">
                  <Link href="/register" className="btn-primary btn-lg">Start free <ArrowRight className="h-4 w-4" /></Link>
                  <Link href="/pricing" className="btn-secondary btn-lg">Compare plans</Link>
                </div>
              </div>
              <div className="group relative mx-auto">
                <CircularText
                  text="START FREE • NO CREDIT CARD • "
                  spinDuration={24}
                  onHover="speedUp"
                  size={224}
                  fontSize={15}
                  fontWeight={800}
                  letterSpacing={1}
                  color="#4F46E5"
                  ring
                  ringColor="rgba(99, 91, 255, 0.22)"
                  hoverTilt={8}
                  className="mx-auto"
                >
                  <Link
                    href="/register"
                    aria-label="Start free"
                    className="flex h-[72px] w-[72px] items-center justify-center rounded-full bg-brand-500 text-white shadow-glow transition duration-300 group-hover:scale-105 group-hover:bg-brand-600"
                  >
                    <QrCode className="h-7 w-7" />
                  </Link>
                </CircularText>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
