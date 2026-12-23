import type { QueueStatusValue, TokenStatusValue } from './constants';

export const TOKEN_ACTIONS = ['CALL', 'RECALL', 'START', 'COMPLETE', 'SKIP', 'NO_SHOW', 'CANCEL', 'REINSERT', 'EXPIRE'] as const;
export type TokenAction = (typeof TOKEN_ACTIONS)[number];

export interface TransitionRule {
  from: readonly TokenStatusValue[];
  to: TokenStatusValue;
  label: string;
}

/**
 * Controlled queue token state machine.
 *
 *   WAITING  -> CALLED | CANCELLED | EXPIRED
 *   CALLED   -> SERVING | NO_SHOW | SKIPPED | CANCELLED
 *   SERVING  -> COMPLETED
 *   SKIPPED  -> WAITING (reinsert) | EXPIRED
 *   COMPLETED, CANCELLED, NO_SHOW, EXPIRED are terminal.
 *
 * RECALL keeps a CALLED token in CALLED and re-announces it.
 */
export const TOKEN_TRANSITIONS: Record<TokenAction, TransitionRule> = {
  CALL: { from: ['WAITING'], to: 'CALLED', label: 'Call' },
  RECALL: { from: ['CALLED'], to: 'CALLED', label: 'Recall' },
  START: { from: ['CALLED'], to: 'SERVING', label: 'Start service' },
  COMPLETE: { from: ['SERVING'], to: 'COMPLETED', label: 'Complete' },
  SKIP: { from: ['WAITING', 'CALLED'], to: 'SKIPPED', label: 'Skip' },
  NO_SHOW: { from: ['CALLED'], to: 'NO_SHOW', label: 'Mark no-show' },
  CANCEL: { from: ['WAITING', 'CALLED'], to: 'CANCELLED', label: 'Cancel' },
  REINSERT: { from: ['SKIPPED'], to: 'WAITING', label: 'Reinsert' },
  EXPIRE: { from: ['WAITING', 'CALLED', 'SKIPPED'], to: 'EXPIRED', label: 'Expire' },
};

export function canPerformAction(status: TokenStatusValue, action: TokenAction): boolean {
  return TOKEN_TRANSITIONS[action].from.includes(status);
}

export function targetStatusForAction(action: TokenAction): TokenStatusValue {
  return TOKEN_TRANSITIONS[action].to;
}

export function assertValidTransition(status: TokenStatusValue, action: TokenAction): void {
  if (!canPerformAction(status, action)) {
    throw new Error(`Invalid queue transition: cannot ${action} a token that is ${status}`);
  }
}

export function availableActions(status: TokenStatusValue): TokenAction[] {
  return TOKEN_ACTIONS.filter((action) => canPerformAction(status, action));
}

export type QueueEventType =
  | 'TOKEN_CREATED'
  | 'TOKEN_CALLED'
  | 'TOKEN_RECALLED'
  | 'SERVICE_STARTED'
  | 'SERVICE_COMPLETED'
  | 'TOKEN_SKIPPED'
  | 'TOKEN_CANCELLED'
  | 'TOKEN_NO_SHOW'
  | 'TOKEN_REINSERTED'
  | 'TOKEN_TRANSFERRED'
  | 'TOKEN_EXPIRED'
  | 'QUEUE_PAUSED'
  | 'QUEUE_RESUMED'
  | 'QUEUE_CLOSED'
  | 'QUEUE_REOPENED'
  | 'COUNTER_UPDATED'
  | 'STAFF_AVAILABILITY';

export const ACTION_EVENT_MAP: Record<TokenAction, QueueEventType> = {
  CALL: 'TOKEN_CALLED',
  RECALL: 'TOKEN_RECALLED',
  START: 'SERVICE_STARTED',
  COMPLETE: 'SERVICE_COMPLETED',
  SKIP: 'TOKEN_SKIPPED',
  NO_SHOW: 'TOKEN_NO_SHOW',
  CANCEL: 'TOKEN_CANCELLED',
  REINSERT: 'TOKEN_REINSERTED',
  EXPIRE: 'TOKEN_EXPIRED',
};

/**
 * Queue ordering policy.
 *
 * 1. Higher `priority` first (staff-granted priority, e.g. senior citizens, emergency).
 *    Priority is only honoured when the queue's priorityPolicy is PRIORITY (or the
 *    service has priority enabled); otherwise it is ignored for ordering.
 * 2. Earlier `joinedAt` first (First Come, First Served).
 * 3. Lower `sequence` first as a deterministic tiebreaker.
 *
 * Appointments never silently jump ahead of walk-ins: an appointment becomes a normal
 * token at check-in, ordered by join time unless staff explicitly grant priority.
 */
export interface QueueOrderable {
  priority: number;
  joinedAt: Date | string;
  sequence: number;
}

export function compareQueueOrder(priorityPolicy: string, a: QueueOrderable, b: QueueOrderable): number {
  if (priorityPolicy === 'PRIORITY') {
    const pa = a.priority ?? 0;
    const pb = b.priority ?? 0;
    if (pa !== pb) return pb - pa;
  }
  const ta = new Date(a.joinedAt).getTime();
  const tb = new Date(b.joinedAt).getTime();
  if (ta !== tb) return ta - tb;
  return a.sequence - b.sequence;
}

export function isQueueAcceptingTokens(status: QueueStatusValue): boolean {
  return status === 'OPEN';
}

export const QUEUE_TRANSITIONS: Record<string, QueueStatusValue[]> = {
  OPEN: ['PAUSED', 'CLOSED'],
  PAUSED: ['OPEN', 'CLOSED'],
  CLOSED: ['OPEN'],
};
