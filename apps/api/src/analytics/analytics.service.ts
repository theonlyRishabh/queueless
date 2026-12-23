import { Injectable } from '@nestjs/common';
import type { AnalyticsOverview } from '@queueless/shared';
import type { AnalyticsQueryInput } from '@queueless/validation';
import { AppException } from '../common/app-exception';
import { allowedBranchIds, assertBranchInScope, type RequestOrg } from '../common/request.types';
import { DatabaseService } from '../core/database.service';

type ExportReport = 'daily' | 'tokens' | 'services' | 'branches' | 'staff' | 'counters';

interface TokenFact {
  tokenNumber: string;
  serviceDate: string;
  status: string;
  customerName: string;
  customerPhone: string | null;
  source: string;
  priority: number;
  branchId: string;
  serviceId: string;
  queueId: string;
  counterId: string | null;
  calledById: string | null;
  completedById: string | null;
  joinedAt: Date;
  calledAt: Date | null;
  completedAt: Date | null;
  actualServiceSeconds: number | null;
}

function round(value: number, digits = 1): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function avg(values: number[]): number | null {
  if (values.length === 0) return null;
  return round(values.reduce((a, b) => a + b, 0) / values.length, 1);
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function parseIsoDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function addDays(value: string, delta: number): string {
  const d = parseIsoDate(value);
  d.setUTCDate(d.getUTCDate() + delta);
  return isoDate(d);
}

function localDateStr(now: Date, timeZone: string): string {
  try {
    const dtf = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    const parts = dtf.formatToParts(now);
    const map: Record<string, string> = {};
    for (const p of parts) if (p.type !== 'literal') map[p.type] = p.value;
    return `${map.year}-${map.month}-${map.day}`;
  } catch {
    return isoDate(now);
  }
}

function localHour(date: Date, timeZone: string): number {
  try {
    const dtf = new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', hour12: false });
    const h = Number(dtf.format(date));
    return Number.isNaN(h) ? 0 : h === 24 ? 0 : h;
  } catch {
    return date.getUTCHours();
  }
}

function rate(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return round(part / whole, 4);
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\n\r]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

function toCsv(headers: string[], rows: Array<Array<unknown>>): string {
  const lines = [headers.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))];
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

const tokenSelect = {
  tokenNumber: true,
  serviceDate: true,
  status: true,
  customerName: true,
  customerPhone: true,
  source: true,
  priority: true,
  branchId: true,
  serviceId: true,
  queueId: true,
  counterId: true,
  calledById: true,
  completedById: true,
  joinedAt: true,
  calledAt: true,
  completedAt: true,
  actualServiceSeconds: true,
} as const;

function toFact(row: {
  tokenNumber: string;
  serviceDate: Date;
  status: string;
  customerName: string;
  customerPhone: string | null;
  source: string;
  priority: number;
  branchId: string;
  serviceId: string;
  queueId: string;
  counterId: string | null;
  calledById: string | null;
  completedById: string | null;
  joinedAt: Date;
  calledAt: Date | null;
  completedAt: Date | null;
  actualServiceSeconds: number | null;
}): TokenFact {
  return {
    tokenNumber: row.tokenNumber,
    serviceDate: isoDate(row.serviceDate),
    status: row.status,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    source: row.source,
    priority: row.priority,
    branchId: row.branchId,
    serviceId: row.serviceId,
    queueId: row.queueId,
    counterId: row.counterId,
    calledById: row.calledById,
    completedById: row.completedById,
    joinedAt: row.joinedAt,
    calledAt: row.calledAt,
    completedAt: row.completedAt,
    actualServiceSeconds: row.actualServiceSeconds,
  };
}

function waitMinutesOf(t: TokenFact): number | null {
  if (!t.calledAt) return null;
  const diff = (t.calledAt.getTime() - t.joinedAt.getTime()) / 60000;
  return diff >= 0 ? diff : 0;
}

function serviceMinutesOf(t: TokenFact): number | null {
  if (t.actualServiceSeconds === null) return null;
  return t.actualServiceSeconds / 60;
}

@Injectable()
export class AnalyticsService {
  constructor(private readonly db: DatabaseService) {}

