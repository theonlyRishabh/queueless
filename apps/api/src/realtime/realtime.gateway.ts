import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import type { Server as HttpServer } from 'node:http';
import { Server, Socket } from 'socket.io';
import {
  isBranchScopedRole,
  SOCKET_EVENTS,
  SOCKET_ROOMS,
  type SocketAck,
} from '@queueless/shared';
import { AuthService } from '../auth/auth.service';
import type { RequestAuth } from '../common/request.types';
import { AppConfigService } from '../core/config.service';
import { CryptoService } from '../core/crypto.service';
import { DatabaseService } from '../core/database.service';
import { RealtimeService } from './realtime.service';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function extractSocketToken(socket: Socket): string | null {
  const auth = socket.handshake.auth as Record<string, unknown> | undefined;
  if (auth && typeof auth.token === 'string' && auth.token.trim()) return auth.token.trim();
  const header = socket.handshake.headers.authorization;
  if (typeof header === 'string' && header.toLowerCase().startsWith('bearer ')) {
    const token = header.slice(7).trim();
    if (token) return token;
  }
  const cookie = socket.handshake.headers.cookie;
  if (typeof cookie === 'string') {
    const match = /(?:^|;\s*)ql_access=([^;]+)/.exec(cookie);
    if (match) {
      try {
        return decodeURIComponent(match[1]);
      } catch {
        return match[1];
      }
    }
  }
  return null;
}

function readAuth(socket: Socket): RequestAuth | undefined {
  return (socket.data as { auth?: RequestAuth }).auth;
}

/**
 * Socket.IO server attached to the same HTTP server as the REST API.
 * Rooms:
 *   user:<userId>          - personal notifications (joined on connect)
 *   org:<orgId>            - org-wide staff dashboards (OWNERs / platform admins)
 *   queue:<queueId>        - a single live queue (authorised staff)
 *   ticket:<publicId>      - one customer ticket (access key required)
 *   queue-display:<qId>    - public TV displays for a queue
 */
