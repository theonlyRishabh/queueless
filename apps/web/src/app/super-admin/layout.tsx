'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Building2,
  CreditCard,
  FileClock,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  Package,
  Receipt,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/format';
import { FullPageLoader, Logo } from '@/components/ui';

const NAV = [
  { href: '/super-admin', label: 'Overview', icon: LayoutDashboard },
  { href: '/super-admin/organizations', label: 'Organizations', icon: Building2 },
  { href: '/super-admin/users', label: 'Users', icon: Users },
  { href: '/super-admin/plans', label: 'Plans', icon: Package },
  { href: '/super-admin/subscriptions', label: 'Subscriptions', icon: CreditCard },
  { href: '/super-admin/payments', label: 'Payments', icon: Receipt },
  { href: '/super-admin/support', label: 'Support tickets', icon: LifeBuoy },
  { href: '/super-admin/audit-logs', label: 'Audit logs', icon: FileClock },
  { href: '/super-admin/admins', label: 'Admins', icon: ShieldCheck },
  { href: '/super-admin/settings', label: 'Settings', icon: Settings },
];

export default function SuperAdminLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (!user) router.replace('/login?next=/super-admin');
  }, [loading, user, router]);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-night">
        <FullPageLoader label="Checking platform access..." />
      </div>
    );
  }

  if (!user.isPlatformAdmin) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-night px-6 text-center">
        <ShieldCheck className="h-10 w-10 text-rose-400" />
        <h1 className="text-xl font-bold text-white">Platform access required</h1>
        <p className="max-w-sm text-sm text-white/60">Your account does not have super admin permissions.</p>
        <Link href="/dashboard" className="btn-primary mt-2">Back to dashboard</Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-surface">
      {open && <div className="fixed inset-0 z-30 bg-black/50 lg:hidden" onClick={() => setOpen(false)} />}
      <aside className={cn('fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-white/[0.06] bg-panel text-white transition-transform lg:translate-x-0', open ? 'translate-x-0' : '-translate-x-full')}>
        <div className="flex items-center justify-between px-5 py-5">
          <Link href="/super-admin" className="flex items-center gap-2">
            <Logo dark />
          </Link>
          <button className="text-white/60 lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu"><X className="h-5 w-5" /></button>
        </div>
        <p className="px-5 pb-3 text-[10px] font-bold uppercase tracking-[0.18em] text-white/35">Super admin console</p>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-4">
          {NAV.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition',
                  active ? 'bg-white/10 text-white' : 'text-white/60 hover:bg-white/5 hover:text-white',
                )}
              >
                <Icon className={cn('h-[18px] w-[18px]', active ? 'text-brand-300' : 'text-white/40')} />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-white/10 p-3">
          <div className="mb-2 flex items-center gap-3 px-2 py-1.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-500 text-xs font-bold">{user.name.slice(0, 1).toUpperCase()}</span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">{user.name}</p>
              <p className="truncate text-[11px] text-white/45">{user.email}</p>
            </div>
          </div>
          <Link href="/dashboard" className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-white/60 hover:bg-white/5 hover:text-white">Business dashboard</Link>
          <button onClick={() => void logout()} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-white/60 hover:bg-white/5 hover:text-white">
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
        </div>
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-slate-200 bg-night/80 px-4 py-3 backdrop-blur sm:px-6 lg:hidden">
          <button onClick={() => setOpen(true)} className="btn-ghost btn-sm" aria-label="Open menu"><Menu className="h-5 w-5" /></button>
          <span className="text-sm font-bold text-ink">Super admin</span>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
