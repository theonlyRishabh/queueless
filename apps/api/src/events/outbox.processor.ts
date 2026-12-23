import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import type { OutboxEvent } from '@queueless/database';
import {
  APPROACHING_THRESHOLD,
  EVENT_TO_SOCKET,
  serviceDateValue,
  SOCKET_EVENTS,
  type DisplayView,
  type NotificationEventKey,
  type QueueBroadcastPayload,
  type PublicTicketView,
} from '@queueless/shared';
import { AppConfigService } from '../core/config.service';
import { DatabaseService } from '../core/database.service';
import { OutboxService } from '../core/outbox.service';
import { NotificationsService } from '../notifications/notifications.service';
import { QueueViewService } from '../queue/queue-view.service';
import type { QueueBoard, TokenRow } from '../queue/queue.types';
import { RealtimeService } from '../realtime/realtime.service';

const MAX_OUTBOX_ATTEMPTS = 5;
const BATCH_SIZE = 25;

function str(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

function strArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

/**
 * Transactional outbox processor.
 *
 * Domain mutations write an `outbox_events` row in the same DB transaction.
 * This worker polls/kicks, re-reads the committed queue state, creates customer
 * notification deliveries, and broadcasts Socket.IO events AFTER commit.
 */
@Injectable()
export class OutboxProcessor implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('OutboxProcessor');
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private stopping = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly config: AppConfigService,
    private readonly view: QueueViewService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
    private readonly outbox: OutboxService,
  ) {}

  onApplicationBootstrap(): void {
    this.outbox.registerKickHandler(() => void this.drain());
    this.timer = setInterval(() => void this.drain(), this.config.outboxPollIntervalMs);
    this.timer.unref?.();
    const immediate = setTimeout(() => void this.drain(), 0);
    immediate.unref?.();
  }

  onModuleDestroy(): void {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Process pending events & deliveries until the queues are empty (or not running). */
  async drain(): Promise<void> {
    if (this.running || this.stopping) return;
    this.running = true;
    try {
      for (let i = 0; i < 20; i += 1) {
        const processed = await this.processBatch(BATCH_SIZE);
        if (processed === 0) break;
      }
      for (let i = 0; i < 20; i += 1) {
        const processed = await this.notifications.processPendingDeliveries(BATCH_SIZE);
        if (processed === 0) break;
      }
    } catch (err) {
      this.logger.error(`Outbox drain failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      this.running = false;
    }
  }

  private async claim(limit: number): Promise<string[]> {
    const rows = await this.db.withSystem((tx) =>
      tx.$queryRaw<Array<{ id: string }>>`
        UPDATE outbox_events
        SET status = 'PROCESSING', attempts = attempts + 1
        WHERE id IN (
          SELECT id FROM outbox_events
          WHERE status = 'PENDING' AND available_at <= now()
          ORDER BY created_at ASC
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
        )
        RETURNING id
      `,
    );
    return rows.map((r) => r.id);
  }

  private async processBatch(limit: number): Promise<number> {
    const ids = await this.claim(limit);
    let processed = 0;
    for (const id of ids) {
      const event = await this.db.withSystem((tx) => tx.outboxEvent.findUnique({ where: { id } }));
      if (!event) continue;
      try {
        await this.processEvent(event);
        await this.db.withSystem((tx) =>
          tx.outboxEvent.update({ where: { id: event.id }, data: { status: 'PROCESSED', processedAt: new Date(), lastError: null } }),
        );
        processed += 1;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.error(`Outbox event ${event.id} (${event.eventType}) failed: ${message}`);
        const exhausted = event.attempts >= MAX_OUTBOX_ATTEMPTS;
        await this.db.withSystem((tx) =>
          tx.outboxEvent.update({
            where: { id: event.id },
            data: exhausted
              ? { status: 'FAILED', lastError: message.slice(0, 500) }
              : {
                  status: 'PENDING',
                  lastError: message.slice(0, 500),
                  availableAt: new Date(Date.now() + Math.min(30_000, 500 * 2 ** Math.min(event.attempts, 6))),
                },
          }),
        );
      }
    }
    return processed;
  }

  private async processEvent(event: OutboxEvent): Promise<void> {
    const organizationId = event.organizationId;
    const queueId = event.queueId;
    if (!organizationId || !queueId) {
      this.logger.warn(`Outbox event ${event.id} (${event.eventType}) has no tenant/queue; skipping`);
      return;
    }
    const payload = ((event.payload ?? {}) as Record<string, unknown>) || {};
    const eventType = event.eventType;

    const committed = await this.db.withTenant(organizationId, async (tx) => {
      const ctx = await this.view.loadQueueContext(tx, organizationId, queueId);
      const now = new Date();
      const serviceDate = serviceDateValue(now, ctx.timezone);
      const board = await this.view.computeBoard(tx, ctx, serviceDate, now);

      const tokenById = (id: string | null): TokenRow | null => (id ? board.rawById.get(id) ?? null : null);
      const varsFor = (token: TokenRow): Record<string, string | number | null> => {
        const waitingEntry = board.waiting.find((w) => w.token.id === token.id);
        const peopleAhead = token.status === 'WAITING' ? Math.max(0, (waitingEntry?.position ?? 1) - 1 + board.inProgress.length) : 0;
        const eta = waitingEntry?.eta ?? board.newJoinerEta;
        return {
          organizationName: ctx.org.name,
          customerName: token.customerName,
          tokenNumber: token.tokenNumber,
          serviceName: ctx.service.name,
          branchName: ctx.branch.name,
          queueName: ctx.queue.name,
          counterName: token.counter?.name ?? 'the counter',
          peopleAhead,
          etaRange: `${eta.minMinutes}–${eta.maxMinutes} min`,
        };
      };
      const enqueueFor = async (eventKey: NotificationEventKey, token: TokenRow, suffix?: string): Promise<void> => {
        await this.notifications.enqueueTokenEvent(tx, {
          organizationId,
          org: ctx.org,
          eventKey,
          token: {
            id: token.id,
            publicId: token.publicId,
            customerName: token.customerName,
            customerPhone: token.customerPhone,
            customerEmail: token.customerEmail,
          },
          vars: varsFor(token),
          idempotencySuffix: suffix,
        });
      };

      const focusToken = tokenById(str(payload.tokenId));
      const expiredIds = strArray(payload.expiredTokenIds);

      switch (eventType) {
        case 'TOKEN_CREATED':
          if (focusToken && payload.sendNotification !== false) await enqueueFor('TOKEN_CREATED', focusToken);
          break;
        case 'TOKEN_CALLED':
        case 'TOKEN_RECALLED':
          if (focusToken) await enqueueFor('TURN_CALLED', focusToken, event.id);
          break;
        case 'QUEUE_PAUSED':
          for (const entry of board.waiting) await enqueueFor('QUEUE_PAUSED', entry.token, event.id);
          break;
        case 'QUEUE_CLOSED':
          for (const id of expiredIds) {
            const token = board.rawById.get(id);
            if (token) await enqueueFor('QUEUE_CLOSED', token, event.id);
          }
          break;
        case 'TOKEN_CANCELLED':
          if (focusToken && payload.byCustomer !== true) await enqueueFor('TOKEN_CANCELLED', focusToken);
          break;
        default:
          break;
      }

      // One-time "turn approaching" nudge for waiting tokens close to the front.
      if (ctx.queue.status === 'OPEN' && eventType !== 'QUEUE_PAUSED' && eventType !== 'QUEUE_CLOSED') {
        for (const entry of board.waiting) {
          const peopleAhead = entry.position - 1 + board.inProgress.length;
          if (peopleAhead <= APPROACHING_THRESHOLD) {
            await enqueueFor('TURN_APPROACHING', entry.token, 'approaching');
          }
        }
      }

      // Ticket views: active tokens + the token affected by this event (even if terminal).
      const ticketTokenIds = new Set<string>();
      for (const t of board.tokensRaw) {
        if (t.status === 'WAITING' || t.status === 'CALLED' || t.status === 'SERVING') ticketTokenIds.add(t.id);
      }
      if (focusToken) ticketTokenIds.add(focusToken.id);
      for (const id of expiredIds) ticketTokenIds.add(id);
      const ticketMap = new Map<string, PublicTicketView>();
      for (const id of ticketTokenIds) {
        const token = board.rawById.get(id);
        if (!token) continue;
        const view = this.view.buildTicketViewFromBoard(ctx, board, token, { canCancel: false });
        ticketMap.set(view.publicId, view);
      }

      // Display views for all active displays on this queue.
      const displays = await tx.displayDevice.findMany({
        where: { organizationId, queueId, isActive: true, revokedAt: null },
      });
      const announcement = this.buildAnnouncement(eventType, payload, board, event.createdAt);
      const at = now.toISOString();
      const displayViews: DisplayView[] = displays.map((d) =>
        this.view.buildDisplayViewFromBoard(
          ctx,
          board,
          {
            id: d.id,
            name: d.name,
            layout: d.layout as DisplayView['layout'],
            theme: d.theme,
            audioEnabled: d.audioEnabled,
            showNextCount: d.showNextCount,
          },
          { announcement, at },
        ),
      );

      return {
        branchId: ctx.branch.id,
        snapshot: board.snapshot,
        tickets: [...ticketMap.values()],
        displayViews,
        at,
      };
    });

    // ---- Emit after commit ----
    const mapped = EVENT_TO_SOCKET[eventType];
    const socketEvent = eventType === 'COUNTER_UPDATED' ? SOCKET_EVENTS.QUEUE_UPDATED : mapped ?? SOCKET_EVENTS.QUEUE_UPDATED;
    const broadcast: QueueBroadcastPayload = {
      eventId: event.id,
      type: socketEvent,
      queueId,
      organizationId,
      branchId: committed.branchId,
      eventType,
      at: committed.at,
      snapshot: committed.snapshot,
      tokenNumber: str(payload.tokenNumber),
    };
    this.realtime.emitStaff(socketEvent, broadcast);
    for (const ticket of committed.tickets) {
      this.realtime.emitTicket({ eventId: event.id, ticket });
    }
    for (const view of committed.displayViews) {
      this.realtime.emitDisplay(queueId, { eventId: event.id, displayId: view.displayId, view });
    }
  }

  private buildAnnouncement(
    eventType: string,
    payload: Record<string, unknown>,
    board: QueueBoard,
    createdAt: Date,
  ): DisplayView['announcement'] {
    if (eventType !== 'TOKEN_CALLED' && eventType !== 'TOKEN_RECALLED') return null;
    const tokenId = str(payload.tokenId);
    const token = tokenId ? board.rawById.get(tokenId) ?? null : null;
    const tokenNumber = str(payload.tokenNumber) ?? token?.tokenNumber ?? '';
    if (!tokenNumber) return null;
    const counterName = str(payload.counterName) ?? token?.counter?.name ?? null;
    return { tokenNumber, counterName, at: createdAt.toISOString() };
  }
}