@Injectable()
export class RealtimeGateway implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('RealtimeGateway');
  private io: Server | null = null;
  private redisClients: Redis[] = [];

  constructor(
    private readonly config: AppConfigService,
    private readonly adapterHost: HttpAdapterHost,
    private readonly auth: AuthService,
    private readonly db: DatabaseService,
    private readonly crypto: CryptoService,
    private readonly realtime: RealtimeService,
  ) {}

  onApplicationBootstrap(): void {
    if (this.io) return;
    const httpServer = this.adapterHost.httpAdapter?.getHttpServer?.() as HttpServer | undefined;
    if (!httpServer) {
      this.logger.warn('HTTP adapter not available; realtime gateway not started');
      return;
    }
    const io = new Server(httpServer, {
      path: '/socket.io',
      serveClient: false,
      cors: { origin: this.config.corsOrigins, credentials: true },
    });

    if (this.config.redisUrl) {
      try {
        const pub = new Redis(this.config.redisUrl, { maxRetriesPerRequest: 2 });
        const sub = pub.duplicate();
        pub.on('error', (err) => this.logger.warn(`Redis pub error: ${err.message}`));
        sub.on('error', (err) => this.logger.warn(`Redis sub error: ${err.message}`));
        io.adapter(createAdapter(pub, sub));
        this.redisClients.push(pub, sub);
        this.logger.log('Realtime gateway using Redis adapter');
      } catch (err) {
        this.logger.warn(`Failed to enable Redis adapter, falling back to in-memory: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    io.on('connection', (socket) => {
      void this.onConnection(socket);
    });
    this.io = io;
    this.realtime.attach(io);
    this.logger.log('Realtime gateway started on /socket.io');
  }

  onModuleDestroy(): void {
    this.realtime.attach(null);
    if (this.io) {
      this.io.close();
      this.io = null;
    }
    for (const client of this.redisClients) {
      client.disconnect();
    }
    this.redisClients = [];
  }

  private async onConnection(socket: Socket): Promise<void> {
    try {
      const token = extractSocketToken(socket);
      if (!token) {
        socket.disconnect(true);
        return;
      }
      const authCtx = await this.auth.authenticate(token);
      if (!authCtx) {
        socket.disconnect(true);
        return;
      }
      (socket.data as { auth?: RequestAuth }).auth = authCtx;
      await socket.join(SOCKET_ROOMS.user(authCtx.user.id));

      socket.on(SOCKET_EVENTS.SUBSCRIBE, (payload: unknown, ack?: (res: SocketAck) => void) => {
        void this.handleSubscribe(socket, payload)
          .then((res) => {
            if (typeof ack === 'function') ack(res);
          })
          .catch((err: unknown) => {
            if (typeof ack === 'function') ack({ ok: false, error: err instanceof Error ? err.message : 'Subscription failed' });
          });
      });
      socket.on(SOCKET_EVENTS.UNSUBSCRIBE, (payload: unknown, ack?: (res: SocketAck) => void) => {
        void this.handleUnsubscribe(socket, payload)
          .then((res) => {
            if (typeof ack === 'function') ack(res);
          })
          .catch(() => {
            if (typeof ack === 'function') ack({ ok: false, error: 'Unsubscribe failed' });
          });
      });
    } catch (err) {
      this.logger.warn(`Socket connection failed: ${err instanceof Error ? err.message : String(err)}`);
      socket.disconnect(true);
    }
  }

  private async handleSubscribe(socket: Socket, payload: unknown): Promise<SocketAck> {
    const authCtx = readAuth(socket);
    if (!authCtx) return { ok: false, error: 'Not authenticated' };
    if (!payload || typeof payload !== 'object') return { ok: false, error: 'Invalid subscription payload' };
    const p = payload as Record<string, unknown>;

    if (p.scope === 'org') {
      const orgIds = authCtx.memberships.filter((m) => m.role === 'OWNER' && m.organizationStatus === 'ACTIVE').map((m) => m.organizationId);
      if (orgIds.length === 0) return { ok: false, error: 'Not allowed to subscribe to organization events' };
      for (const orgId of orgIds) await socket.join(SOCKET_ROOMS.org(orgId));
      return { ok: true };
    }

    if (p.scope === 'queue') {
      if (typeof p.queueId !== 'string' || !UUID_RE.test(p.queueId)) return { ok: false, error: 'Invalid queue id' };
      const queue = await this.db.withSystem((tx) =>
        tx.queue.findUnique({
          where: { id: p.queueId as string },
          select: {
            id: true,
            organizationId: true,
            branchId: true,
            organization: { select: { status: true, deletedAt: true } },
          },
        }),
      );
      if (!queue || queue.organization.deletedAt) return { ok: false, error: 'Queue not found' };
      if (!authCtx.isPlatformAdmin) {
        const membership = authCtx.memberships.find((m) => m.organizationId === queue.organizationId && m.organizationStatus === 'ACTIVE');
        if (!membership) return { ok: false, error: 'Access denied' };
        if (isBranchScopedRole(membership.role) && !membership.branchIds.includes(queue.branchId)) {
          return { ok: false, error: 'Access denied' };
        }
      }
      await socket.join(SOCKET_ROOMS.queue(queue.id));
      return { ok: true };
    }

    if (p.scope === 'ticket') {
      if (typeof p.publicId !== 'string' || typeof p.accessKey !== 'string') return { ok: false, error: 'Invalid ticket subscription' };
      const token = await this.db.withSystem((tx) =>
        tx.queueToken.findUnique({ where: { publicId: p.publicId as string }, select: { accessKeyHash: true } }),
      );
      if (!token || !this.crypto.safeEqual(token.accessKeyHash, this.crypto.sha256(p.accessKey as string))) {
        return { ok: false, error: 'Invalid ticket key' };
      }
      await socket.join(SOCKET_ROOMS.ticket(p.publicId as string));
      return { ok: true };
    }

    if (p.scope === 'display') {
      if (typeof p.publicDisplayId !== 'string' || !p.publicDisplayId) return { ok: false, error: 'Invalid display id' };
      const display = await this.db.withSystem((tx) =>
        tx.displayDevice.findUnique({
          where: { publicDisplayId: p.publicDisplayId as string },
          select: { queueId: true, isActive: true, revokedAt: true },
        }),
      );
      if (!display || !display.isActive || display.revokedAt || !display.queueId) return { ok: false, error: 'Display not found' };
      await socket.join(SOCKET_ROOMS.queueDisplays(display.queueId));
      return { ok: true };
    }

    return { ok: false, error: 'Unsupported subscription scope' };
  }

  private async handleUnsubscribe(socket: Socket, payload: unknown): Promise<SocketAck> {
    if (!payload || typeof payload !== 'object') return { ok: false, error: 'Invalid payload' };
    const p = payload as Record<string, unknown>;
    if (p.scope === 'org') {
      const rooms = [...socket.rooms].filter((r) => r.startsWith('org:'));
      await Promise.all(rooms.map((r) => socket.leave(r)));
      return { ok: true };
    }
    if (p.scope === 'queue' && typeof p.queueId === 'string') {
      await socket.leave(SOCKET_ROOMS.queue(p.queueId));
      return { ok: true };
    }
    if (p.scope === 'ticket' && typeof p.publicId === 'string') {
      await socket.leave(SOCKET_ROOMS.ticket(p.publicId));
      return { ok: true };
    }
    if (p.scope === 'display' && typeof p.publicDisplayId === 'string') {
      const display = await this.db.withSystem((tx) =>
        tx.displayDevice.findUnique({ where: { publicDisplayId: p.publicDisplayId as string }, select: { queueId: true } }),
      );
      if (display?.queueId) await socket.leave(SOCKET_ROOMS.queueDisplays(display.queueId));
      return { ok: true };
    }
    return { ok: false, error: 'Unsupported subscription scope' };
  }
}
