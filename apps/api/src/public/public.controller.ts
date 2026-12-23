import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  contactSchema,
  publicCancelSchema,
  publicJoinSchema,
  publicTicketAuthSchema,
  ticketLookupSchema,
  type ContactInput,
  type PublicJoinInput,
} from '@queueless/validation';
import { z } from 'zod';
import { Public } from '../common/decorators';
import { ZBody, ZParam, ZQuery } from '../common/zod.pipe';
import { DisplaysService } from '../displays/displays.service';
import { PublicService } from './public.service';

const idParam = z.string().trim().min(4).max(64);
const ticketAuthQuery = publicTicketAuthSchema.extend({ k: z.string().min(8).max(128).optional() });
const cancelBody = publicCancelSchema.extend({ k: z.string().min(8).max(128).optional() });

@ApiTags('Public')
@Public()
@Controller('public')
export class PublicController {
  constructor(
    private readonly publicService: PublicService,
    private readonly displays: DisplaysService,
  ) {}

  @Get('join/:branchPublicId')
  getJoinInfo(@Param('branchPublicId', ZParam(idParam)) branchPublicId: string) {
    return this.publicService.getJoinInfoByBranch(branchPublicId);
  }

  @Get('queues/:publicId')
  getQueueJoinInfo(@Param('publicId', ZParam(idParam)) publicId: string) {
    return this.publicService.getJoinInfoByQueue(publicId);
  }

  @Post('queues/:publicId/join')
  join(
    @Param('publicId', ZParam(idParam)) publicId: string,
    @Body(ZBody(publicJoinSchema)) body: PublicJoinInput,
  ) {
    return this.publicService.joinQueue(publicId, body);
  }

  @Post('tickets/lookup')
  lookup(@Body(ZBody(ticketLookupSchema)) body: z.infer<typeof ticketLookupSchema>) {
    return this.publicService.lookupTickets(body.tickets);
  }

  @Get('tickets/:publicId')
  getTicket(
    @Param('publicId', ZParam(idParam)) publicId: string,
    @Query(ZQuery(ticketAuthQuery)) query: { key?: string; k?: string },
  ) {
    return this.publicService.getTicket(publicId, { key: query.key, k: query.k });
  }

  @Post('tickets/:publicId/cancel')
  cancelTicket(
    @Param('publicId', ZParam(idParam)) publicId: string,
    @Body(ZBody(cancelBody)) body: { key?: string; k?: string; reason?: string },
  ) {
    return this.publicService.cancelTicket(publicId, body);
  }

  @Post('contact')
  contact(@Body(ZBody(contactSchema)) body: ContactInput) {
    return this.publicService.submitContact(body);
  }

  @Get('displays/:publicDisplayId')
  displayView(@Param('publicDisplayId', ZParam(idParam)) publicDisplayId: string) {
    return this.displays.getPublicDisplayView(publicDisplayId);
  }

  @Post('displays/:publicDisplayId/heartbeat')
  displayHeartbeat(@Param('publicDisplayId', ZParam(idParam)) publicDisplayId: string) {
    return this.displays.heartbeat(publicDisplayId);
  }
}
