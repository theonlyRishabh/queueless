'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ArrowRight, Globe, Mail, Menu, X } from 'lucide-react';
import { cn } from '@/lib/format';
import { Logo } from './ui';
import { FooterGlowCursor, MobileFooterSurface, useMediaQuery } from './site-effects';

function GithubMark({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M12 .5C5.65.5.5 5.65.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.03 1.76 2.69 1.25 3.35.96.1-.75.4-1.25.72-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.18-3.1-.12-.29-.51-1.46.11-3.05 0 0 .96-.31 3.15 1.18a10.9 10.9 0 0 1 2.87-.39c.97 0 1.95.13 2.87.39 2.19-1.49 3.15-1.18 3.15-1.18.62 1.59.23 2.76.11 3.05.73.81 1.18 1.84 1.18 3.1 0 4.42-2.7 5.4-5.26 5.68.41.36.78 1.06.78 2.14 0 1.55-.01 2.79-.01 3.17 0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
    </svg>
  );
}

export const CREATOR = {
  github: 'https://github.com/theonlyRishabh',
  email: 'rishabhgg2004@gmail.com',
  portfolio: 'https://rish4bh.is-a.dev',
} as const;

export function SocialLinks({ dark = false, className = '' }: { dark?: boolean; className?: string }) {
  const base = 'group inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium transition duration-200';
  const tone = dark
    ? 'border-white/15 bg-white/5 text-white/80 hover:border-white/30 hover:bg-white/10 hover:text-white'
    : 'border-slate-200 bg-panel text-slate-600 hover:border-brand-200 hover:bg-brand-50 hover:text-brand-300';
  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      <a href={CREATOR.github} target="_blank" rel="noopener noreferrer" className={`${base} ${tone}`} aria-label="Open Rishabh's GitHub profile" title="GitHub">
        <GithubMark className="h-4 w-4" />
        <span>GitHub</span>
      </a>
      <a href={`mailto:${CREATOR.email}`} className={`${base} ${tone}`} aria-label="Email Rishabh" title={CREATOR.email}>
        <Mail className="h-4 w-4" />
        <span>{CREATOR.email}</span>
      </a>
      <a href={CREATOR.portfolio} target="_blank" rel="noopener noreferrer" className={`${base} ${tone}`} aria-label="Open Rishabh's portfolio website" title="Portfolio">
        <Globe className="h-4 w-4" />
        <span>rish4bh.is-a.dev</span>
      </a>
    </div>
  );
}

