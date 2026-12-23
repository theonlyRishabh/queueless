import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@queueless/shared';
import { createCounterSchema, updateCounterSchema, type CreateCounterInput } from '@queueless/validation';
import { z } from 'zod';
import { ClientMetaParam, CurrentAuth, CurrentOrg, RequirePermissions } from '../common/decorators';
import type { ClientMeta, RequestAuth, RequestOrg } from '../common/request.types';
import { ZBody, ZParam, ZQuery } from '../common/zod.pipe';
import { CountersService } from './counters.service';

const uuidParam = z.string().uuid();
const listQuerySchema = z.object({ branchId: z.string().uuid().optional() });

@ApiTags('Counters')
@ApiBearerAuth()
@Controller('counters')
export class CountersController {
  constructor(private readonly counters: CountersService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.COUNTER_READ)
  list(@CurrentOrg() org: RequestOrg, @Query(ZQuery(listQuerySchema)) query: { branchId?: string }) {
    return this.counters.listCounters(org, query);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.COUNTER_MANAGE)
  create(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Body(ZBody(createCounterSchema)) body: CreateCounterInput,
  ) {
    return this.counters.createCounter(org, body, { actorUserId: auth.user.id, actorName: auth.user.name, ip: meta.ip, userAgent: meta.userAgent });
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.COUNTER_MANAGE)
  update(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Param('id', ZParam(uuidParam)) id: string,
    @Body(ZBody(updateCounterSchema)) body: z.infer<typeof updateCounterSchema>,
  ) {
    return this.counters.updateCounter(org, id, body, { actorUserId: auth.user.id, actorName: auth.user.name, ip: meta.ip, userAgent: meta.userAgent });
  }

  @Delete(':id')
  @RequirePermissions(PERMISSIONS.COUNTER_MANAGE)
  remove(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Param('id', ZParam(uuidParam)) id: string,
  ) {
    return this.counters.deleteCounter(org, id, { actorUserId: auth.user.id, actorName: auth.user.name, ip: meta.ip, userAgent: meta.userAgent });
  }
}
