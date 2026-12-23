export type WaitConfidence = 'low' | 'medium' | 'high' | 'none';

export interface WaitEstimate {
  minMinutes: number;
  maxMinutes: number;
  confidence: WaitConfidence;
  peopleAhead: number;
  /** Total expected workload (in "single counter minutes") ahead of the customer. */
  workloadMinutes: number;
  /** Effective number of parallel service points used in the calculation. */
  capacity: number;
  updatedAt: string;
  basis: 'historical' | 'configured';
}

export interface WaitEstimateInput {
  /** Tokens ahead of the customer, in service order, with their expected service minutes. */
  waitingAhead: Array<{ expectedMinutes: number }>;
  /** Tokens currently called or in service (remaining minutes of work). */
  inProgress: Array<{ remainingMinutes: number }>;
  /** Number of active counters able to serve this queue (effective service capacity). */
  availableCounters: number;
  /** Average service duration in minutes (historical if reliable, else configured). */
  avgServiceMinutes: number;
  /** Number of historical completed services used to derive avgServiceMinutes. */
  historicalSampleSize?: number;
  /** Queue is paused: wait cannot be guaranteed, widen the band & lower confidence. */
  paused?: boolean;
  /** Reference time (ISO) recorded on the estimate. */
  now?: Date;
}

const FLOOR_MINUTES = 0;

function roundToStep(value: number, step: number, mode: 'floor' | 'ceil'): number {
  const q = value / step;
  const r = mode === 'floor' ? Math.floor(q) : Math.ceil(q);
  return r * step;
}

/**
 * Waiting-time prediction.
 *
 *   workload  = remaining work of in-progress services
 *             + sum(expected duration of each token ahead)
 *   capacity  = max(1, available counters)
 *   raw wait  = workload / capacity
 *
 * We intentionally report a range (never false precision). The range widens when
 * historical data is sparse or the queue is paused.
 */
export function estimateWait(input: WaitEstimateInput): WaitEstimate {
  const now = input.now ?? new Date();
  const capacity = Math.max(1, Math.floor(input.availableCounters || 1));
  const avg = Math.max(1, input.avgServiceMinutes || 10);

  const waitingWork = input.waitingAhead.reduce((sum, t) => sum + Math.max(1, t.expectedMinutes || avg), 0);
  const progressWork = input.inProgress.reduce((sum, t) => sum + Math.max(0, t.remainingMinutes), 0);
  const workloadMinutes = Math.round((waitingWork + progressWork) * 10) / 10;

  const raw = workloadMinutes / capacity;
  const paused = Boolean(input.paused);

  // Uncertainty band: tighter with more data/capacity, wider when paused.
  const lowFactor = paused ? 0.55 : 0.8;
  const highFactor = paused ? 1.9 : 1.3;

  let minMinutes = roundToStep(Math.max(FLOOR_MINUTES, raw * lowFactor), 5, 'floor');
  let maxMinutes = roundToStep(Math.max(0, raw * highFactor), 5, 'ceil');

  if (raw > 0 && maxMinutes <= minMinutes) maxMinutes = minMinutes + 5;
  if (raw <= 0) {
    minMinutes = 0;
    maxMinutes = 0;
  }
  minMinutes = Math.max(0, minMinutes);
  maxMinutes = Math.max(minMinutes, maxMinutes);

  const sample = input.historicalSampleSize ?? 0;
  let confidence: WaitConfidence;
  if (paused) confidence = 'low';
  else if (sample >= 30) confidence = 'high';
  else if (sample >= 8) confidence = 'medium';
  else if (workloadMinutes === 0) confidence = 'high';
  else confidence = 'low';

  return {
    minMinutes,
    maxMinutes,
    confidence,
    peopleAhead: input.waitingAhead.length,
    workloadMinutes,
    capacity,
    updatedAt: now.toISOString(),
    basis: sample >= 8 ? 'historical' : 'configured',
  };
}

/** Remaining minutes for a token that is CALLED or SERVING. */
export function remainingServiceMinutes(params: {
  status: 'CALLED' | 'SERVING';
  calledAt?: Date | string | null;
  servingStartedAt?: Date | string | null;
  avgServiceMinutes: number;
  now?: Date;
}): number {
  const now = params.now ?? new Date();
  const avg = Math.max(1, params.avgServiceMinutes);
  if (params.status === 'CALLED') {
    // Called but not yet started: assume the full service is still ahead (plus grace).
    const calledAt = params.calledAt ? new Date(params.calledAt).getTime() : now.getTime();
    const waited = Math.max(0, (now.getTime() - calledAt) / 60_000);
    if (waited > avg * 2) return avg; // stale call; don't overestimate forever
    return avg;
  }
  const started = params.servingStartedAt ? new Date(params.servingStartedAt).getTime() : now.getTime();
  const elapsed = Math.max(0, (now.getTime() - started) / 60_000);
  return Math.max(avg * 0.25, avg - elapsed);
}

export function formatEtaRange(eta: Pick<WaitEstimate, 'minMinutes' | 'maxMinutes'> | null | undefined): string {
  if (!eta) return '—';
  if (eta.maxMinutes <= 0) return 'Your turn now';
  if (eta.minMinutes === eta.maxMinutes) return `${eta.maxMinutes} min`;
  return `${eta.minMinutes}–${eta.maxMinutes} min`;
}

export const CONFIDENCE_LABELS: Record<WaitConfidence, string> = {
  high: 'High confidence',
  medium: 'Moderate confidence',
  low: 'Low confidence',
  none: 'No estimate yet',
};
