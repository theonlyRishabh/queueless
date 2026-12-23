'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Bell,
  Building2,
  CalendarClock,
  CheckCheck,
  ChevronDown,
  CreditCard,
  LayoutDashboard,
  LifeBuoy,
  ListOrdered,
  LogOut,
  Menu,
  MonitorPlay,
  Settings,
  ShieldCheck,
  Ticket,
  UserCog,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { NotificationDto, Paginated } from '@queueless/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useUserSocket } from '@/lib/socket';
import { cn, initials, relativeTime } from '@/lib/format';
import { Logo, Spinner } from './ui';
import { useToast } from './toast';

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  permission?: string;
  exact?: boolean;
}

const NAV: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'Workspace',
    items: [
      { href: '/dashboard', label: 'Overview', icon: LayoutDashboard, exact: true },
      { href: '/dashboard/queues', label: 'Queues', icon: ListOrdered, permission: 'queue:read' },
      { href: '/dashboard/appointments', label: 'Appointments', icon: CalendarClock, permission: 'customer:read' },
      { href: '/dashboard/customers', label: 'Customers', icon: Users, permission: 'customer:read' },
      { href: '/dashboard/analytics', label: 'Analytics', icon: BarChart3, permission: 'analytics:read' },
    ],
  },
  {
    title: 'Manage',
    items: [
      { href: '/dashboard/branches', label: 'Branches', icon: Building2, permission: 'branch:read' },
      { href: '/dashboard/services', label: 'Services', icon: Ticket, permission: 'service:read' },
      { href: '/dashboard/counters', label: 'Counters', icon: MonitorPlay, permission: 'counter:read' },
      { href: '/dashboard/staff', label: 'Staff', icon: UserCog, permission: 'staff:read' },
      { href: '/dashboard/displays', label: 'TV Displays', icon: MonitorPlay, permission: 'display:manage' },
    ],
  },
  {
    title: 'Account',
    items: [
      { href: '/dashboard/notifications', label: 'Notifications', icon: Bell },
      { href: '/dashboard/billing', label: 'Billing & Plan', icon: CreditCard, permission: 'org:billing' },
      { href: '/dashboard/support', label: 'Support', icon: LifeBuoy },
      { href: '/dashboard/settings', label: 'Settings', icon: Settings, permission: 'org:read' },
    ],
  },
];

