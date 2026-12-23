import { Body, Controller, Get, Param, Patch, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@queueless/shared';
import {
  updateNotificationPrefsSchema,
  updateNotificationTemplateSchema,
  updateOnboardingSchema,
  updateOrganizationSchema,
  type UpdateOrganizationInput,
} from '@queueless/validation';
import { CurrentAuth, RequirePermissions } from '../common/decorators';
import type { ClientMeta, RequestAuth, RequestOrg } from '../common/request.types';
import { ClientMetaParam, CurrentOrg } from '../common/decorators';
import { ZBody, ZParam, ZQuery } from '../common/zod.pipe';
import { OrganizationsService } from './organizations.service';
import { z } from 'zod';

const deliveriesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['PENDING', 'PROCESSING', 'SENT', 'SIMULATED', 'FAILED', 'SKIPPED']).optional(),
});
type DeliveriesQuery = z.infer<typeof deliveriesQuerySchema>;

const auditQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  action: z.string().trim().max(80).optional(),
  search: z.string().trim().max(80).optional(),
});
type AuditQuery = z.infer<typeof auditQuerySchema>;

function actorOf(auth: RequestAuth, meta: ClientMeta) {
  return {
    userId: auth.user.id,
    name: auth.user.name,
    ip: meta.ip,
    userAgent: meta.userAgent,
  };
}

@ApiTags('Organization')
@ApiBearerAuth()
@Controller('organizations/current')
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.ORG_READ)
  getCurrent(@CurrentOrg() org: RequestOrg) {
    return this.organizations.getOrganization(org.organizationId);
  }

  @Patch()
  @RequirePermissions(PERMISSIONS.ORG_UPDATE)
  update(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Body(ZBody(updateOrganizationSchema)) body: UpdateOrganizationInput,
  ) {
    return this.organizations.updateOrganization(org.organizationId, body, actorOf(auth, meta));
  }

  @Get('onboarding')
  @RequirePermissions(PERMISSIONS.ORG_READ)
  getOnboarding(@CurrentOrg() org: RequestOrg) {
    return this.organizations.getOnboardingState(org.organizationId);
  }

  @Patch('onboarding')
  @RequirePermissions(PERMISSIONS.ORG_UPDATE)
  updateOnboarding(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Body(ZBody(updateOnboardingSchema)) body: { step: number; completed?: boolean },
  ) {
    return this.organizations.updateOnboarding(org.organizationId, body, actorOf(auth, meta));
  }

  @Get('notification-prefs')
  @RequirePermissions(PERMISSIONS.ORG_READ)
  getNotificationPrefs(@CurrentOrg() org: RequestOrg) {
    return this.organizations.getNotificationPrefs(org.organizationId);
  }

  @Put('notification-prefs')
  @RequirePermissions(PERMISSIONS.NOTIFICATIONS_MANAGE)
  updateNotificationPrefs(
    @CurrentOrg() org: RequestOrg,
    @Body(ZBody(updateNotificationPrefsSchema)) body: { prefs: Record<string, string[]> },
  ) {
    return this.organizations.updateNotificationPrefs(org.organizationId, body.prefs);
  }

  @Patch('notification-templates/:id')
  @RequirePermissions(PERMISSIONS.NOTIFICATIONS_MANAGE)
  updateNotificationTemplate(
    @CurrentOrg() org: RequestOrg,
    @Param('id', ZParam(z.string().uuid())) id: string,
    @Body(ZBody(updateNotificationTemplateSchema))
    body: { subject?: string; body: string; providerTemplateName?: string; isActive?: boolean },
  ) {
    return this.organizations.updateNotificationTemplate(org.organizationId, id, body);
  }

  @Get('deliveries')
  @RequirePermissions(PERMISSIONS.NOTIFICATIONS_MANAGE)
  listDeliveries(@CurrentOrg() org: RequestOrg, @Query(ZQuery(deliveriesQuerySchema)) query: DeliveriesQuery) {
    return this.organizations.listDeliveries(org.organizationId, query);
  }

  @Get('audit-logs')
  @RequirePermissions(PERMISSIONS.ORG_SETTINGS)
  listAuditLogs(@CurrentOrg() org: RequestOrg, @Query(ZQuery(auditQuerySchema)) query: AuditQuery) {
    return this.organizations.listAuditLogs(org.organizationId, query);
  }
}
