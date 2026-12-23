import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@queueless/shared';
import { createDisplaySchema, updateDisplaySchema } from '@queueless/validation';
import { z } from 'zod';
import { ClientMetaParam, CurrentAuth, CurrentOrg, RequirePermissions } from '../common/decorators';
import type { ClientMeta, RequestAuth, RequestOrg } from '../common/request.types';
import { ZBody, ZParam } from '../common/zod.pipe';
import { DisplaysService } from './displays.service';

const uuidParam = z.string().uuid();

@ApiTags('Displays')
@ApiBearerAuth()
@Controller('displays')
export class DisplaysController {
  constructor(private readonly displays: DisplaysService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.DISPLAY_MANAGE)
  list(@CurrentOrg() org: RequestOrg) {
    return this.displays.listDisplays(org);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.DISPLAY_MANAGE)
  create(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Body(ZBody(createDisplaySchema)) body: z.infer<typeof createDisplaySchema>,
  ) {
    return this.displays.createDisplay(org, body, {
      actorUserId: auth.user.id,
      actorName: auth.user.name,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.DISPLAY_MANAGE)
  update(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Param('id', ZParam(uuidParam)) id: string,
    @Body(ZBody(updateDisplaySchema)) body: z.infer<typeof updateDisplaySchema>,
  ) {
    return this.displays.updateDisplay(org, id, body, {
      actorUserId: auth.user.id,
      actorName: auth.user.name,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
  }

  @Delete(':id')
  @RequirePermissions(PERMISSIONS.DISPLAY_MANAGE)
  remove(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Param('id', ZParam(uuidParam)) id: string,
  ) {
    return this.displays.deleteDisplay(org, id, {
      actorUserId: auth.user.id,
      actorName: auth.user.name,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
  }
}
