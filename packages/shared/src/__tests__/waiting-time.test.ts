import { describe, expect, it } from 'vitest';
import { estimateWait, formatEtaRange, remainingServiceMinutes } from '../index';

const NOW = new Date('2026-01-01T10:00:00.000Z');

describe('waiting-time prediction', () => {
  it('returns zero wait for an empty queue', () => {
    const eta = estimateWait({ waitingAhead: [], inProgress: [], availableCounters: 1, avgServiceMinutes: 10, now: NOW });
    expect(eta.minMinutes).toBe(0);
    expect(eta.maxMinutes).toBe(0);
    expect(eta.peopleAhead).toBe(0);
    expect(eta.confidence).toBe('high');
  });

  it('divides workload across multiple available counters', () => {
    const single = estimateWait({
      waitingAhead: [{ expectedMinutes: 10 }, { expectedMinutes: 10 }, { expectedMinutes: 10 }],
      inProgress: [],
      availableCounters: 1,
      avgServiceMinutes: 10,
      now: NOW,
    });
    const double = estimateWait({
      waitingAhead: [{ expectedMinutes: 10 }, { expectedMinutes: 10 }, { expectedMinutes: 10 }],
      inProgress: [],
      availableCounters: 2,
      avgServiceMinutes: 10,
      now: NOW,
    });
    expect(single.workloadMinutes).toBe(30);
    expect(double.workloadMinutes).toBe(30);
    expect(double.capacity).toBe(2);
    expect(double.maxMinutes).toBeLessThan(single.maxMinutes);
    expect(double.minMinutes).toBeLessThan(single.minMinutes);
  });

  it('includes remaining work of in-progress services', () => {
    const eta = estimateWait({
      waitingAhead: [],
      inProgress: [{ remainingMinutes: 6 }],
      availableCounters: 1,
      avgServiceMinutes: 10,
      now: NOW,
    });
    expect(eta.minMinutes).toBe(0);
    expect(eta.maxMinutes).toBe(10);
  });

  it('never reports false precision: returns rounded 5-minute bands', () => {
    const eta = estimateWait({
      waitingAhead: [{ expectedMinutes: 7 }, { expectedMinutes: 7 }, { expectedMinutes: 7 }, { expectedMinutes: 7 }],
      inProgress: [{ remainingMinutes: 3 }],
      availableCounters: 2,
      avgServiceMinutes: 7,
      now: NOW,
    });
    expect(eta.minMinutes % 5).toBe(0);
    expect(eta.maxMinutes % 5).toBe(0);
    expect(eta.maxMinutes).toBeGreaterThan(eta.minMinutes);
    expect(eta.workloadMinutes).toBe(31);
  });

  it('raises confidence only with enough historical data', () => {
    const base = {
      waitingAhead: [{ expectedMinutes: 10 }],
      inProgress: [],
      availableCounters: 1,
      avgServiceMinutes: 10,
      now: NOW,
    };
    expect(estimateWait({ ...base, historicalSampleSize: 2 }).confidence).toBe('low');
    expect(estimateWait({ ...base, historicalSampleSize: 12 }).confidence).toBe('medium');
    expect(estimateWait({ ...base, historicalSampleSize: 40 }).confidence).toBe('high');
    expect(estimateWait({ ...base, historicalSampleSize: 40 }).basis).toBe('historical');
    expect(estimateWait({ ...base, historicalSampleSize: 2 }).basis).toBe('configured');
  });

  it('widens the band and lowers confidence when the queue is paused', () => {
    const active = estimateWait({ waitingAhead: [{ expectedMinutes: 10 }, { expectedMinutes: 10 }], inProgress: [], availableCounters: 1, avgServiceMinutes: 10, historicalSampleSize: 50, now: NOW });
    const paused = estimateWait({ waitingAhead: [{ expectedMinutes: 10 }, { expectedMinutes: 10 }], inProgress: [], availableCounters: 1, avgServiceMinutes: 10, historicalSampleSize: 50, paused: true, now: NOW });
    expect(paused.confidence).toBe('low');
    expect(paused.maxMinutes - paused.minMinutes).toBeGreaterThan(active.maxMinutes - active.minMinutes);
  });

  it('treats a zero counter count as one', () => {
    const eta = estimateWait({ waitingAhead: [{ expectedMinutes: 10 }], inProgress: [], availableCounters: 0, avgServiceMinutes: 10, now: NOW });
    expect(eta.capacity).toBe(1);
  });
});

describe('remainingServiceMinutes', () => {
  it('returns full average for a freshly called token', () => {
    expect(remainingServiceMinutes({ status: 'CALLED', calledAt: NOW, avgServiceMinutes: 10, now: NOW })).toBe(10);
  });
  it('subtracts elapsed time for a serving token', () => {
    const started = new Date(NOW.getTime() - 4 * 60_000);
    expect(remainingServiceMinutes({ status: 'SERVING', servingStartedAt: started, avgServiceMinutes: 10, now: NOW })).toBe(6);
  });
  it('never returns less than 25% of the average', () => {
    const started = new Date(NOW.getTime() - 60 * 60_000);
    expect(remainingServiceMinutes({ status: 'SERVING', servingStartedAt: started, avgServiceMinutes: 20, now: NOW })).toBe(5);
  });
});

describe('formatEtaRange', () => {
  it('formats ranges and zero waits', () => {
    expect(formatEtaRange({ minMinutes: 10, maxMinutes: 20 })).toBe('10–20 min');
    expect(formatEtaRange({ minMinutes: 0, maxMinutes: 0 })).toBe('Your turn now');
    expect(formatEtaRange(null)).toBe('—');
  });
});
