import Link from 'next/link';
import { ArrowRight, LifeBuoy, Ticket } from 'lucide-react';
import { Logo } from './ui';

export function CustomerHeader({ compact = false }: { compact?: boolean }) {
  return (
    <header className="border-b border-slate-200/70 bg-night/85 backdrop-blur-xl">
      <div className="container-page flex h-16 items-center justify-between gap-3">
        <Link href="/" aria-label="QueueLess home"><Logo dark /></Link>
        {!compact && (
          <nav className="flex items-center gap-1 sm:gap-2">
            <Link href="/my-tickets" className="btn-ghost btn-sm"><Ticket className="h-4 w-4" /> My tickets</Link>
            <Link href="/help" className="btn-secondary btn-sm"><LifeBuoy className="h-4 w-4" /> Help</Link>
          </nav>
        )}
      </div>
    </header>
  );
}

export function CustomerFooter() {
  return (
    <footer className="border-t border-slate-200/70 bg-panel py-6">
      <div className="container-page flex flex-col items-center justify-between gap-2 text-xs text-slate-500 sm:flex-row">
        <p>Powered by QueueLess - skip the wait, not your turn.</p>
        <nav className="flex items-center gap-4">
          <Link href="/my-tickets" className="hover:text-ink">My tickets</Link>
          <Link href="/help" className="hover:text-ink">Help & contact</Link>
          <Link href="/" className="inline-flex items-center gap-1 font-semibold text-brand-400 hover:underline">QueueLess <ArrowRight className="h-3 w-3" /></Link>
        </nav>
      </div>
    </footer>
  );
}
