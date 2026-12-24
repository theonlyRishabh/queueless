'use client';

import { useState } from 'react';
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
import { BarChart3, Clock, Download, Percent, Timer, TrendingUp, Users } from 'lucide-react';
import type { AnalyticsOverview, BranchDto } from '@queueless/shared';
import { api, apiDownload, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { minutesLabel, pct, todayInputValue } from '@/lib/format';
import { DashboardShell } from '@/components/dashboard-shell';
import { ErrorBanner, PageHeader, SkeletonRows, StatCard } from '@/components/ui';
import { useToast } from '@/components/toast';

const PIE_COLORS = ['#3565F2', '#14B8A6', '#F59E0B', '#EC4899', '#0EA5E9', '#8B5CF6', '#84CC16'];

export default function AnalyticsPage() {
  const { activeOrgId } = useAuth();
  const toast = useToast();
  const [from, setFrom] = useState(todayInputValue(-6));
  const [to, setTo] = useState(todayInputValue());
  const [branchId, setBranchId] = useState('');
  const [exporting, setExporting] = useState<string | null>(null);

  const branchesQuery = useQuery({ queryKey: ['branches', activeOrgId], queryFn: () => api<BranchDto[]>('/branches') });
  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  if (branchId) params.set('branchId', branchId);
  const analyticsQuery = useQuery({
    queryKey: ['analytics', activeOrgId, from, to, branchId],
    queryFn: () => api<AnalyticsOverview>(`/analytics?${params.toString()}`),
  });
  const data = analyticsQuery.data;

  async function exportCsv(report: string) {
    setExporting(report);
    try {
      const p = new URLSearchParams(params);
      p.set('report', report);
      await apiDownload(`/analytics/export?${p.toString()}`, `queueless-${report}-${from}-to-${to}.csv`);
      toast.success(`${report} report downloaded.`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setExporting(null);
    }
  }

  const kpis = data?.kpis;
  const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? 'am' : 'pm'}`;

  return (
    <DashboardShell>
      <PageHeader
        title="Analytics"
        subtitle="Understand footfall, wait times and team performance across your branches."
        actions={
          <>
            <button className="btn-secondary btn-sm" disabled={exporting !== null} onClick={() => exportCsv('daily')}><Download className="h-3.5 w-3.5" /> {exporting === 'daily' ? 'Exporting...' : 'Daily CSV'}</button>
            <button className="btn-secondary btn-sm" disabled={exporting !== null} onClick={() => exportCsv('tokens')}><Download className="h-3.5 w-3.5" /> {exporting === 'tokens' ? 'Exporting...' : 'Tokens CSV'}</button>
          </>
        }
      />

      <div className="card mb-5 flex flex-wrap items-end gap-3 p-4">
        <div><label className="label" htmlFor="an-from">From</label><input id="an-from" type="date" className="input w-auto" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></div>
        <div><label className="label" htmlFor="an-to">To</label><input id="an-to" type="date" className="input w-auto" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></div>
        <div>
          <label className="label" htmlFor="an-branch">Branch</label>
          <select id="an-branch" className="select w-auto min-w-[170px]" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
            <option value="">All branches</option>
            {(branchesQuery.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
        <div className="flex gap-1.5">
          {[['Today', 0], ['7 days', 6], ['30 days', 29]].map(([label, offset]) => (
            <button
              key={label as string}
              className="btn-secondary btn-sm"
              onClick={() => { setFrom(todayInputValue(-(offset as number))); setTo(todayInputValue()); }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {analyticsQuery.isError && <ErrorBanner message={errorMessage(analyticsQuery.error)} onRetry={() => analyticsQuery.refetch()} />}

      {analyticsQuery.isLoading || !data || !kpis ? (
        <div className="card"><SkeletonRows rows={6} /></div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Total tokens" value={kpis.totalTokens} hint={`${kpis.completed} completed · ${kpis.cancelled} cancelled`} icon={<Users className="h-5 w-5" />} tone="brand" />
            <StatCard label="Avg wait time" value={minutesLabel(kpis.avgWaitMinutes)} hint="Join to called, in range" icon={<Clock className="h-5 w-5" />} tone="amber" />
            <StatCard label="Avg service time" value={minutesLabel(kpis.avgServiceMinutes)} hint={`Peak hour: ${kpis.peakHour !== null ? hourLabel(kpis.peakHour) : '-'}`} icon={<Timer className="h-5 w-5" />} tone="sky" />
            <StatCard label="Abandonment rate" value={pct(kpis.abandonmentRate)} hint={`No-show rate ${pct(kpis.noShowRate)} · ${kpis.skipped} skipped`} icon={<Percent className="h-5 w-5" />} tone="rose" />
          </div>

          <div className="mt-5 grid gap-5 xl:grid-cols-[1.35fr_0.65fr]">
            <div className="card p-5">
              <h2 className="font-bold text-ink">Tokens over time</h2>
              <p className="text-xs text-slate-500">Total joins compared with completed services per day.</p>
              <div className="mt-4 h-[260px]">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.tokensByDay} margin={{ top: 8, right: 10, left: -18, bottom: 0 }}>
                    <defs>
                      <linearGradient id="gTotal" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#3565F2" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#3565F2" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="gDone" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#14B8A6" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#14B8A6" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#22304B" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#94A3B8' }} tickFormatter={(d: string) => d.slice(5)} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #24334C', backgroundColor: '#0E182B', color: '#F8FAFC', fontSize: 12 }} labelStyle={{ color: '#F8FAFC' }} itemStyle={{ color: '#E2E8F0' }} />
                    <Area type="monotone" dataKey="total" name="Total" stroke="#3565F2" strokeWidth={2.5} fill="url(#gTotal)" />
                    <Area type="monotone" dataKey="completed" name="Completed" stroke="#14B8A6" strokeWidth={2.5} fill="url(#gDone)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="card p-5">
              <h2 className="font-bold text-ink">By service</h2>
              <p className="text-xs text-slate-500">Share of tokens in this period.</p>
              {data.serviceBreakdown.length === 0 ? (
                <p className="mt-10 text-center text-sm text-slate-500">No token data in this range yet.</p>
              ) : (
                <>
                  <div className="mt-2 h-[200px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={data.serviceBreakdown} dataKey="total" nameKey="serviceName" innerRadius={52} outerRadius={82} paddingAngle={3}>
                          {data.serviceBreakdown.map((entry, i) => <Cell key={entry.serviceId + entry.branchName} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                        </Pie>
                        <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #24334C', backgroundColor: '#0E182B', color: '#F8FAFC', fontSize: 12 }} labelStyle={{ color: '#F8FAFC' }} itemStyle={{ color: '#E2E8F0' }} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <ul className="mt-2 space-y-1.5 text-xs">
                    {data.serviceBreakdown.slice(0, 6).map((s, i) => (
                      <li key={s.serviceId + s.branchName} className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }} /><span className="truncate text-slate-600">{s.serviceName} · {s.branchName}</span></span>
                        <span className="font-semibold text-ink">{s.total}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          </div>

          <div className="mt-5 grid gap-5 xl:grid-cols-2">
            <div className="card p-5">
              <h2 className="font-bold text-ink">Peak hours</h2>
              <p className="text-xs text-slate-500">When customers join most often. Use it to plan shifts.</p>
              <div className="mt-4 h-[220px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.peakHours} margin={{ top: 8, right: 10, left: -22, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#22304B" vertical={false} />
                    <XAxis dataKey="hour" tick={{ fontSize: 11, fill: '#94A3B8' }} tickFormatter={(h: number) => hourLabel(h)} interval={2} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                    <Tooltip labelFormatter={(h) => `${hourLabel(Number(h))}`} contentStyle={{ borderRadius: 12, border: '1px solid #24334C', backgroundColor: '#0E182B', color: '#F8FAFC', fontSize: 12 }} labelStyle={{ color: '#F8FAFC' }} itemStyle={{ color: '#E2E8F0' }} />
                    <Bar dataKey="tokens" name="Tokens" fill="#3565F2" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="card overflow-hidden">
              <div className="border-b border-slate-100 px-5 py-4">
                <h2 className="font-bold text-ink">Branch comparison</h2>
                <p className="text-xs text-slate-500">Wait and service times by location.</p>
              </div>
              <div className="table-wrap">
                <table className="table !min-w-[520px]">
                  <thead><tr><th>Branch</th><th>Tokens</th><th>Completed</th><th>Avg wait</th><th>Avg service</th><th>No-show</th></tr></thead>
                  <tbody>
                    {data.branchComparison.length === 0 ? (
                      <tr><td colSpan={6} className="py-8 text-center text-sm text-slate-500">No data in this period.</td></tr>
                    ) : data.branchComparison.map((b) => (
                      <tr key={b.branchId}>
                        <td className="font-semibold text-ink">{b.branchName}</td>
                        <td>{b.total}</td>
                        <td>{b.completed}</td>
                        <td>{minutesLabel(b.avgWaitMinutes)}</td>
                        <td>{minutesLabel(b.avgServiceMinutes)}</td>
                        <td>{pct(b.noShowRate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="mt-5 grid gap-5 xl:grid-cols-2">
            <div className="card overflow-hidden">
              <div className="border-b border-slate-100 px-5 py-4">
                <h2 className="flex items-center gap-2 font-bold text-ink"><TrendingUp className="h-4 w-4 text-brand-400" /> Queue performance today</h2>
              </div>
              <div className="table-wrap">
                <table className="table !min-w-[480px]">
                  <thead><tr><th>Queue</th><th>Branch</th><th>Waiting</th><th>Completed today</th><th>Avg wait</th></tr></thead>
                  <tbody>
                    {data.queuePerformance.length === 0 ? (
                      <tr><td colSpan={5} className="py-8 text-center text-sm text-slate-500">No active queues.</td></tr>
                    ) : data.queuePerformance.map((q) => (
                      <tr key={q.queueId}>
                        <td className="font-semibold text-ink">{q.serviceName} <span className="text-xs font-normal text-slate-400">· {q.queueName}</span></td>
                        <td>{q.branchName}</td>
                        <td>{q.waiting}</td>
                        <td>{q.completedToday}</td>
                        <td>{minutesLabel(q.avgWaitMinutes)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card overflow-hidden">
              <div className="border-b border-slate-100 px-5 py-4">
                <h2 className="flex items-center gap-2 font-bold text-ink"><BarChart3 className="h-4 w-4 text-brand-400" /> Staff workload</h2>
              </div>
              <div className="table-wrap">
                <table className="table !min-w-[480px]">
                  <thead><tr><th>Staff</th><th>Role</th><th>Called</th><th>Completed</th><th>Avg service</th></tr></thead>
                  <tbody>
                    {data.staffWorkload.length === 0 ? (
                      <tr><td colSpan={5} className="py-8 text-center text-sm text-slate-500">No staff activity in this period.</td></tr>
                    ) : data.staffWorkload.map((s) => (
                      <tr key={s.userId}>
                        <td className="font-semibold text-ink">{s.name}</td>
                        <td className="capitalize">{s.role.replace('_', ' ').toLowerCase()}</td>
                        <td>{s.called}</td>
                        <td>{s.completed}</td>
                        <td>{minutesLabel(s.avgServiceMinutes)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </DashboardShell>
  );
}
