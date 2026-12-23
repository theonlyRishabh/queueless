import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@queueless/shared';
import {
  createSupportTicketSchema,
  replySupportTicketSchema,
  type CreateSupportTicketInput,
} from '@queueless/validation';
import { z } from 'zod';
import { AllowSuspended, ClientMetaParam, CurrentAuth, CurrentOrg, RequirePermissions } from '../common/decorators';
import type { ClientMeta, RequestAuth, RequestOrg } from '../common/request.types';
import { ZBody, ZParam } from '../common/zod.pipe';
import { SupportService } from './support.service';

const uuidParam = z.string().uuid();

@ApiTags('Support')
@ApiBearerAuth()
@AllowSuspended()
@Controller('support')
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Get('tickets')
  @RequirePermissions(PERMISSIONS.ORG_READ)
  list(@CurrentOrg() org: RequestOrg) {
    return this.support.listTickets(org);
  }

  @Post('tickets')
  @RequirePermissions(PERMISSIONS.ORG_READ)
  create(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Body(ZBody(createSupportTicketSchema)) body: CreateSupportTicketInput,
  ) {
    return this.support.createTicket(org, body, {
      actorUserId: auth.user.id,
      actorName: auth.user.name,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
  }

  @Get('tickets/:id')
  @RequirePermissions(PERMISSIONS.ORG_READ)
  get(@CurrentOrg() org: RequestOrg, @Param('id', ZParam(uuidParam)) id: string) {
    return this.support.getTicket(org, id);
  }

  @Post('tickets/:id/messages')
  @RequirePermissions(PERMISSIONS.ORG_READ)
  reply(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Param('id', ZParam(uuidParam)) id: string,
    @Body(ZBody(replySupportTicketSchema)) body: { body: string },
  ) {
    return this.support.replyToTicket(org, id, body.body, {
      actorUserId: auth.user.id,
      actorName: auth.user.name,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
  }

  @Post('tickets/:id/close')
  @RequirePermissions(PERMISSIONS.ORG_READ)
  close(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Param('id', ZParam(uuidParam)) id: string,
  ) {
    return this.support.closeTicket(org, id, {
      actorUserId: auth.user.id,
      actorName: auth.user.name,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
  }
}
