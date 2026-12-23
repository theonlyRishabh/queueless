import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@queueless/shared';
import { createServiceSchema, updateServiceSchema, type CreateServiceInput } from '@queueless/validation';
import { z } from 'zod';
import { ClientMetaParam, CurrentAuth, CurrentOrg, RequirePermissions } from '../common/decorators';
import type { ClientMeta, RequestAuth, RequestOrg } from '../common/request.types';
import { ZBody, ZParam, ZQuery } from '../common/zod.pipe';
import { ServicesService } from './services.service';

const uuidParam = z.string().uuid();
const listQuerySchema = z.object({ branchId: z.string().uuid().optional() });

@ApiTags('Services')
@ApiBearerAuth()
@Controller('services')
export class ServicesController {
  constructor(private readonly services: ServicesService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.SERVICE_READ)
  list(@CurrentOrg() org: RequestOrg, @Query(ZQuery(listQuerySchema)) query: { branchId?: string }) {
    return this.services.listServices(org, query);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.SERVICE_MANAGE)
  create(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Body(ZBody(createServiceSchema)) body: CreateServiceInput,
  ) {
    return this.services.createService(org, body, { actorUserId: auth.user.id, actorName: auth.user.name, ip: meta.ip, userAgent: meta.userAgent });
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.SERVICE_MANAGE)
  update(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Param('id', ZParam(uuidParam)) id: string,
    @Body(ZBody(updateServiceSchema)) body: z.infer<typeof updateServiceSchema>,
  ) {
    return this.services.updateService(org, id, body, { actorUserId: auth.user.id, actorName: auth.user.name, ip: meta.ip, userAgent: meta.userAgent });
  }

  @Delete(':id')
  @RequirePermissions(PERMISSIONS.SERVICE_MANAGE)
  remove(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Param('id', ZParam(uuidParam)) id: string,
  ) {
    return this.services.deleteService(org, id, { actorUserId: auth.user.id, actorName: auth.user.name, ip: meta.ip, userAgent: meta.userAgent });
  }
}
