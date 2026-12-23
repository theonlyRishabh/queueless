import { describe, expect, it } from 'vitest';
import {
  availableActions,
  canPerformAction,
  compareQueueOrder,
  targetStatusForAction,
  TOKEN_STATUS_VALUES,
  TERMINAL_TOKEN_STATUSES,
  type TokenStatusValue,
} from '../index';

describe('queue token state machine', () => {
  it('allows the happy path WAITING -> CALLED -> SERVING -> COMPLETED', () => {
    expect(canPerformAction('WAITING', 'CALL')).toBe(true);
    expect(canPerformAction('CALLED', 'START')).toBe(true);
    expect(canPerformAction('SERVING', 'COMPLETE')).toBe(true);
    expect(targetStatusForAction('CALL')).toBe('CALLED');
    expect(targetStatusForAction('START')).toBe('SERVING');
    expect(targetStatusForAction('COMPLETE')).toBe('COMPLETED');
  });

  it('supports documented alternative paths', () => {
    expect(canPerformAction('WAITING', 'CANCEL')).toBe(true);
    expect(canPerformAction('CALLED', 'NO_SHOW')).toBe(true);
    expect(canPerformAction('CALLED', 'SKIP')).toBe(true);
    expect(canPerformAction('SKIPPED', 'REINSERT')).toBe(true);
    expect(targetStatusForAction('REINSERT')).toBe('WAITING');
    expect(canPerformAction('CALLED', 'RECALL')).toBe(true);
    expect(targetStatusForAction('RECALL')).toBe('CALLED');
  });

  it('rejects invalid transitions', () => {
    expect(canPerformAction('WAITING', 'START')).toBe(false);
    expect(canPerformAction('WAITING', 'COMPLETE')).toBe(false);
    expect(canPerformAction('WAITING', 'NO_SHOW')).toBe(false);
    expect(canPerformAction('CALLED', 'COMPLETE')).toBe(false);
    expect(canPerformAction('SERVING', 'CALL')).toBe(false);
    expect(canPerformAction('SERVING', 'CANCEL')).toBe(false);
    expect(canPerformAction('COMPLETED', 'CALL')).toBe(false);
    expect(canPerformAction('CANCELLED', 'REINSERT')).toBe(false);
    expect(canPerformAction('NO_SHOW', 'CALL')).toBe(false);
    expect(canPerformAction('EXPIRED', 'REINSERT')).toBe(false);
  });

  it('never allows a terminal status to transition anywhere', () => {
    for (const status of TERMINAL_TOKEN_STATUSES) {
      expect(availableActions(status)).toEqual([]);
    }
  });

  it('only exposes actions that map to a valid target status', () => {
    for (const status of TOKEN_STATUS_VALUES) {
      for (const action of availableActions(status)) {
        const target = targetStatusForAction(action) as TokenStatusValue;
        expect(TOKEN_STATUS_VALUES).toContain(target);
      }
    }
  });
});

describe('queue ordering', () => {
  const a = { priority: 0, joinedAt: '2026-01-01T10:00:00.000Z', sequence: 1 };
  const b = { priority: 0, joinedAt: '2026-01-01T10:05:00.000Z', sequence: 2 };
  const priority = { priority: 10, joinedAt: '2026-01-01T10:10:00.000Z', sequence: 3 };

  it('orders FCFS by join time', () => {
    const sorted = [b, a].sort((x, y) => compareQueueOrder('FCFS', x, y));
    expect(sorted.map((t) => t.sequence)).toEqual([1, 2]);
  });

  it('ignores priority when the queue policy is FCFS', () => {
    const sorted = [priority, a, b].sort((x, y) => compareQueueOrder('FCFS', x, y));
    expect(sorted.map((t) => t.sequence)).toEqual([1, 2, 3]);
  });

  it('honours priority first, then join time, under PRIORITY policy', () => {
    const sorted = [b, a, priority].sort((x, y) => compareQueueOrder('PRIORITY', x, y));
    expect(sorted.map((t) => t.sequence)).toEqual([3, 1, 2]);
  });
});
