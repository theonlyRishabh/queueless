import { Injectable } from '@nestjs/common';
import { ActorType, Prisma, Tx } from '@queueless/database';
import { DatabaseService } from './database.service';

export interface AuditLogInput {
  tx?: Tx;
  organizationId?: string | null;
  actorUserId?: string | null;
  actorType?: 'USER' | 'CUSTOMER' | 'SYSTEM';
  actorName?: string | null;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
  ip?: string | null;
  userAgent?: string | null;
}

@Injectable()
export class AuditService {
  constructor(private readonly db: DatabaseService) {}

  async log(input: AuditLogInput): Promise<void> {
    const data = {
      organizationId: input.organizationId ?? null,
      actorUserId: input.actorUserId ?? null,
      actorType: (input.actorType ?? 'USER') as ActorType,
      actorName: input.actorName ?? null,
      action: input.action,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
      metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
      ip: input.ip ?? null,
      userAgent: input.userAgent ?? null,
    };
    try {
      if (input.tx) {
        await input.tx.auditLog.create({ data });
        return;
      }
      if (input.organizationId) {
        await this.db.withTenant(input.organizationId, async (tx) => {
          await tx.auditLog.create({ data });
        });
      } else {
        await this.db.withSystem(async (tx) => {
          await tx.auditLog.create({ data });
        });
      }
    } catch (err) {
      // Audit logging must never break the primary business operation.
      // eslint-disable-next-line no-console
      console.error('[audit] failed to write audit log', input.action, err);
    }
  }
}
