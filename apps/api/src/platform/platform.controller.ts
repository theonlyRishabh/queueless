import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  auditLogQuerySchema,
  createPlanSchema,
  createPlatformAdminSchema,
  grantPlatformAdminSchema,
  platformAnalyticsQuerySchema,
  platformOrgListQuerySchema,
  platformPaymentListQuerySchema,
  platformSettingSchema,
  platformSubscriptionListQuerySchema,
  platformSupportListQuerySchema,
  platformUserListQuerySchema,
  platformSupportReplySchema,
  suspendOrgSchema,
  updatePlatformOrgSchema,
  updatePlanSchema,
  updateSupportTicketSchema,
} from '@queueless/validation';
import { z } from 'zod';
import { ClientMetaParam, CurrentAuth, RequirePlatformAdmin } from '../common/decorators';
import type { ClientMeta, RequestAuth } from '../common/request.types';
import { ZBody, ZParam, ZQuery } from '../common/zod.pipe';
import { PlatformService } from './platform.service';

const uuidParam = z.string().uuid();

function actorOf(auth: RequestAuth, meta: ClientMeta) {
  return { userId: auth.user.id, name: auth.user.name, ip: meta.ip, userAgent: meta.userAgent };
}

@ApiTags('Super Admin')
@ApiBearerAuth()
@RequirePlatformAdmin()
@Controller('super-admin')
export class PlatformController {
  constructor(private readonly platform: PlatformService) {}

  @Get('overview')
  overview() {
    return this.platform.getOverview();
  }

  @Get('analytics')
  analytics(@Query(ZQuery(platformAnalyticsQuerySchema)) query: z.infer<typeof platformAnalyticsQuerySchema>) {
    return this.platform.getAnalytics(query.days);
  }

  // ---- Organizations ----

  @Get('organizations')
  listOrganizations(@Query(ZQuery(platformOrgListQuerySchema)) query: z.infer<typeof platformOrgListQuerySchema>) {
    return this.platform.listOrganizations(query);
  }

  @Get('organizations/:id')
  getOrganization(@Param('id', ZParam(uuidParam)) id: string) {
    return this.platform.getOrganization(id);
  }

  @Patch('organizations/:id')
  updateOrganization(
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Param('id', ZParam(uuidParam)) id: string,
    @Body(ZBody(updatePlatformOrgSchema)) body: z.infer<typeof updatePlatformOrgSchema>,
  ) {
    return this.platform.updateOrganization(id, body, actorOf(auth, meta));
  }

  @Post('organizations/:id/suspend')
  suspendOrganization(
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Param('id', ZParam(uuidParam)) id: string,
    @Body(ZBody(suspendOrgSchema)) body: z.infer<typeof suspendOrgSchema>,
  ) {
    return this.platform.setOrganizationStatus(id, 'SUSPENDED', actorOf(auth, meta), body.reason);
  }

  @Post('organizations/:id/restore')
  restoreOrganization(
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Param('id', ZParam(uuidParam)) id: string,
  ) {
    return this.platform.setOrganizationStatus(id, 'ACTIVE', actorOf(auth, meta));
  }

  // ---- Users & admins ----

  @Get('users')
  listUsers(@Query(ZQuery(platformUserListQuerySchema)) query: z.infer<typeof platformUserListQuerySchema>) {
    return this.platform.listUsers(query);
  }

  @Get('admins')
  listAdmins() {
    return this.platform.listAdmins();
  }

  @Post('admins')
  createAdmin(
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Body(ZBody(createPlatformAdminSchema)) body: z.infer<typeof createPlatformAdminSchema>,
  ) {
    return this.platform.createAdmin(body, actorOf(auth, meta));
  }

  @Post('admins/grant')
  grantAdmin(
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Body(ZBody(grantPlatformAdminSchema)) body: z.infer<typeof grantPlatformAdminSchema>,
  ) {
    return this.platform.grantAdmin(body.email, actorOf(auth, meta));
  }

  @Delete('admins/:userId')
  revokeAdmin(
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Param('userId', ZParam(uuidParam)) userId: string,
  ) {
    return this.platform.revokeAdmin(userId, actorOf(auth, meta));
  }

  // ---- Plans ----

  @Get('plans')
  listPlans() {
    return this.platform.listPlans();
  }

  @Post('plans')
  createPlan(
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Body(ZBody(createPlanSchema)) body: z.infer<typeof createPlanSchema>,
  ) {
    return this.platform.createPlan(body, actorOf(auth, meta));
  }

  @Patch('plans/:id')
  updatePlan(
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Param('id', ZParam(uuidParam)) id: string,
    @Body(ZBody(updatePlanSchema)) body: z.infer<typeof updatePlanSchema>,
  ) {
    return this.platform.updatePlan(id, body, actorOf(auth, meta));
  }

  // ---- Subscriptions & payments ----

  @Get('subscriptions')
  listSubscriptions(
    @Query(ZQuery(platformSubscriptionListQuerySchema)) query: z.infer<typeof platformSubscriptionListQuerySchema>,
  ) {
    return this.platform.listSubscriptions(query);
  }

  @Get('payments')
  listPayments(@Query(ZQuery(platformPaymentListQuerySchema)) query: z.infer<typeof platformPaymentListQuerySchema>) {
    return this.platform.listPayments(query);
  }

  // ---- Support ----

  @Get('support-tickets')
  listSupportTickets(@Query(ZQuery(platformSupportListQuerySchema)) query: z.infer<typeof platformSupportListQuerySchema>) {
    return this.platform.listSupportTickets(query);
  }

  @Get('support-tickets/:id')
  getSupportTicket(@Param('id', ZParam(uuidParam)) id: string) {
    return this.platform.getSupportTicket(id);
  }

  @Patch('support-tickets/:id')
  updateSupportTicket(
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Param('id', ZParam(uuidParam)) id: string,
    @Body(ZBody(updateSupportTicketSchema)) body: z.infer<typeof updateSupportTicketSchema>,
  ) {
    return this.platform.updateSupportTicket(id, body, actorOf(auth, meta));
  }

  @Post('support-tickets/:id/messages')
  replySupportTicket(
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Param('id', ZParam(uuidParam)) id: string,
    @Body(ZBody(platformSupportReplySchema)) body: z.infer<typeof platformSupportReplySchema>,
  ) {
    return this.platform.replySupportTicket(id, body, actorOf(auth, meta));
  }

  // ---- Audit logs & settings ----

  @Get('audit-logs')
  listAuditLogs(@Query(ZQuery(auditLogQuerySchema)) query: z.infer<typeof auditLogQuerySchema>) {
    return this.platform.listAuditLogs(query);
  }

  @Get('settings')
  listSettings() {
    return this.platform.listSettings();
  }

  @Put('settings')
  upsertSetting(
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Body(ZBody(platformSettingSchema)) body: z.infer<typeof platformSettingSchema>,
  ) {
    return this.platform.upsertSetting(body, actorOf(auth, meta));
  }
}
