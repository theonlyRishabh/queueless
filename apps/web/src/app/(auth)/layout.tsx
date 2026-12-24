import Link from 'next/link';
import { CheckCircle2 } from 'lucide-react';
import { Logo } from '@/components/ui';
import { SocialLinks } from '@/components/marketing';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-night p-10 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -left-24 -top-24 h-80 w-80 rounded-full bg-brand-500/40 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -right-24 h-96 w-96 rounded-full bg-teal-500/20 blur-3xl" />
        <div className="relative">
          <Link href="/">
            <Logo dark />
          </Link>
        </div>
        <div className="relative max-w-md">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-white/85">Queue management, simplified</span>
          <h2 className="mt-5 text-[2rem] font-extrabold leading-[1.1] tracking-[-0.03em]">Turn waiting lines into calm, predictable service.</h2>
          <ul className="mt-7 space-y-3.5 text-sm leading-relaxed text-white/75">
            <li className="flex items-start gap-2.5"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />QR check-in with live wait estimates for every customer</li>
            <li className="flex items-start gap-2.5"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />A fast staff console with call-next, counters and priorities</li>
            <li className="flex items-start gap-2.5"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />TV displays, WhatsApp/SMS updates and branch analytics</li>
          </ul>
        </div>
        <div className="relative space-y-3">
          <SocialLinks dark />
          <p className="text-xs text-white/50">© {new Date().getFullYear()} QueueLess. Built by Rishabh for businesses that respect time.</p>
        </div>
      </aside>

      <div className="flex flex-col bg-surface">
        <div className="flex items-center justify-between px-5 py-5 sm:px-8">
          <Link href="/" className="lg:invisible">
            <Logo dark />
          </Link>
          <Link href="/" className="text-sm font-medium text-slate-500 hover:text-ink">← Back to home</Link>
        </div>
        <div className="flex flex-1 items-start justify-center px-5 pb-14 pt-2 sm:items-center sm:px-8">
          <div className="w-full max-w-md">{children}</div>
        </div>
      </div>
    </div>
  );
}