const links = [
  { href: '/#features', label: 'Features' },
  { href: '/#how-it-works', label: 'How it works' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/contact', label: 'Contact' },
];

export function MarketingNav() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const pathname = usePathname();
  const isHome = pathname === '/';

  useEffect(() => {
    if (!isHome) return;
    const onScroll = () => setScrolled(window.scrollY > 16);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [isHome]);

  const blended = isHome && !scrolled;

  return (
    <header
      className={cn(
        'z-40 border-b transition-colors duration-300',
        isHome ? 'fixed inset-x-0 top-0' : 'sticky top-0',
        blended
          ? 'border-transparent bg-transparent'
          : 'border-white/10 bg-night/80 shadow-[0_12px_40px_-24px_rgba(0,0,0,0.9)] backdrop-blur-xl',
      )}
    >
      <div className="container-page flex h-16 items-center justify-between gap-4">
        <Link href="/" aria-label="QueueLess home" className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 focus-visible:ring-offset-night">
          <Logo dark />
        </Link>
        <nav className="hidden items-center gap-1 md:flex" aria-label="Main navigation">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className={cn(
                'rounded-xl px-3.5 py-2 text-sm font-semibold transition duration-200',
                blended ? 'text-white/70 hover:bg-white/10 hover:text-white' : 'text-slate-500 hover:bg-slate-100 hover:text-ink',
              )}
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="hidden items-center gap-2 md:flex">
          <Link
            href="/login"
            className={cn(
              'btn btn-sm',
              blended ? 'text-white/80 hover:bg-white/10 hover:text-white' : 'text-slate-500 hover:bg-slate-100 hover:text-ink',
            )}
          >
            Sign in
          </Link>
          <Link href="/register" className="btn-primary btn-sm">
            Start free <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        <button
          type="button"
          className={cn(
            'cursor-pointer rounded-xl p-2 transition md:hidden',
            blended ? 'text-white/80 hover:bg-white/10' : 'text-slate-500 hover:bg-slate-100 hover:text-ink',
          )}
          onClick={() => setOpen((v) => !v)}
          aria-label="Toggle menu"
          aria-expanded={open}
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>
      {open && (
        <div className="border-t border-white/10 bg-panel/95 px-5 py-4 backdrop-blur-xl md:hidden">
          <div className="flex flex-col gap-1">
            {links.map((l) => (
              <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className="rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-ink">
                {l.label}
              </Link>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Link href="/login" className="btn-secondary" onClick={() => setOpen(false)}>
              Sign in
            </Link>
            <Link href="/register" className="btn-primary" onClick={() => setOpen(false)}>
              Start free
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}

export function MarketingFooter() {
  const isMobile = useMediaQuery('(max-width: 767px)');
  const year = new Date().getFullYear();

  return (
    <footer className="relative overflow-hidden border-t border-white/[0.08] bg-gradient-to-b from-night to-slate-50/80">
      <FooterGlowCursor />
      <div className="container-page relative z-10 grid grid-cols-2 gap-x-6 gap-y-8 py-10 md:grid-cols-4 md:gap-10 md:py-12">
        <div className="col-span-2 md:col-span-1">
          <Logo dark />
          <p className="mt-3 max-w-xs text-[13px] leading-relaxed text-slate-500 sm:text-sm">Virtual queues, live wait times and happy customers. Built for clinics, salons, banks and every business with a front desk.</p>
        </div>
        <div className="col-span-2 grid grid-cols-2 gap-x-5 gap-y-7 min-[360px]:grid-cols-3 md:contents">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">Product</p>
            <ul className="mt-3 space-y-2.5 text-[13px] text-slate-500 sm:text-sm">
              <li><Link className="transition-colors hover:text-ink" href="/#features">Features</Link></li>
              <li><Link className="transition-colors hover:text-ink" href="/#how-it-works">How it works</Link></li>
              <li><Link className="transition-colors hover:text-ink" href="/pricing">Pricing</Link></li>
            </ul>
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">Customers</p>
            <ul className="mt-3 space-y-2.5 text-[13px] text-slate-500 sm:text-sm">
              <li><Link className="transition-colors hover:text-ink" href="/my-tickets">My tickets</Link></li>
              <li><Link className="transition-colors hover:text-ink" href="/help">Help &amp; FAQ</Link></li>
              <li><Link className="transition-colors hover:text-ink" href="/contact">Contact sales</Link></li>
            </ul>
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">Company</p>
            <ul className="mt-3 space-y-2.5 text-[13px] text-slate-500 sm:text-sm">
              <li><Link className="transition-colors hover:text-ink" href="/privacy">Privacy policy</Link></li>
              <li><Link className="transition-colors hover:text-ink" href="/terms">Terms of service</Link></li>
              <li><Link className="transition-colors hover:text-ink" href="/login">Business sign in</Link></li>
            </ul>
          </div>
        </div>
      </div>
      <div className="relative z-10 border-t border-slate-200/80 py-4 md:py-5">
        <div className="container-page">
          {isMobile ? (
            <div className="relative">
              <div aria-hidden="true" className="pointer-events-none absolute inset-x-8 -top-4 h-24 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(79,124,255,0.32),transparent_70%)] blur-2xl" />
              <MobileFooterSurface>
                <div className="flex w-full flex-col items-center gap-3 px-4 py-4 text-center sm:px-5 sm:py-5">
                  <p className="text-[11px] leading-relaxed text-slate-600">© {year} QueueLess. Built by Rishabh. All rights reserved.</p>
                  <nav aria-label="Social links" className="grid w-full grid-cols-3 gap-2">
                    <a
                      href={CREATOR.github}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Open Rishabh's GitHub profile"
                      title="GitHub"
                      className="flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/[0.08] px-2 py-2.5 text-[11px] font-semibold text-white transition duration-200 hover:border-brand-300/60 hover:bg-white/[0.14] active:scale-[0.98]"
                    >
                      <GithubMark className="h-4 w-4" />
                      <span>GitHub</span>
                    </a>
                    <a
                      href={`mailto:${CREATOR.email}`}
                      aria-label={`Email ${CREATOR.email}`}
                      title={CREATOR.email}
                      className="flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/[0.08] px-2 py-2.5 text-[11px] font-semibold text-white transition duration-200 hover:border-brand-300/60 hover:bg-white/[0.14] active:scale-[0.98]"
                    >
                      <Mail className="h-4 w-4" />
                      <span>Email</span>
                    </a>
                    <a
                      href={CREATOR.portfolio}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Open Rishabh's portfolio website"
                      title="Portfolio"
                      className="flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/[0.08] px-2 py-2.5 text-[11px] font-semibold text-white transition duration-200 hover:border-brand-300/60 hover:bg-white/[0.14] active:scale-[0.98]"
                    >
                      <Globe className="h-4 w-4" />
                      <span>Portfolio</span>
                    </a>
                  </nav>
                </div>
              </MobileFooterSurface>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-between gap-4 text-xs text-slate-500 lg:flex-row">
              <span>© {year} QueueLess. Built by Rishabh. All rights reserved.</span>
              <SocialLinks />
            </div>
          )}
        </div>
      </div>
    </footer>
  );
}
