import { Injectable } from '@nestjs/common';
import { Prisma, Tx } from '@queueless/database';

export interface OutboxEnqueueInput {
  organizationId?: string | null;
  queueId?: string | null;
  eventType: string;
  payload?: Record<string, unknown>;
}

export type OutboxKickHandler = () => void;

@Injectable()
export class OutboxService {
  private kickHandler: OutboxKickHandler | null = null;

  registerKickHandler(handler: OutboxKickHandler): void {
    this.kickHandler = handler;
  }

  /** Enqueue a domain event inside the caller's transaction (transactional outbox). */
  async enqueue(tx: Tx, input: OutboxEnqueueInput): Promise<string> {
    const row = await tx.outboxEvent.create({
      data: {
        organizationId: input.organizationId ?? null,
        queueId: input.queueId ?? null,
        eventType: input.eventType,
        payload: (input.payload ?? {}) as Prisma.InputJsonValue,
      },
      select: { id: true },
    });
    this.kick();
    return row.id;
  }

  /** Hint the processor that new events are available. Safe to call after commit. */
  kick(): void {
    const handler = this.kickHandler;
    if (!handler) return;
    setImmediate(() => {
      try {
        handler();
      } catch {
        // processor errors are handled/logged inside the processor
      }
    });
  }
}
