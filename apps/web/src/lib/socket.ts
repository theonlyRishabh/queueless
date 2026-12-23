'use client';

import { useEffect, useRef } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  SOCKET_EVENTS,
  type DisplayUpdatedPayload,
  type DisplayView,
  type NotificationNewPayload,
  type PublicTicketView,
  type QueueBroadcastPayload,
  type StaffQueueSnapshot,
  type TicketUpdatedPayload,
} from '@queueless/shared';
import { API_ORIGIN, getStoredToken } from './api';

const QUEUE_EVENTS = [
  SOCKET_EVENTS.QUEUE_UPDATED,
  SOCKET_EVENTS.QUEUE_PAUSED,
  SOCKET_EVENTS.QUEUE_RESUMED,
  SOCKET_EVENTS.QUEUE_CLOSED,
  SOCKET_EVENTS.TOKEN_CREATED,
  SOCKET_EVENTS.TOKEN_CALLED,
  SOCKET_EVENTS.TOKEN_RECALLED,
  SOCKET_EVENTS.TOKEN_SERVING,
  SOCKET_EVENTS.TOKEN_COMPLETED,
  SOCKET_EVENTS.TOKEN_SKIPPED,
  SOCKET_EVENTS.TOKEN_CANCELLED,
  SOCKET_EVENTS.TOKEN_NO_SHOW,
  SOCKET_EVENTS.TOKEN_REINSERTED,
  SOCKET_EVENTS.TOKEN_UPDATED,
] as const;

function connect(token: string): Socket {
  return io(API_ORIGIN, {
    path: '/socket.io',
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 1500,
    reconnectionDelayMax: 8000,
  });
}

export function useQueueSocket(
  queueId: string | null,
  handlers: {
    onSnapshot?: (snapshot: StaffQueueSnapshot, event: string) => void;
    onConnected?: (connected: boolean) => void;
  },
): void {
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    if (!queueId) return;
    const token = getStoredToken();
    if (!token) return;
    const socket = connect(token);
    const onEvent = (event: string) => (payload: QueueBroadcastPayload) => {
      if (payload?.snapshot && ref.current.onSnapshot) ref.current.onSnapshot(payload.snapshot, event);
    };
    const subscriptions = QUEUE_EVENTS.map((ev) => [ev, onEvent(ev)] as const);
    for (const [ev, fn] of subscriptions) socket.on(ev, fn);
    socket.on('connect', () => {
      socket.emit('subscribe', { scope: 'queue', queueId }, (ack?: { ok: boolean; error?: string }) => {
        ref.current.onConnected?.(Boolean(ack?.ok));
      });
    });
    socket.on('disconnect', () => ref.current.onConnected?.(false));
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [queueId]);
}

export function useTicketSocket(
  publicId: string | null,
  accessKey: string | null,
  onTicket: (ticket: PublicTicketView) => void,
): void {
  const ref = useRef(onTicket);
  ref.current = onTicket;

  useEffect(() => {
    if (!publicId || !accessKey) return;
    const token = getStoredToken();
    if (!token) return;
    const socket = connect(token);
    const handler = (payload: TicketUpdatedPayload) => {
      if (payload?.ticket) ref.current(payload.ticket);
    };
    socket.on(SOCKET_EVENTS.TICKET_UPDATED, handler);
    socket.on('connect', () => {
      socket.emit('subscribe', { scope: 'ticket', publicId, accessKey });
    });
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [publicId, accessKey]);
}

export function useDisplaySocket(publicDisplayId: string | null, onView: (view: DisplayView) => void): void {
  const ref = useRef(onView);
  ref.current = onView;

  useEffect(() => {
    if (!publicDisplayId) return;
    const token = getStoredToken();
    if (!token) return;
    const socket = connect(token);
    const handler = (payload: DisplayUpdatedPayload) => {
      if (payload?.view) ref.current(payload.view);
    };
    socket.on(SOCKET_EVENTS.DISPLAY_UPDATED, handler);
    socket.on('connect', () => {
      socket.emit('subscribe', { scope: 'display', publicDisplayId });
    });
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [publicDisplayId]);
}

export function useUserSocket(onNotification: (n: NotificationNewPayload['notification']) => void): void {
  const ref = useRef(onNotification);
  ref.current = onNotification;
  const token = typeof window !== 'undefined' ? getStoredToken() : null;

  useEffect(() => {
    if (!token) return;
    const socket = connect(token);
    socket.on(SOCKET_EVENTS.NOTIFICATION_NEW, (payload: NotificationNewPayload) => {
      if (payload?.notification) ref.current(payload.notification);
    });
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [token]);
}
