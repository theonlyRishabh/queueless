import { Injectable } from '@nestjs/common';
import type { QueueToken, TokenStatus, Tx } from '@queueless/database';
import { estimateWait, type WaitEstimate } from '@queueless/shared';

export interface ServiceDurationStats {
  sampleSize: number;
  avgServiceMinutes: number | null;
}

export interface WaitTokenLike {
  id: string;
  status: TokenStatus;
  priority: number;
  joinedAt: Date;
  calledAt: Date | null;
  servingStartedAt: Date | null;
  sequence: number;
}

@Injectable()
export class WaitTimeService {
  async getServiceStats(tx: Tx, organizationId: string, serviceId: string): Promise<ServiceDurationStats> {
    const since = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
    const agg = await tx.queueToken.aggregate({
      where: {
        organizationId,
        serviceId,
        status: 'COMPLETED',
        actualServiceSeconds: { not: null },
        completedAt: { gte: since },
      },
      _avg: { actualServiceSeconds: true },
      _count: { _all: true },
    });
    const count = agg._count._all;
    const avgSeconds = agg._avg.actualServiceSeconds;
    return {
      sampleSize: count,
      avgServiceMinutes: count > 0 && avgSeconds ? avgSeconds / 60 : null,
    };
  }

  /** Use historical average when we have a reliable sample, otherwise the configured duration. */
  resolveAverage(configAvgMinutes: number, stats: ServiceDurationStats): { avgMinutes: number; sampleSize: number } {
    if (stats.sampleSize >= 8 && stats.avgServiceMinutes && stats.avgServiceMinutes > 0) {
      return { avgMinutes: Math.max(1, Math.round(stats.avgServiceMinutes * 10) / 10), sampleSize: stats.sampleSize };
    }
    return { avgMinutes: Math.max(1, configAvgMinutes || 10), sampleSize: stats.sampleSize };
  }

  remainingMinutesForToken(
    token: Pick<QueueToken, 'status' | 'calledAt' | 'servingStartedAt'>,
    avgMinutes: number,
    now: Date,
  ): number {
    if (token.status === 'SERVING') {
      const started = token.servingStartedAt ?? token.calledAt ?? now;
      const elapsed = Math.max(0, (now.getTime() - started.getTime()) / 60_000);
      return Math.max(avgMinutes * 0.25, avgMinutes - elapsed);
    }
    return avgMinutes;
  }

  estimateAtPosition(params: {
    waitingOrdered: WaitTokenLike[];
    positionIndex: number;
    inProgress: WaitTokenLike[];
    capacity: number;
    avgMinutes: number;
    sampleSize: number;
    paused: boolean;
    now: Date;
  }): WaitEstimate {
    const { waitingOrdered, positionIndex, inProgress, capacity, avgMinutes, sampleSize, paused, now } = params;
    return estimateWait({
      waitingAhead: waitingOrdered.slice(0, Math.max(0, positionIndex)).map(() => ({ expectedMinutes: avgMinutes })),
      inProgress: inProgress.map((t) => ({ remainingMinutes: this.remainingMinutesForToken(t, avgMinutes, now) })),
      availableCounters: capacity,
      avgServiceMinutes: avgMinutes,
      historicalSampleSize: sampleSize,
      paused,
      now,
    });
  }
}
