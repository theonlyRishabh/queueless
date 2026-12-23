import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  PERMISSIONS,
  type StaffQueueSnapshot,
  type QueueListItem,
  type Paginated,
} from '@queueless/shared';
import {
  callNextSchema,
  idParamSchema,
  queueActionSchema,
  queueListQuerySchema,
  queueTokenListQuerySchema,
  queueUpdateSchema,
  walkInTokenSchema,
  type WalkInTokenInput,
} from '@queueless/validation';
import { CurrentAuth, CurrentOrg, RequirePermissions } from '../common/decorators';
import { allowedBranchIds, type RequestAuth, type RequestOrg } from '../common/request.types';
import { ZBody, ZParam, ZQuery } from '../common/zod.pipe';
import { QueueEngineService, type EngineActor, type EngineResult } from './queue-engine.service';
import { QueueService, type QueueTokenListRow } from './queue.service';
import { TokenService, type CreateTokenResult } from './token.service';

function actorFrom(auth: RequestAuth, org: RequestOrg): EngineActor {
  return { type: 'USER', userId: auth.user.id, name: auth.user.name, membershipId: org.membership.id };
}

@ApiTags('queues')
@Controller()
export class QueueController {
  constructor(
    private readonly queues: QueueService,
    private readonly engine: QueueEngineService,
    private readonly tokens: TokenService,
  ) {}

  @Get('queues')
  @RequirePermissions(PERMISSIONS.QUEUE_READ)
  listQueues(
    @CurrentOrg() org: RequestOrg,
    @Query(ZQuery(queueListQuerySchema)) query: { branchId?: string; status?: 'OPEN' | 'PAUSED' | 'CLOSED' },
  ): Promise<QueueListItem[]> {
    return this.queues.listQueues(org.organizationId, org, query);
  }

  @Get('queues/:id')
  @RequirePermissions(PERMISSIONS.QUEUE_READ)
  getQueue(@CurrentOrg() org: RequestOrg, @Param(ZParam(idParamSchema)) params: { id: string }): Promise<StaffQueueSnapshot> {
    return this.queues.getQueueSnapshot(org.organizationId, params.id, org);
  }

  @Patch('queues/:id')
  @RequirePermissions(PERMISSIONS.QUEUE_MANAGE)
  updateQueue(
    @CurrentAuth() auth: RequestAuth,
    @CurrentOrg() org: RequestOrg,
    @Param(ZParam(idParamSchema)) params: { id: string },
    @Body(ZBody(queueUpdateSchema)) body: { priorityPolicy?: 'FCFS' | 'PRIORITY'; name?: string },
  ): Promise<EngineResult> {
    return this.engine.updateQueue(org.organizationId, params.id, body, actorFrom(auth, org), allowedBranchIds(org));
  }

  @Post('queues/:id/pause')
  @RequirePermissions(PERMISSIONS.QUEUE_OPERATE)
  pauseQueue(
    @CurrentAuth() auth: RequestAuth,
    @CurrentOrg() org: RequestOrg,
    @Param(ZParam(idParamSchema)) params: { id: string },
    @Body(ZBody(queueActionSchema.default({}))) body: { reason?: string },
  ): Promise<EngineResult> {
    return this.engine.pauseQueue(org.organizationId, params.id, {
      reason: body.reason,
      actor: actorFrom(auth, org),
      branchScope: allowedBranchIds(org),
    });
  }

  @Post('queues/:id/resume')
  @RequirePermissions(PERMISSIONS.QUEUE_OPERATE)
  resumeQueue(
    @CurrentAuth() auth: RequestAuth,
    @CurrentOrg() org: RequestOrg,
    @Param(ZParam(idParamSchema)) params: { id: string },
  ): Promise<EngineResult> {
    return this.engine.resumeQueue(org.organizationId, params.id, {
      actor: actorFrom(auth, org),
      branchScope: allowedBranchIds(org),
    });
  }

  @Post('queues/:id/close')
  @RequirePermissions(PERMISSIONS.QUEUE_OPERATE)
  closeQueue(
    @CurrentAuth() auth: RequestAuth,
    @CurrentOrg() org: RequestOrg,
    @Param(ZParam(idParamSchema)) params: { id: string },
    @Body(ZBody(queueActionSchema.default({}))) body: { reason?: string },
  ): Promise<EngineResult> {
    return this.engine.closeQueue(org.organizationId, params.id, {
      reason: body.reason,
      actor: actorFrom(auth, org),
      branchScope: allowedBranchIds(org),
    });
  }

  @Post('queues/:id/reopen')
  @RequirePermissions(PERMISSIONS.QUEUE_OPERATE)
  reopenQueue(
    @CurrentAuth() auth: RequestAuth,
    @CurrentOrg() org: RequestOrg,
    @Param(ZParam(idParamSchema)) params: { id: string },
  ): Promise<EngineResult> {
    return this.engine.reopenQueue(org.organizationId, params.id, {
      actor: actorFrom(auth, org),
      branchScope: allowedBranchIds(org),
    });
  }

  @Post('queues/:id/call-next')
  @RequirePermissions(PERMISSIONS.QUEUE_OPERATE)
  callNext(
    @CurrentAuth() auth: RequestAuth,
    @CurrentOrg() org: RequestOrg,
    @Param(ZParam(idParamSchema)) params: { id: string },
    @Body(ZBody(callNextSchema.default({}))) body: { counterId?: string },
  ): Promise<EngineResult> {
    return this.engine.callNext(org.organizationId, params.id, body, actorFrom(auth, org), allowedBranchIds(org));
  }

  @Get('queues/:id/tokens')
  @RequirePermissions(PERMISSIONS.QUEUE_READ)
  listQueueTokens(
    @CurrentOrg() org: RequestOrg,
    @Param(ZParam(idParamSchema)) params: { id: string },
    @Query(ZQuery(queueTokenListQuerySchema))
    query: {
      date?: string;
      status?: 'WAITING' | 'CALLED' | 'SERVING' | 'COMPLETED' | 'SKIPPED' | 'CANCELLED' | 'NO_SHOW' | 'EXPIRED';
      search?: string;
      page: number;
      pageSize: number;
    },
  ): Promise<Paginated<QueueTokenListRow>> {
    return this.queues.listQueueTokens(org.organizationId, params.id, org, query);
  }

  @Post('queues/:id/tokens')
  @RequirePermissions(PERMISSIONS.TOKEN_CREATE)
  createWalkIn(
    @CurrentAuth() auth: RequestAuth,
    @CurrentOrg() org: RequestOrg,
    @Param(ZParam(idParamSchema)) params: { id: string },
    @Body(ZBody(walkInTokenSchema)) body: WalkInTokenInput,
  ): Promise<CreateTokenResult> {
    return this.tokens.createToken({
      organizationId: org.organizationId,
      queueId: params.id,
      input: {
        customerName: body.customerName,
        customerPhone: body.customerPhone || null,
        customerEmail: body.customerEmail || null,
        priority: body.priority,
        priorityReason: body.priorityReason ?? null,
        notes: body.notes ?? null,
        source: 'WALK_IN',
        sendNotification: body.sendNotification,
        idempotencyKey: body.idempotencyKey ?? null,
        appointmentId: body.appointmentId ?? null,
        isDemo: false,
        requirePhone: false,
      },
      actor: { type: 'USER', id: auth.user.id, name: auth.user.name, membershipId: org.membership.id },
      branchScope: allowedBranchIds(org),
      includeTicket: false,
    });
  }
}
