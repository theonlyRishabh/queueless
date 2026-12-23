import { Injectable } from '@nestjs/common';
import type { Server } from 'socket.io';
import {
  SOCKET_EVENTS,
  SOCKET_ROOMS,
  type DisplayUpdatedPayload,
  type NotificationNewPayload,
  type QueueBroadcastPayload,
  type TicketUpdatedPayload,
} from '@queueless/shared';

/**
 * Thin wrapper around the Socket.IO server used by the rest of the application
 * to broadcast committed domain events. Kept free of auth dependencies so any
 * module (notifications, outbox, etc.) can emit without circular imports.
 */
@Injectable()
export class RealtimeService {
  private server: Server | null = null;

  attach(server: Server | null): void {
    this.server = server;
  }

  isAttached(): boolean {
    return this.server !== null;
  }

  private emitTo(rooms: string[], event: string, payload: unknown): void {
    const server = this.server;
    if (!server) return;
    if (rooms.length === 0) {
      server.emit(event, payload);
      return;
    }
    server.to(rooms.length === 1 ? rooms[0] : rooms).emit(event, payload);
  }

  /** Broadcast a staff-facing queue event to everyone watching the queue or org. */
  emitStaff(event: string, payload: QueueBroadcastPayload): void {
    this.emitTo([SOCKET_ROOMS.queue(payload.queueId), SOCKET_ROOMS.org(payload.organizationId)], event, payload);
  }

  emitTicket(payload: TicketUpdatedPayload): void {
    this.emitTo([SOCKET_ROOMS.ticket(payload.ticket.publicId)], SOCKET_EVENTS.TICKET_UPDATED, payload);
  }

  emitDisplay(queueId: string, payload: DisplayUpdatedPayload): void {
    this.emitTo([SOCKET_ROOMS.queueDisplays(queueId)], SOCKET_EVENTS.DISPLAY_UPDATED, payload);
  }

  emitNotification(userId: string, payload: NotificationNewPayload): void {
    this.emitTo([SOCKET_ROOMS.user(userId)], SOCKET_EVENTS.NOTIFICATION_NEW, payload);
  }

  emitToUser(userId: string, event: string, payload: unknown): void {
    this.emitTo([SOCKET_ROOMS.user(userId)], event, payload);
  }
}
