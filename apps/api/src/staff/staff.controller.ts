import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@queueless/shared';
import { inviteStaffSchema, resendInviteSchema, updateStaffSchema, type InviteStaffInput } from '@queueless/validation';
import { z } from 'zod';
import { ClientMetaParam, CurrentAuth, CurrentOrg, RequirePermissions } from '../common/decorators';
import type { ClientMeta, RequestAuth, RequestOrg } from '../common/request.types';
import { ZBody, ZParam } from '../common/zod.pipe';
import { StaffService } from './staff.service';

const uuidParam = z.string().uuid();

@ApiTags('Staff')
@ApiBearerAuth()
@Controller('staff')
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.STAFF_READ)
  list(@CurrentOrg() org: RequestOrg) {
    return this.staff.listStaff(org);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.STAFF_MANAGE)
  invite(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Body(ZBody(inviteStaffSchema)) body: InviteStaffInput,
  ) {
    return this.staff.inviteStaff(org, body, { actorUserId: auth.user.id, actorName: auth.user.name, ip: meta.ip, userAgent: meta.userAgent });
  }

  @Post(':id/resend')
  @RequirePermissions(PERMISSIONS.STAFF_MANAGE)
  resend(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Param('id', ZParam(uuidParam)) id: string,
    @Body(ZBody(resendInviteSchema.default({}))) _body: Record<string, never>,
  ) {
    return this.staff.resendInvite(org, id, { actorUserId: auth.user.id, actorName: auth.user.name, ip: meta.ip, userAgent: meta.userAgent });
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.STAFF_MANAGE)
  update(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Param('id', ZParam(uuidParam)) id: string,
    @Body(ZBody(updateStaffSchema)) body: z.infer<typeof updateStaffSchema>,
  ) {
    return this.staff.updateStaff(org, id, body, { actorUserId: auth.user.id, actorName: auth.user.name, ip: meta.ip, userAgent: meta.userAgent });
  }

  @Delete(':id')
  @RequirePermissions(PERMISSIONS.STAFF_MANAGE)
  remove(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Param('id', ZParam(uuidParam)) id: string,
  ) {
    return this.staff.removeStaff(org, id, { actorUserId: auth.user.id, actorName: auth.user.name, ip: meta.ip, userAgent: meta.userAgent });
  }
}