type NotificationsResponse = Paginated<NotificationDto> & { unreadCount: number };

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { user, memberships, activeOrgId, activeMembership, setActiveOrgId, logout, can, isOwner } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const bellRef = useRef<HTMLDivElement>(null);

  const notificationsQuery = useQuery({
    queryKey: ['notifications', activeOrgId],
    queryFn: () => api<NotificationsResponse>('/notifications?page=1&pageSize=8'),
    enabled: Boolean(activeOrgId),
    refetchInterval: 60_000,
  });

  useUserSocket((notification) => {
    toast.toast(`${notification.title}: ${notification.body}`, 'info');
    void qc.invalidateQueries({ queryKey: ['notifications'] });
  });

  useEffect(() => {
    setSidebarOpen(false);
    setBellOpen(false);
  }, [pathname]);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) setBellOpen(false);
    }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  async function markAllRead() {
    try {
      await api('/notifications/read-all', { method: 'POST', body: {} });
      await qc.invalidateQueries({ queryKey: ['notifications'] });
    } catch {
      toast.error('Could not mark notifications as read.');
    }
  }

  async function markRead(id: string) {
    try {
      await api(`/notifications/${id}/read`, { method: 'POST', body: {} });
      await qc.invalidateQueries({ queryKey: ['notifications'] });
    } catch {
      // non-fatal
    }
  }

  async function handleLogout() {
    await logout();
    qc.clear();
    router.replace('/login');
  }

  const unread = notificationsQuery.data?.unreadCount ?? 0;
  const notes = notificationsQuery.data?.items ?? [];

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center justify-between px-5">
        <Link href="/dashboard" aria-label="Dashboard home"><Logo /></Link>
        <button className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden" onClick={() => setSidebarOpen(false)} aria-label="Close menu"><X className="h-5 w-5" /></button>
      </div>
      <div className="scrollbar-thin flex-1 overflow-y-auto px-3 pb-4">
        {NAV.map((section) => (
          <div key={section.title} className="mt-3">
            <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{section.title}</p>
            <nav className="space-y-0.5">
              {section.items
                .filter((item) => !item.permission || can(item.permission))
                .map((item) => {
                  const active = item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={cn(
                        'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition',
                        active ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-100 hover:text-ink',
                      )}
                    >
                      <item.icon className={cn('h-[18px] w-[18px]', active ? 'text-brand-600' : 'text-slate-400')} />
                      {item.label}
                    </Link>
                  );
                })}
            </nav>
          </div>
        ))}
        {user?.isPlatformAdmin && (
          <div className="mt-4 border-t border-slate-100 pt-3">
            <Link href="/super-admin" className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-ink">
              <ShieldCheck className="h-[18px] w-[18px] text-slate-400" /> Super admin
            </Link>
          </div>
        )}
      </div>
      <div className="border-t border-slate-100 p-3">
        <div className="rounded-xl bg-slate-50 p-3">
          <p className="truncate text-sm font-semibold text-ink">{activeMembership?.organizationName}</p>
          <p className="mt-0.5 text-xs text-slate-500">{activeMembership?.title || activeMembership?.role.replace('_', ' ').toLowerCase()} {activeMembership?.demoMode ? '· Demo workspace' : ''}</p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-surface">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-slate-200 bg-white lg:block">{sidebar}</aside>

      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-ink/40 backdrop-blur-sm" onClick={() => setSidebarOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-white shadow-lift">{sidebar}</aside>
        </div>
      )}

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white/85 px-4 backdrop-blur-xl sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <button className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setSidebarOpen(true)} aria-label="Open menu"><Menu className="h-5 w-5" /></button>
            {memberships.length > 1 ? (
              <div className="relative">
                <select
                  aria-label="Switch organization"
                  className="h-10 max-w-[220px] appearance-none rounded-xl border border-slate-200 bg-white pl-3 pr-8 text-sm font-semibold text-ink outline-none focus:border-brand-500"
                  value={activeOrgId ?? ''}
                  onChange={(e) => {
                    setActiveOrgId(e.target.value);
                    void qc.invalidateQueries();
                  }}
                >
                  {memberships.map((m) => (
                    <option key={m.organizationId} value={m.organizationId}>{m.organizationName}</option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              </div>
            ) : (
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-ink">{activeMembership?.organizationName}</p>
                <p className="hidden text-[11px] text-slate-500 sm:block">{activeMembership?.role.replace('_', ' ')} workspace</p>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-3">
            {isOwner && activeMembership?.demoMode && (
              <Link href="/join/citycare-sonipat" target="_blank" className="btn-secondary btn-sm hidden md:inline-flex">Customer demo</Link>
            )}
            <div className="relative" ref={bellRef}>
              <button
                onClick={() => setBellOpen((v) => !v)}
                className="relative rounded-xl p-2 text-slate-600 hover:bg-slate-100"
                aria-label={`Notifications${unread ? ` (${unread} unread)` : ''}`}
              >
                <Bell className="h-5 w-5" />
                {unread > 0 && (
                  <span className="absolute right-1 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">{unread > 9 ? '9+' : unread}</span>
                )}
              </button>
              {bellOpen && (
                <div className="absolute right-0 top-12 z-40 w-[320px] max-w-[90vw] rounded-2xl border border-slate-200 bg-white shadow-lift">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                    <p className="text-sm font-bold text-ink">Notifications</p>
                    <button onClick={markAllRead} disabled={unread === 0} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline disabled:opacity-40">
                      <CheckCheck className="h-3.5 w-3.5" /> Mark all read
                    </button>
                  </div>
                  <div className="scrollbar-thin max-h-80 overflow-y-auto">
                    {notificationsQuery.isLoading ? (
                      <div className="flex justify-center py-6"><Spinner /></div>
                    ) : notes.length === 0 ? (
                      <p className="px-4 py-8 text-center text-sm text-slate-500">You&apos;re all caught up.</p>
                    ) : (
                      notes.map((n) => (
                        <div key={n.id} className={cn('border-b border-slate-50 px-4 py-3', !n.readAt && 'bg-brand-50/40')}>
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-semibold text-ink">{n.title}</p>
                            {!n.readAt && <button onClick={() => markRead(n.id)} className="mt-1 h-2 w-2 shrink-0 rounded-full bg-brand-500" aria-label="Mark as read" />}
                          </div>
                          <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{n.body}</p>
                          <div className="mt-1 flex items-center justify-between">
                            <span className="text-[11px] text-slate-400">{relativeTime(n.createdAt)}</span>
                            {n.link && <Link href={n.link} className="text-[11px] font-semibold text-brand-600 hover:underline" onClick={() => { if (!n.readAt) void markRead(n.id); }}>Open</Link>}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                  <Link href="/dashboard/notifications" className="block border-t border-slate-100 py-2.5 text-center text-xs font-semibold text-brand-600 hover:bg-slate-50">View all notifications</Link>
                </div>
              )}
            </div>

            <div className="hidden items-center gap-2.5 sm:flex">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-ink text-xs font-bold text-white">{initials(user?.name)}</span>
              <div className="leading-tight">
                <p className="max-w-[140px] truncate text-sm font-semibold text-ink">{user?.name}</p>
                <p className="max-w-[140px] truncate text-[11px] text-slate-500">{user?.email}</p>
              </div>
            </div>
            <button onClick={handleLogout} className="rounded-xl p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-600" title="Sign out" aria-label="Sign out"><LogOut className="h-5 w-5" /></button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