  private resolveRange(org: RequestOrg, query: AnalyticsQueryInput, timezone: string, now: Date) {
    const today = localDateStr(now, timezone);
    const from = query.from ?? addDays(query.to ?? today, -6);
    const to = query.to ?? today;
    if (from > to) {
      throw new AppException('VALIDATION_ERROR', 'The start date must be on or before the end date.', 400, {
        issues: [{ path: 'from', message: 'Start date must be before end date.' }],
      });
    }
    const days = Math.round((parseIsoDate(to).getTime() - parseIsoDate(from).getTime()) / 86400000) + 1;
    if (days > 366) {
      throw new AppException('VALIDATION_ERROR', 'Analytics ranges are limited to 366 days.', 400, {
        issues: [{ path: 'from', message: 'Range is too large.' }],
      });
    }
    return { from, to, days, today };
  }

  async getOverview(org: RequestOrg, query: AnalyticsQueryInput): Promise<AnalyticsOverview> {
    const scope = allowedBranchIds(org);
    if (query.branchId) assertBranchInScope(scope, query.branchId);
    const now = new Date();

    return this.db.withTenant(org.organizationId, async (tx) => {
      const organization = await tx.organization.findFirst({
        where: { id: org.organizationId },
        select: { timezone: true },
      });
      const timezone = organization?.timezone ?? 'Asia/Kolkata';
      const { from, to, days, today } = this.resolveRange(org, query, timezone, now);
      const branchFilter = query.branchId ?? (scope !== null ? { in: scope } : undefined);

      const baseWhere = {
        organizationId: org.organizationId,
        ...(branchFilter !== undefined ? { branchId: branchFilter } : {}),
        ...(query.serviceId ? { serviceId: query.serviceId } : {}),
        ...(query.counterId ? { counterId: query.counterId } : {}),
      };
      const rangeWhere = { ...baseWhere, serviceDate: { gte: parseIsoDate(from), lte: parseIsoDate(to) } };

      const [rangeRows, allBranches, services, queues, counters, memberships, waitingToday, todayAgg] = await Promise.all([
        tx.queueToken.findMany({ where: rangeWhere, select: tokenSelect }),
        tx.branch.findMany({
          where: { organizationId: org.organizationId, deletedAt: null, ...(scope !== null ? { id: { in: scope } } : {}) },
          select: { id: true, name: true, isActive: true },
        }),
        tx.service.findMany({
          where: { organizationId: org.organizationId },
          select: { id: true, name: true, branchId: true },
        }),
        tx.queue.findMany({
          where: { organizationId: org.organizationId },
          select: { id: true, name: true, serviceId: true, branchId: true },
        }),
        tx.counter.findMany({
          where: { organizationId: org.organizationId },
          select: { id: true, name: true, branchId: true },
        }),
        tx.organizationMembership.findMany({
          where: { organizationId: org.organizationId, status: 'ACTIVE' },
          select: { userId: true, role: true, user: { select: { name: true } } },
        }),
        tx.queueToken.groupBy({
          by: ['queueId'],
          where: {
            ...baseWhere,
            serviceDate: parseIsoDate(today),
            status: 'WAITING',
          },
          _count: { _all: true },
        }),
        tx.queueToken.groupBy({
          by: ['status'],
          where: { ...baseWhere, serviceDate: parseIsoDate(today) },
          _count: { _all: true },
        }),
      ]);

      const facts = rangeRows.map(toFact);
      const todayFacts = facts.filter((f) => f.serviceDate === today);
      const todayCounts: Record<string, number> = {};
      for (const row of todayAgg) todayCounts[row.status] = row._count._all;
      const todayTotalCount = Object.values(todayCounts).reduce((a, b) => a + b, 0);

      const staffIds = new Set<string>();
      for (const f of facts) {
        if (f.calledById) staffIds.add(f.calledById);
        if (f.completedById) staffIds.add(f.completedById);
      }
      const users = staffIds.size
        ? await tx.user.findMany({ where: { id: { in: Array.from(staffIds) } }, select: { id: true, name: true } })
        : [];

      const branchName = new Map(allBranches.map((b) => [b.id, b.name]));
      const serviceInfo = new Map(services.map((s) => [s.id, s]));
      const queueInfo = new Map(queues.map((q) => [q.id, q]));
      const counterInfo = new Map(counters.map((c) => [c.id, c]));
      const membershipByUser = new Map(memberships.map((m) => [m.userId, m]));
      const userName = new Map(users.map((u) => [u.id, u.name]));
      const waitingByQueue = new Map(waitingToday.map((w) => [w.queueId, w._count._all]));

      // ---- Aggregate helpers ----
      const totalTokens = facts.length;
      const completedFacts = facts.filter((f) => f.status === 'COMPLETED');
      const cancelledCount = facts.filter((f) => f.status === 'CANCELLED').length;
      const noShowCount = facts.filter((f) => f.status === 'NO_SHOW').length;
      const skippedCount = facts.filter((f) => f.status === 'SKIPPED').length;
      const avgWait = avg(facts.map(waitMinutesOf).filter((v): v is number => v !== null));
      const avgService = avg(completedFacts.map(serviceMinutesOf).filter((v): v is number => v !== null));

      const todayCompleted = todayCounts.COMPLETED ?? 0;
      const todayCancelled = todayCounts.CANCELLED ?? 0;
      const todayNoShow = todayCounts.NO_SHOW ?? 0;
      const todayWait = avg(todayFacts.map(waitMinutesOf).filter((v): v is number => v !== null));
      const todayService = avg(
        todayFacts
          .filter((f) => f.status === 'COMPLETED')
          .map(serviceMinutesOf)
          .filter((v): v is number => v !== null),
      );

      // ---- Peak hours (range) ----
      const hourBuckets = new Array<number>(24).fill(0);
      for (const f of facts) {
        const h = localHour(f.joinedAt, timezone);
        hourBuckets[h] += 1;
      }
      const peakHours = hourBuckets.map((tokens, hour) => ({ hour, tokens }));
      const peakHour = totalTokens > 0 ? peakHours.reduce((best, cur) => (cur.tokens > best.tokens ? cur : best), peakHours[0]).hour : null;

      // ---- Tokens by day ----
      const dayMap = new Map<string, { total: number; completed: number; cancelled: number; noShow: number }>();
      for (let i = 0; i < days; i++) {
        dayMap.set(addDays(from, i), { total: 0, completed: 0, cancelled: 0, noShow: 0 });
      }
      for (const f of facts) {
        const bucket = dayMap.get(f.serviceDate);
        if (!bucket) continue;
        bucket.total += 1;
        if (f.status === 'COMPLETED') bucket.completed += 1;
        else if (f.status === 'CANCELLED') bucket.cancelled += 1;
        else if (f.status === 'NO_SHOW') bucket.noShow += 1;
      }
      const tokensByDay = Array.from(dayMap.entries()).map(([date, v]) => ({ date, ...v }));

      // ---- Service breakdown ----
      const serviceGroups = new Map<string, TokenFact[]>();
      for (const f of facts) {
        const list = serviceGroups.get(f.serviceId);
        if (list) list.push(f);
        else serviceGroups.set(f.serviceId, [f]);
      }
      const serviceBreakdown = Array.from(serviceGroups.entries())
        .map(([serviceId, list]) => {
          const info = serviceInfo.get(serviceId);
          const done = list.filter((f) => f.status === 'COMPLETED');
          return {
            serviceId,
            serviceName: info?.name ?? 'Unknown service',
            branchName: info ? branchName.get(info.branchId) ?? '' : '',
            total: list.length,
            completed: done.length,
            avgWaitMinutes: avg(list.map(waitMinutesOf).filter((v): v is number => v !== null)),
            avgServiceMinutes: avg(done.map(serviceMinutesOf).filter((v): v is number => v !== null)),
          };
        })
        .sort((a, b) => b.total - a.total);

      // ---- Branch comparison ----
      const branchGroups = new Map<string, TokenFact[]>();
      for (const f of facts) {
        const list = branchGroups.get(f.branchId);
        if (list) list.push(f);
        else branchGroups.set(f.branchId, [f]);
      }
      const branchComparison = Array.from(branchGroups.entries())
        .map(([branchId, list]) => {
          const done = list.filter((f) => f.status === 'COMPLETED');
          return {
            branchId,
            branchName: branchName.get(branchId) ?? 'Unknown branch',
            total: list.length,
            completed: done.length,
            avgWaitMinutes: avg(list.map(waitMinutesOf).filter((v): v is number => v !== null)),
            avgServiceMinutes: avg(done.map(serviceMinutesOf).filter((v): v is number => v !== null)),
            noShowRate: rate(list.filter((f) => f.status === 'NO_SHOW').length, list.length),
            abandonmentRate: rate(list.filter((f) => f.status === 'CANCELLED').length, list.length),
          };
        })
        .sort((a, b) => b.total - a.total);

      // ---- Queue performance ----
      const queueGroups = new Map<string, TokenFact[]>();
      for (const f of facts) {
        const list = queueGroups.get(f.queueId);
        if (list) list.push(f);
        else queueGroups.set(f.queueId, [f]);
      }
      const todayCompletedByQueue = new Map<string, number>();
      for (const f of todayFacts) {
        if (f.status === 'COMPLETED') todayCompletedByQueue.set(f.queueId, (todayCompletedByQueue.get(f.queueId) ?? 0) + 1);
      }
      const queuePerformance = Array.from(queueGroups.entries())
        .map(([queueId, list]) => {
          const q = queueInfo.get(queueId);
          const s = q ? serviceInfo.get(q.serviceId) : undefined;
          return {
            queueId,
            queueName: q?.name ?? 'Unknown queue',
            serviceName: s?.name ?? '',
            branchName: q ? branchName.get(q.branchId) ?? '' : '',
            waiting: waitingByQueue.get(queueId) ?? 0,
            completedToday: todayCompletedByQueue.get(queueId) ?? 0,
            avgWaitMinutes: avg(list.map(waitMinutesOf).filter((v): v is number => v !== null)),
          };
        })
        .sort((a, b) => b.waiting - a.waiting || b.completedToday - a.completedToday);

      // ---- Staff workload ----
      const staffMap = new Map<string, { called: number; completedFacts: TokenFact[] }>();
      for (const f of facts) {
        if (f.calledById) {
          const entry = staffMap.get(f.calledById) ?? { called: 0, completedFacts: [] };
          entry.called += 1;
          staffMap.set(f.calledById, entry);
        }
        if (f.completedById && f.status === 'COMPLETED') {
          const entry = staffMap.get(f.completedById) ?? { called: 0, completedFacts: [] };
          entry.completedFacts.push(f);
          staffMap.set(f.completedById, entry);
        }
      }
      const staffWorkload = Array.from(staffMap.entries())
        .map(([userId, entry]) => {
          const member = membershipByUser.get(userId);
          return {
            userId,
            name: userName.get(userId) ?? member?.user.name ?? 'Team member',
            role: member?.role ?? 'STAFF',
            called: entry.called,
            completed: entry.completedFacts.length,
            avgServiceMinutes: avg(entry.completedFacts.map(serviceMinutesOf).filter((v): v is number => v !== null)),
          };
        })
        .sort((a, b) => b.called - a.called || b.completed - a.completed)
        .slice(0, 20);

      // ---- Counter utilization ----
      const counterGroups = new Map<string, TokenFact[]>();
      for (const f of facts) {
        if (!f.counterId) continue;
        const list = counterGroups.get(f.counterId);
        if (list) list.push(f);
        else counterGroups.set(f.counterId, [f]);
      }
      const counterUtilization = Array.from(counterGroups.entries())
        .map(([counterId, list]) => {
          const c = counterInfo.get(counterId);
          const done = list.filter((f) => f.status === 'COMPLETED');
          return {
            counterId,
            counterName: c?.name ?? 'Counter',
            branchName: c ? branchName.get(c.branchId) ?? '' : '',
            served: done.length,
            avgServiceMinutes: avg(done.map(serviceMinutesOf).filter((v): v is number => v !== null)),
          };
        })
        .sort((a, b) => b.served - a.served);

      return {
        range: { from, to, days, branchId: query.branchId ?? null, timezone },
        kpis: {
          totalCustomersToday: todayTotalCount,
          waitingNow: todayCounts.WAITING ?? 0,
          servedToday: todayCompleted,
          avgWaitMinutesToday: todayWait,
          avgServiceMinutesToday: todayService,
          abandonmentRateToday: rate(todayCancelled, todayTotalCount),
          noShowRateToday: rate(todayNoShow, todayTotalCount),
          cancelledToday: todayCancelled,
          totalTokens,
          completed: completedFacts.length,
          cancelled: cancelledCount,
          noShow: noShowCount,
          skipped: skippedCount,
          avgWaitMinutes: avgWait,
          avgServiceMinutes: avgService,
          noShowRate: rate(noShowCount, totalTokens),
          abandonmentRate: rate(cancelledCount, totalTokens),
          peakHour,
        },
        branches: { active: allBranches.filter((b) => b.isActive).length, total: allBranches.length },
        staff: { active: memberships.length },
        tokensByDay,
        peakHours,
        serviceBreakdown,
        branchComparison,
        queuePerformance,
        staffWorkload,
        counterUtilization,
      } satisfies AnalyticsOverview;
    });
  }

