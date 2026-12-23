import type { Branch, Counter, Organization, Queue, QueueToken, Service, DisplayDevice } from '@queueless/database';
import type { WaitEstimate } from '@queueless/shared';
import type { Tx } from '@queueless/database';

export interface QueueContext {
  queue: Queue;
  service: Service;
  branch: Branch;
  org: Organization;
  timezone: string;
}

export interface TokenRow extends QueueToken {
  counter: { name: string } | null;
}

export interface CounterWithRelations extends Counter {
  services: Array<{ serviceId: string }>;
  assignments: Array<{ membershipId: string; membership: { user: { name: string } } }>;
}

export interface WaitingEntry {
  token: TokenRow;
  position: number;
  eta: WaitEstimate;
}

export interface QueueBoard {
  ctx: QueueContext;
  serviceDate: Date;
  serviceDateStr: string;
  now: Date;
  policy: 'PRIORITY' | 'FCFS';
  avgMinutes: number;
  sampleSize: number;
  capacity: number;
  counters: CounterWithRelations[];
  tokensRaw: TokenRow[];
  rawById: Map<string, TokenRow>;
  waiting: WaitingEntry[];
  inProgress: TokenRow[];
  skipped: TokenRow[];
  tokensById: Map<string, import('@queueless/shared').StaffQueueToken>;
  newJoinerEta: WaitEstimate;
  snapshot: import('@queueless/shared').StaffQueueSnapshot;
}

export type QueueTx = Tx;

export type DisplayRow = DisplayDevice;
export type { Organization };
