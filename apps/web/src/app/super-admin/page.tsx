'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Building2, CircleDollarSign, IndianRupee, Ticket, TrendingUp, Users } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { formatCurrency, formatDateTime, relativeTime } from '@/lib/format';
import type { PlatformAnalytics, PlatformOverview } from '@/lib/platform';
import { ErrorBanner, PageHeader, SkeletonRows, StatCard, StatusPill } from '@/components/ui';

const PIE_COLORS = ['#3565F2', '#14B8A6', '#F59E0B', '#EC4899', '#0EA5E9', '#8B5CF6'];

export default function SuperAdminOverviewPage() {
  const [days, setDays] = useState(30);
  const overviewQuery = useQuery({
    queryKey: ['sa-overview'],
    queryFn: () => api<PlatformOverview>('/super-admin/overview'),
  });
  const analyticsQuery = useQuery({
    queryKey: ['sa-analytics', days],
    queryFn: () => api<PlatformAnalytics>(`/super-admin/analytics?days=${days}`),
  });

  const o = overviewQuery.data;
  const a = analyticsQuery.data;

  return (
    <div>
      <PageHeader title="Platform overview" subtitle="Health of the entire QueueLess platform - organizations, usage and revenue." />

      {overviewQuery.isError && <ErrorBanner message={errorMessage(overviewQuery.error)} onRetry={() => overviewQuery.refetch()} />}

      {overviewQuery.isLoading || !o ? (
        <div className="card"><SkeletonRows rows={6} /></div>
      ) : (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Monthly recurring revenue" value={formatCurrency(o.mrrInPaise)} hint={`ARR ${formatCurrency(o.arrInPaise)}`} icon={<IndianRupee className="h-4 w-4" />} tone="green" />
            <StatCard label="Organizations" value={o.organizations.total} hint={`${o.organizations.active} active · ${o.organizations.suspended} suspended · +${o.organizations.newThisMonth} this month`} icon={<Building2 className="h-4 w-4" />} />
            <StatCard label="Users" value={o.users.total} hint={`+${o.users.newThisMonth} joined this month`} icon={<Users className="h-4 w-4" />} tone="sky" />
            <StatCard label="Tokens issued" value={o.tokens.total.toLocaleString('en-IN')} hint={`${o.tokens.today.toLocaleString('en-IN')} today · ${o.tokens.thisMonth.toLocaleString('en-IN')} this month`} icon={<Ticket className="h-4 w-4" />} tone="amber" />
          </div>

          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-ink">Growth & usage</h2>
            <div className="inline-flex rounded-xl border border-slate-200 bg-panel p-1">
              {[7, 30, 90, 180].map((d) => (
                <button key={d} onClick={() => setDays(d)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${days === d ? 'bg-brand-500 text-white' : 'text-slate-600 hover:text-ink'}`}>{d} days</button>
              ))}
            </div>
          </div>

          {analyticsQuery.isError && <ErrorBanner message={errorMessage(analyticsQuery.error)} onRetry={() => analyticsQuery.refetch()} />}

          <div className="mb-6 grid gap-4 lg:grid-cols-2">
            <div className="card p-5">
              <div className="mb-3 flex items-center gap-2"><TrendingUp className="h-4 w-4 text-brand-400" /><h3 className="font-bold text-ink">Tokens per day</h3><span className="ml-auto text-xs text-slate-400">last {days} days</span></div>
              {analyticsQuery.isLoading || !a ? (
                <SkeletonRows rows={4} />
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={a.tokensByDay} margin={{ top: 5, right: 5, left: -18, bottom: 0 }}>
                      <defs>
                        <linearGradient id="saTokens" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#3565F2" stopOpacity={0.35} />
                          <stop offset="100%" stopColor="#3565F2" stopOpacity={0} />
                        </linearGradient>
                        <linearGradient id="saCompleted" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#14B8A6" stopOpacity={0.3} />
                          <stop offset="100%" stopColor="#14B8A6" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#22304B" vertical={false} />
                      <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#94A3B8' }} tickFormatter={(v: string) => v.slice(5)} tickLine={false} axisLine={false} minTickGap={28} />
                      <YAxis tick={{ fontSize: 10, fill: '#94A3B8' }} tickLine={false} axisLine={false} allowDecimals={false} />
                      <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #24334C', backgroundColor: '#0E182B', color: '#F8FAFC', fontSize: 12 }} labelStyle={{ color: '#F8FAFC' }} itemStyle={{ color: '#E2E8F0' }} />
                      <Area type="monotone" dataKey="total" name="Issued" stroke="#3565F2" strokeWidth={2} fill="url(#saTokens)" />
                      <Area type="monotone" dataKey="completed" name="Completed" stroke="#14B8A6" strokeWidth={2} fill="url(#saCompleted)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="card p-5">
              <div className="mb-3 flex items-center gap-2"><Users className="h-4 w-4 text-brand-400" /><h3 className="font-bold text-ink">New signups per day</h3><span className="ml-auto text-xs text-slate-400">last {days} days</span></div>
              {analyticsQuery.isLoading || !a ? (
                <SkeletonRows rows={4} />
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={a.signupsByDay} margin={{ top: 5, right: 5, left: -22, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#22304B" vertical={false} />
                      <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#94A3B8' }} tickFormatter={(v: string) => v.slice(5)} tickLine={false} axisLine={false} minTickGap={28} />
                      <YAxis tick={{ fontSize: 10, fill: '#94A3B8' }} tickLine={false} axisLine={false} allowDecimals={false} />
                      <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #24334C', backgroundColor: '#0E182B', color: '#F8FAFC', fontSize: 12 }} labelStyle={{ color: '#F8FAFC' }} itemStyle={{ color: '#E2E8F0' }} />
                      <Bar dataKey="count" name="Signups" fill="#3565F2" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          <div className="mb-6 grid gap-4 lg:grid-cols-3">
            <div className="card p-5">
              <h3 className="mb-3 font-bold text-ink">Revenue (12 months)</h3>
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={o.revenueByMonth} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#22304B" vertical={false} />
                    <XAxis dataKey="month" tick={{ fontSize: 10, fill: '#94A3B8' }} tickFormatter={(v: string) => v.slice(5)} tickLine={false} axisLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: '#94A3B8' }} tickLine={false} axisLine={false} tickFormatter={(v: number) => `₹${Math.round(v / 100000)}k`} />
                    <Tooltip formatter={(v) => formatCurrency(Number(v))} contentStyle={{ borderRadius: 12, border: '1px solid #24334C', backgroundColor: '#0E182B', color: '#F8FAFC', fontSize: 12 }} labelStyle={{ color: '#F8FAFC' }} itemStyle={{ color: '#E2E8F0' }} />
                    <Bar dataKey="revenueInPaise" name="Revenue" fill="#14B8A6" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="card p-5">
              <h3 className="mb-3 font-bold text-ink">Plans distribution</h3>
              {o.subscriptionDistribution.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">No subscriptions yet.</p>
              ) : (
                <div className="flex items-center gap-3">
                  <div className="h-40 w-40 shrink-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={o.subscriptionDistribution} dataKey="count" nameKey="planName" innerRadius={32} outerRadius={62} paddingAngle={2}>
                          {o.subscriptionDistribution.map((entry, i) => <Cell key={entry.planCode} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                        </Pie>
                        <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #24334C', backgroundColor: '#0E182B', color: '#F8FAFC', fontSize: 12 }} labelStyle={{ color: '#F8FAFC' }} itemStyle={{ color: '#E2E8F0' }} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <ul className="min-w-0 flex-1 space-y-1.5 text-sm">
                    {o.subscriptionDistribution.map((s, i) => (
                      <li key={s.planCode} className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} /><span className="truncate text-slate-600">{s.planName}</span></span>
                        <span className="font-semibold text-ink">{s.count}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="card p-5">
              <h3 className="mb-3 flex items-center gap-1.5 font-bold text-ink"><CircleDollarSign className="h-4 w-4 text-amber-500" /> Top organizations</h3>
              {!a || a.topOrganizations.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">No token activity yet.</p>
              ) : (
                <ul className="space-y-2.5">
                  {a.topOrganizations.map((org, i) => (
                    <li key={org.id} className="flex items-center gap-3">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-bold text-slate-600">{i + 1}</span>
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{org.name}</span>
                      <span className="text-xs font-semibold text-slate-500">{org.tokens.toLocaleString('en-IN')} tokens</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="card overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                <h3 className="font-bold text-ink">Newest organizations</h3>
                <Link href="/super-admin/organizations" className="text-xs font-semibold text-brand-400 hover:underline">View all</Link>
              </div>
              {o.recentOrganizations.length === 0 ? (
                <p className="px-5 py-8 text-sm text-slate-500">No organizations yet.</p>
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead><tr><th>Business</th><th>Plan</th><th>Status</th><th>Joined</th></tr></thead>
                    <tbody>
                      {o.recentOrganizations.map((org) => (
                        <tr key={org.id}>
                          <td><p className="font-semibold text-ink">{org.name}</p><p className="text-xs text-slate-400">{org.branches} branches · {org.staff} staff</p></td>
                          <td className="text-xs">{org.planName ?? <span className="text-slate-400">-</span>}</td>
                          <td><StatusPill status={org.status} /></td>
                          <td className="whitespace-nowrap text-xs text-slate-500" title={formatDateTime(org.createdAt)}>{relativeTime(org.createdAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="card overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                <h3 className="font-bold text-ink">Recent platform activity</h3>
                <Link href="/super-admin/audit-logs" className="text-xs font-semibold text-brand-400 hover:underline">Audit logs</Link>
              </div>
              {o.recentActivity.length === 0 ? (
                <p className="px-5 py-8 text-sm text-slate-500">No activity recorded yet.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {o.recentActivity.slice(0, 8).map((ev) => (
                    <li key={ev.id} className="flex items-start justify-between gap-3 px-5 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm text-ink"><span className="font-semibold">{ev.actorName ?? 'System'}</span> <span className="text-slate-500">{ev.action.replace(/[._]/g, ' ')}</span></p>
                        <p className="text-xs text-slate-400">{ev.organizationName ?? 'Platform'}{ev.entityType ? ` · ${ev.entityType}` : ''}</p>
                      </div>
                      <span className="shrink-0 text-xs text-slate-400" title={formatDateTime(ev.createdAt)}>{relativeTime(ev.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