  async exportCsv(org: RequestOrg, query: AnalyticsQueryInput & { report: ExportReport }): Promise<string> {
    const overview = await this.getOverview(org, query);
    switch (query.report) {
      case 'daily':
        return toCsv(
          ['date', 'total', 'completed', 'cancelled', 'no_show'],
          overview.tokensByDay.map((d) => [d.date, d.total, d.completed, d.cancelled, d.noShow]),
        );
      case 'services':
        return toCsv(
          ['service', 'branch', 'total', 'completed', 'avg_wait_minutes', 'avg_service_minutes'],
          overview.serviceBreakdown.map((s) => [
            s.serviceName,
            s.branchName,
            s.total,
            s.completed,
            s.avgWaitMinutes,
            s.avgServiceMinutes,
          ]),
        );
      case 'branches':
        return toCsv(
          ['branch', 'total', 'completed', 'avg_wait_minutes', 'avg_service_minutes', 'no_show_rate', 'abandonment_rate'],
          overview.branchComparison.map((b) => [
            b.branchName,
            b.total,
            b.completed,
            b.avgWaitMinutes,
            b.avgServiceMinutes,
            b.noShowRate,
            b.abandonmentRate,
          ]),
        );
      case 'staff':
        return toCsv(
          ['name', 'role', 'called', 'completed', 'avg_service_minutes'],
          overview.staffWorkload.map((s) => [s.name, s.role, s.called, s.completed, s.avgServiceMinutes]),
        );
      case 'counters':
        return toCsv(
          ['counter', 'branch', 'served', 'avg_service_minutes'],
          overview.counterUtilization.map((c) => [c.counterName, c.branchName, c.served, c.avgServiceMinutes]),
        );
      case 'tokens':
      default: {
        const scope = allowedBranchIds(org);
        const rows = await this.db.withTenant(org.organizationId, async (tx) => {
          const branchFilter = query.branchId ?? (scope !== null ? { in: scope } : undefined);
          return tx.queueToken.findMany({
            where: {
              organizationId: org.organizationId,
              serviceDate: { gte: parseIsoDate(overview.range.from), lte: parseIsoDate(overview.range.to) },
              ...(branchFilter !== undefined ? { branchId: branchFilter } : {}),
              ...(query.serviceId ? { serviceId: query.serviceId } : {}),
              ...(query.counterId ? { counterId: query.counterId } : {}),
            },
            select: {
              tokenNumber: true,
              serviceDate: true,
              status: true,
              customerName: true,
              customerPhone: true,
              source: true,
              priority: true,
              joinedAt: true,
              calledAt: true,
              completedAt: true,
              actualServiceSeconds: true,
              branch: { select: { name: true } },
              service: { select: { name: true } },
              counter: { select: { name: true } },
            },
            orderBy: [{ serviceDate: 'asc' }, { joinedAt: 'asc' }],
            take: 50000,
          });
        });
        return toCsv(
          [
            'token_number',
            'service_date',
            'status',
            'customer_name',
            'customer_phone',
            'source',
            'priority',
            'branch',
            'service',
            'counter',
            'joined_at',
            'called_at',
            'completed_at',
            'wait_minutes',
            'service_minutes',
          ],
          rows.map((r) => [
            r.tokenNumber,
            isoDate(r.serviceDate),
            r.status,
            r.customerName,
            r.customerPhone ?? '',
            r.source,
            r.priority,
            r.branch.name,
            r.service.name,
            r.counter?.name ?? '',
            r.joinedAt.toISOString(),
            r.calledAt ? r.calledAt.toISOString() : '',
            r.completedAt ? r.completedAt.toISOString() : '',
            r.calledAt ? round((r.calledAt.getTime() - r.joinedAt.getTime()) / 60000, 2) : '',
            r.actualServiceSeconds !== null ? round(r.actualServiceSeconds / 60, 2) : '',
          ]),
        );
      }
    }
  }
}
