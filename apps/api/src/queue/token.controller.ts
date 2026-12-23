import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, type Paginated } from '@queueless/shared';
import {
  callTokenSchema,
  cancelTokenSchema,
  idParamSchema,
  noShowTokenSchema,
  recallTokenSchema,
  reinsertTokenSchema,
  skipTokenSchema,
  startServiceSchema,
  tokenListQuerySchema,
  transferTokenSchema,
} from '@queueless/validation';
import { CurrentAuth, CurrentOrg, RequirePermissions } from '../common/decorators';
import { allowedBranchIds, type RequestAuth, type RequestOrg } from '../common/request.types';
import { ZBody, ZParam, ZQuery } from '../common/zod.pipe';
import { QueueEngineService, type EngineActor, type EngineResult } from './queue-engine.service';
import { QueueService, type QueueTokenListRow, type TokenDetail } from './queue.service';

function actorFrom(auth: RequestAuth, org: RequestOrg): EngineActor {
  return { type: 'USER', userId: auth.user.id, name: auth.user.name, membershipId: org.membership.id };
}

@ApiTags('tokens')
@Controller('tokens')
export class TokenController {
  constructor(
    private readonly queues: QueueService,
    private readonly engine: QueueEngineService,
  ) {}

  @Get()
  @RequirePermissions(PERMISSIONS.QUEUE_READ)
  list(
    @CurrentOrg() org: RequestOrg,
    @Query(ZQuery(tokenListQuerySchema))
    query: {
      date?: string;
      branchId?: string;
      queueId?: string;
      status?: 'WAITING' | 'CALLED' | 'SERVING' | 'COMPLETED' | 'SKIPPED' | 'CANCELLED' | 'NO_SHOW' | 'EXPIRED';
      search?: string;
      page: number;
      pageSize: number;
    },
  ): Promise<Paginated<QueueTokenListRow>> {
    return this.queues.listTokens(org.organizationId, org, query);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.QUEUE_READ)
  get(@CurrentOrg() org: RequestOrg, @Param(ZParam(idParamSchema)) params: { id: string }): Promise<TokenDetail> {
    return this.queues.getTokenDetail(org.organizationId, params.id, org);
  }

  @Post(':id/call')
  @RequirePermissions(PERMISSIONS.QUEUE_OPERATE)
  call(
    @CurrentAuth() auth: RequestAuth,
    @CurrentOrg() org: RequestOrg,
    @Param(ZParam(idParamSchema)) params: { id: string },
    @Body(ZBody(callTokenSchema.default({}))) body: { counterId?: string },
  ): Promise<EngineResult> {
    return this.engine.callToken(org.organizationId, params.id, body, actorFrom(auth, org), allowedBranchIds(org));
  }

  @Post(':id/recall')
  @RequirePermissions(PERMISSIONS.QUEUE_OPERATE)
  recall(
    @CurrentAuth() auth: RequestAuth,
    @CurrentOrg() org: RequestOrg,
    @Param(ZParam(idParamSchema)) params: { id: string },
    @Body(ZBody(recallTokenSchema.default({}))) body: { counterId?: string },
  ): Promise<EngineResult> {
    return this.engine.recallToken(org.organizationId, params.id, body, actorFrom(auth, org), allowedBranchIds(org));
  }

  @Post(':id/start')
  @RequirePermissions(PERMISSIONS.QUEUE_OPERATE)
  start(
    @CurrentAuth() auth: RequestAuth,
    @CurrentOrg() org: RequestOrg,
    @Param(ZParam(idParamSchema)) params: { id: string },
    @Body(ZBody(startServiceSchema.default({}))) body: { counterId?: string },
  ): Promise<EngineResult> {
    return this.engine.startToken(org.organizationId, params.id, body, actorFrom(auth, org), allowedBranchIds(org));
  }

  @Post(':id/complete')
  @RequirePermissions(PERMISSIONS.QUEUE_OPERATE)
  complete(
    @CurrentAuth() auth: RequestAuth,
    @CurrentOrg() org: RequestOrg,
    @Param(ZParam(idParamSchema)) params: { id: string },
  ): Promise<EngineResult> {
    return this.engine.completeToken(org.organizationId, params.id, actorFrom(auth, org), allowedBranchIds(org));
  }

  @Post(':id/skip')
  @RequirePermissions(PERMISSIONS.QUEUE_OPERATE)
  skip(
    @CurrentAuth() auth: RequestAuth,
    @CurrentOrg() org: RequestOrg,
    @Param(ZParam(idParamSchema)) params: { id: string },
    @Body(ZBody(skipTokenSchema.default({}))) body: { reason?: string },
  ): Promise<EngineResult> {
    return this.engine.skipToken(org.organizationId, params.id, body, actorFrom(auth, org), allowedBranchIds(org));
  }

  @Post(':id/no-show')
  @RequirePermissions(PERMISSIONS.QUEUE_OPERATE)
  noShow(
    @CurrentAuth() auth: RequestAuth,
    @CurrentOrg() org: RequestOrg,
    @Param(ZParam(idParamSchema)) params: { id: string },
    @Body(ZBody(noShowTokenSchema.default({}))) body: { reason?: string },
  ): Promise<EngineResult> {
    return this.engine.noShowToken(org.organizationId, params.id, body, actorFrom(auth, org), allowedBranchIds(org));
  }

  @Post(':id/cancel')
  @RequirePermissions(PERMISSIONS.TOKEN_CANCEL)
  cancel(
    @CurrentAuth() auth: RequestAuth,
    @CurrentOrg() org: RequestOrg,
    @Param(ZParam(idParamSchema)) params: { id: string },
    @Body(ZBody(cancelTokenSchema.default({}))) body: { reason?: string },
  ): Promise<EngineResult> {
    return this.engine.cancelToken(org.organizationId, params.id, body, actorFrom(auth, org), allowedBranchIds(org));
  }

  @Post(':id/reinsert')
  @RequirePermissions(PERMISSIONS.QUEUE_OPERATE)
  reinsert(
    @CurrentAuth() auth: RequestAuth,
    @CurrentOrg() org: RequestOrg,
    @Param(ZParam(idParamSchema)) params: { id: string },
    @Body(ZBody(reinsertTokenSchema.default({}))) body: { priority?: boolean; priorityReason?: string },
  ): Promise<EngineResult> {
    return this.engine.reinsertToken(org.organizationId, params.id, body, actorFrom(auth, org), allowedBranchIds(org));
  }

  @Post(':id/transfer')
  @RequirePermissions(PERMISSIONS.QUEUE_OPERATE)
  transfer(
    @CurrentAuth() auth: RequestAuth,
    @CurrentOrg() org: RequestOrg,
    @Param(ZParam(idParamSchema)) params: { id: string },
    @Body(ZBody(transferTokenSchema)) body: { targetQueueId: string; reason?: string },
  ): Promise<EngineResult> {
    return this.engine.transferToken(org.organizationId, params.id, body, actorFrom(auth, org), allowedBranchIds(org));
  }
}
