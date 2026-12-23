import { Body, Controller, Delete, Get, Param, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@queueless/shared';
import {
  createBranchSchema,
  setOperatingHoursSchema,
  updateBranchSchema,
  type CreateBranchInput,
  type UpdateBranchInput,
} from '@queueless/validation';
import { z } from 'zod';
import { ClientMetaParam, CurrentAuth, CurrentOrg, RequirePermissions } from '../common/decorators';
import type { ClientMeta, RequestAuth, RequestOrg } from '../common/request.types';
import { ZBody, ZParam } from '../common/zod.pipe';
import { BranchesService } from './branches.service';

const uuidParam = z.string().uuid();

@ApiTags('Branches')
@ApiBearerAuth()
@Controller('branches')
export class BranchesController {
  constructor(private readonly branches: BranchesService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.BRANCH_READ)
  list(@CurrentOrg() org: RequestOrg) {
    return this.branches.listBranches(org);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.BRANCH_READ)
  get(@CurrentOrg() org: RequestOrg, @Param('id', ZParam(uuidParam)) id: string) {
    return this.branches.getBranch(org, id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.BRANCH_MANAGE)
  create(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Body(ZBody(createBranchSchema)) body: CreateBranchInput,
  ) {
    return this.branches.createBranch(org, body, { actorUserId: auth.user.id, actorName: auth.user.name, ip: meta.ip, userAgent: meta.userAgent });
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.BRANCH_MANAGE)
  update(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Param('id', ZParam(uuidParam)) id: string,
    @Body(ZBody(updateBranchSchema)) body: UpdateBranchInput,
  ) {
    return this.branches.updateBranch(org, id, body, { actorUserId: auth.user.id, actorName: auth.user.name, ip: meta.ip, userAgent: meta.userAgent });
  }

  @Put(':id/operating-hours')
  @RequirePermissions(PERMISSIONS.BRANCH_MANAGE)
  setOperatingHours(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Param('id', ZParam(uuidParam)) id: string,
    @Body(ZBody(setOperatingHoursSchema)) body: { hours: Array<{ dayOfWeek: number; openTime: string; closeTime: string; isClosed: boolean }> },
  ) {
    return this.branches.setOperatingHours(org, id, body.hours, { actorUserId: auth.user.id, actorName: auth.user.name, ip: meta.ip, userAgent: meta.userAgent });
  }

  @Delete(':id')
  @RequirePermissions(PERMISSIONS.BRANCH_MANAGE)
  remove(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Param('id', ZParam(uuidParam)) id: string,
  ) {
    return this.branches.deleteBranch(org, id, { actorUserId: auth.user.id, actorName: auth.user.name, ip: meta.ip, userAgent: meta.userAgent });
  }
}
