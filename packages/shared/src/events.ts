import type { QueueStatusValue, TokenStatusValue } from './constants';
import type { DisplayView, PublicTicketView, StaffQueueSnapshot } from './types';

// ---------------------------------------------------------------------------
// Room naming & socket event names (shared by API gateway and web client)
// ---------------------------------------------------------------------------

export const SOCKET_ROOMS = {
  org: (orgId: string) => `org:${orgId}`,
  branch: (branchId: string) => `branch:${branchId}`,
  queue: (queueId: string) => `queue:${queueId}`,
  queueDisplays: (queueId: string) => `queue-display:${queueId}`,
  ticket: (publicId: string) => `ticket:${publicId}`,
  user: (userId: string) => `user:${userId}`,
} as const;

export const SOCKET_EVENTS = {
  // client -> server
  SUBSCRIBE: 'subscribe',
  UNSUBSCRIBE: 'unsubscribe',
  // server -> client
  QUEUE_UPDATED: 'queue:updated',
  QUEUE_PAUSED: 'queue:paused',
  QUEUE_RESUMED: 'queue:resumed',
  QUEUE_CLOSED: 'queue:closed',
  TOKEN_CREATED: 'token:created',
  TOKEN_CALLED: 'token:called',
  TOKEN_RECALLED: 'token:recalled',
  TOKEN_SERVING: 'token:serving',
  TOKEN_COMPLETED: 'token:completed',
  TOKEN_SKIPPED: 'token:skipped',
  TOKEN_CANCELLED: 'token:cancelled',
  TOKEN_NO_SHOW: 'token:no_show',
  TOKEN_REINSERTED: 'token:reinserted',
  TOKEN_UPDATED: 'token:updated',
  COUNTER_UPDATED: 'counter:updated',
  STAFF_AVAILABILITY: 'staff:availability',
  TICKET_UPDATED: 'ticket:updated',
  DISPLAY_UPDATED: 'display:updated',
  NOTIFICATION_NEW: 'notification:new',
} as const;

export type SocketEventName = (typeof SOCKET_EVENTS)[keyof typeof SOCKET_EVENTS];

/** Broadcast to staff sockets in a queue/org room after a committed queue mutation. */
export interface QueueBroadcastPayload {
  eventId: string;
  type: string;
  queueId: string;
  organizationId: string;
  branchId: string;
  eventType: string;
  at: string;
  snapshot: StaffQueueSnapshot;
  tokenNumber?: string | null;
}

export interface TicketUpdatedPayload {
  eventId: string;
  ticket: PublicTicketView;
}

export interface DisplayUpdatedPayload {
  eventId: string;
  displayId: string;
  view: DisplayView;
}

export interface NotificationNewPayload {
  eventId: string;
  notification: {
    id: string;
    title: string;
    body: string;
    type: string;
    link?: string | null;
    createdAt: string;
  };
}

export interface StaffAvailabilityPayload {
  eventId: string;
  queueId: string | null;
  branchId: string;
  at: string;
  snapshot?: StaffQueueSnapshot;
}

export type SocketSubscribePayload =
  | { scope: 'org' }
  | { scope: 'queue'; queueId: string }
  | { scope: 'ticket'; publicId: string; accessKey: string }
  | { scope: 'display'; publicDisplayId: string };

export interface SocketAck {
  ok: boolean;
  error?: string;
}

export interface ServerToClientEvents {
  'queue:updated': (payload: QueueBroadcastPayload) => void;
  'queue:paused': (payload: QueueBroadcastPayload) => void;
  'queue:resumed': (payload: QueueBroadcastPayload) => void;
  'queue:closed': (payload: QueueBroadcastPayload) => void;
  'token:created': (payload: QueueBroadcastPayload) => void;
  'token:called': (payload: QueueBroadcastPayload) => void;
  'token:recalled': (payload: QueueBroadcastPayload) => void;
  'token:serving': (payload: QueueBroadcastPayload) => void;
  'token:completed': (payload: QueueBroadcastPayload) => void;
  'token:skipped': (payload: QueueBroadcastPayload) => void;
  'token:cancelled': (payload: QueueBroadcastPayload) => void;
  'token:no_show': (payload: QueueBroadcastPayload) => void;
  'token:reinserted': (payload: QueueBroadcastPayload) => void;
  'token:updated': (payload: QueueBroadcastPayload) => void;
  'counter:updated': (payload: { eventId: string; branchId: string; at: string }) => void;
  'staff:availability': (payload: StaffAvailabilityPayload) => void;
  'ticket:updated': (payload: TicketUpdatedPayload) => void;
  'display:updated': (payload: DisplayUpdatedPayload) => void;
  'notification:new': (payload: NotificationNewPayload) => void;
}

/** Map queue event types to socket events for staff rooms. */
export const EVENT_TO_SOCKET: Record<string, string> = {
  TOKEN_CREATED: SOCKET_EVENTS.TOKEN_CREATED,
  TOKEN_CALLED: SOCKET_EVENTS.TOKEN_CALLED,
  TOKEN_RECALLED: SOCKET_EVENTS.TOKEN_RECALLED,
  SERVICE_STARTED: SOCKET_EVENTS.TOKEN_SERVING,
  SERVICE_COMPLETED: SOCKET_EVENTS.TOKEN_COMPLETED,
  TOKEN_SKIPPED: SOCKET_EVENTS.TOKEN_SKIPPED,
  TOKEN_CANCELLED: SOCKET_EVENTS.TOKEN_CANCELLED,
  TOKEN_NO_SHOW: SOCKET_EVENTS.TOKEN_NO_SHOW,
  TOKEN_REINSERTED: SOCKET_EVENTS.TOKEN_REINSERTED,
  TOKEN_TRANSFERRED: SOCKET_EVENTS.TOKEN_UPDATED,
  TOKEN_EXPIRED: SOCKET_EVENTS.TOKEN_UPDATED,
  QUEUE_PAUSED: SOCKET_EVENTS.QUEUE_PAUSED,
  QUEUE_RESUMED: SOCKET_EVENTS.QUEUE_RESUMED,
  QUEUE_CLOSED: SOCKET_EVENTS.QUEUE_CLOSED,
  QUEUE_REOPENED: SOCKET_EVENTS.QUEUE_RESUMED,
  COUNTER_UPDATED: SOCKET_EVENTS.COUNTER_UPDATED,
  STAFF_AVAILABILITY: SOCKET_EVENTS.STAFF_AVAILABILITY,
};

/** Statuses that count as active/occupying a place in the queue. */
export const AHEAD_STATUSES: readonly TokenStatusValue[] = ['WAITING', 'CALLED', 'SERVING'];

export type { QueueStatusValue };
