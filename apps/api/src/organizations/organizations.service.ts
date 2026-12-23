import { Injectable } from '@nestjs/common';
import { Prisma, type Organization } from '@queueless/database';
import type { AuditLogDto, NotificationPrefsDto, NotificationTemplateDto, OrgDto, OrgSettingsDto, Paginated } from '@queueless/shared';
import type { UpdateOrganizationInput } from '@queueless/validation';
import { AppException } from '../common/app-exception';
import { AuditService } from '../core/audit.service';
import { DatabaseService } from '../core/database.service';
import { NotificationsService } from '../notifications/notifications.service';
import { mergeOrgSettings, readOrgSettings } from './org-settings';

export interface OrgActor {
  userId: string;
  name: string;
  ip?: string | null;
  userAgent?: string | null;
}

export interface OnboardingState {
  onboardingStep: number;
  onboardingCompletedAt: string | null;
  completed: boolean;
  steps: Array<{ key: string; title: string; description: string; done: boolean; optional: boolean; href: string }>;
  counts: { branches: number; services: number; counters: number; staff: number; displays: number; tokens: number };
}

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  toOrgDto(org: Organization): OrgDto {
    return {
      id: org.id,
      name: org.name,
      slug: org.slug,
      category: org.category,
      description: org.description,
      logoUrl: org.logoUrl,
      website: org.website,
      email: org.email,
      phone: org.phone,
      addressLine: org.addressLine,
      city: org.city,
      state: org.state,
      country: org.country,
      postalCode: org.postalCode,
      timezone: org.timezone,
      currency: org.currency,
      status: org.status,
      settings: readOrgSettings(org.settings),
      demoMode: org.demoMode,
      onboardingStep: org.onboardingStep,
      onboardingCompletedAt: org.onboardingCompletedAt ? org.onboardingCompletedAt.toISOString() : null,
      createdAt: org.createdAt.toISOString(),
    };
  }

  async getOrganization(organizationId: string): Promise<OrgDto> {
    const org = await this.db.withTenant(organizationId, (tx) => tx.organization.findFirst({ where: { id: organizationId, deletedAt: null } }));
    if (!org) throw new AppException('ORG_NOT_FOUND', 'Organization not found.', 404);
    return this.toOrgDto(org);
  }

  async loadOrganization(organizationId: string): Promise<Organization> {
    const org = await this.db.withTenant(organizationId, (tx) => tx.organization.findFirst({ where: { id: organizationId, deletedAt: null } }));
    if (!org) throw new AppException('ORG_NOT_FOUND', 'Organization not found.', 404);
    return org;
  }

  private nullable(value: string | undefined): string | null | undefined {
    if (value === undefined) return undefined;
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  }

  async updateOrganization(organizationId: string, input: UpdateOrganizationInput, actor: OrgActor): Promise<OrgDto> {
    const updated = await this.db.withTenant(organizationId, async (tx) => {
      const existing = await tx.organization.findFirst({ where: { id: organizationId, deletedAt: null } });
      if (!existing) throw new AppException('ORG_NOT_FOUND', 'Organization not found.', 404);

      const data: Prisma.OrganizationUpdateInput = {};
      if (input.name !== undefined) data.name = input.name;
      if (input.category !== undefined) data.category = this.nullable(input.category);
      if (input.description !== undefined) data.description = this.nullable(input.description);
      if (input.logoUrl !== undefined) data.logoUrl = this.nullable(input.logoUrl);
      if (input.website !== undefined) data.website = this.nullable(input.website);
      if (input.email !== undefined) data.email = this.nullable(input.email);
      if (input.phone !== undefined) data.phone = this.nullable(input.phone);
      if (input.addressLine !== undefined) data.addressLine = this.nullable(input.addressLine);
      if (input.city !== undefined) data.city = this.nullable(input.city);
      if (input.state !== undefined) data.state = this.nullable(input.state);
      if (input.country !== undefined) data.country = input.country || existing.country;
      if (input.postalCode !== undefined) data.postalCode = this.nullable(input.postalCode);
      if (input.timezone !== undefined) data.timezone = input.timezone;
      if (input.settings !== undefined) {
        const merged: OrgSettingsDto = mergeOrgSettings(existing.settings, input.settings as Partial<OrgSettingsDto>);
        data.settings = merged as unknown as Prisma.InputJsonValue;
      }
      const org = await tx.organization.update({ where: { id: organizationId }, data });
      await this.audit.log({
        tx,
        organizationId,
        actorUserId: actor.userId,
        actorName: actor.name,
        action: 'org.updated',
        entityType: 'organization',
        entityId: organizationId,
        metadata: { fields: Object.keys(input) },
        ip: actor.ip,
        userAgent: actor.userAgent,
      });
      return org;
    });
    return this.toOrgDto(updated);
  }

  async updateOnboarding(
    organizationId: string,
    input: { step: number; completed?: boolean },
    actor: OrgActor,
  ): Promise<OrgDto> {
    const updated = await this.db.withTenant(organizationId, async (tx) => {
      const existing = await tx.organization.findFirst({ where: { id: organizationId, deletedAt: null } });
      if (!existing) throw new AppException('ORG_NOT_FOUND', 'Organization not found.', 404);
      const org = await tx.organization.update({
        where: { id: organizationId },
        data: {
          onboardingStep: Math.max(existing.onboardingStep, input.step),
          ...(input.completed ? { onboardingCompletedAt: existing.onboardingCompletedAt ?? new Date() } : {}),
        },
      });
      await this.audit.log({
        tx,
        organizationId,
        actorUserId: actor.userId,
        actorName: actor.name,
        action: input.completed ? 'org.onboarding_completed' : 'org.onboarding_progress',
        entityType: 'organization',
        entityId: organizationId,
        metadata: { step: input.step },
        ip: actor.ip,
        userAgent: actor.userAgent,
      });
      return org;
    });
    return this.toOrgDto(updated);
  }

  async getOnboardingState(organizationId: string): Promise<OnboardingState> {
    return this.db.withTenant(organizationId, async (tx) => {
      const org = await tx.organization.findFirst({ where: { id: organizationId, deletedAt: null } });
      if (!org) throw new AppException('ORG_NOT_FOUND', 'Organization not found.', 404);
      const [branches, services, counters, staff, displays, tokens, settings] = await Promise.all([
        tx.branch.count({ where: { organizationId, deletedAt: null } }),
        tx.service.count({ where: { organizationId, deletedAt: null } }),
        tx.counter.count({ where: { organizationId, deletedAt: null } }),
        tx.organizationMembership.count({ where: { organizationId, role: { not: 'OWNER' }, status: { in: ['ACTIVE', 'INVITED'] } } }),
        tx.displayDevice.count({ where: { organizationId, isActive: true, revokedAt: null } }),
        tx.queueToken.count({ where: { organizationId } }),
        Promise.resolve(readOrgSettings(org.settings)),
      ]);
      const notificationsConfigured = Object.values(settings.notifications).some((channels) => channels.length > 0);
      const steps = [
        { key: 'branch', title: 'Create your first branch', description: 'Add the location where customers visit you.', done: branches > 0, optional: false, href: '/dashboard/branches' },
        { key: 'service', title: 'Add a service and queue', description: 'Each service gets its own live queue and QR code.', done: services > 0, optional: false, href: '/dashboard/services' },
        { key: 'counter', title: 'Set up a counter', description: 'Counters are where staff call and serve customers.', done: counters > 0, optional: true, href: '/dashboard/counters' },
        { key: 'staff', title: 'Invite your team', description: 'Bring in receptionists and service staff.', done: staff > 0, optional: true, href: '/dashboard/staff' },
        { key: 'queue-open', title: 'Serve your first customer', description: 'Share your QR or add a walk-in token.', done: tokens > 0, optional: false, href: '/dashboard/queues' },
        { key: 'display', title: 'Connect a TV display', description: 'Show live calling status on a waiting-room screen.', done: displays > 0, optional: true, href: '/dashboard/displays' },
        { key: 'notifications', title: 'Review notifications', description: 'Choose which updates customers receive.', done: notificationsConfigured, optional: true, href: '/dashboard/settings' },
      ];
      return {
        onboardingStep: org.onboardingStep,
        onboardingCompletedAt: org.onboardingCompletedAt ? org.onboardingCompletedAt.toISOString() : null,
        completed: Boolean(org.onboardingCompletedAt),
        steps,
        counts: { branches, services, counters, staff, displays, tokens },
      };
    });
  }

  // -------------------------------------------------------------------------
  // Notifications configuration
  // -------------------------------------------------------------------------

  async getNotificationPrefs(organizationId: string): Promise<NotificationPrefsDto> {
    const org = await this.loadOrganization(organizationId);
    return this.notifications.getPrefsAndTemplates(organizationId, org);
  }

  async updateNotificationPrefs(organizationId: string, prefs: Record<string, string[]>): Promise<NotificationPrefsDto> {
    await this.db.withTenant(organizationId, async (tx) => {
      const existing = await tx.organization.findFirst({ where: { id: organizationId, deletedAt: null } });
      if (!existing) throw new AppException('ORG_NOT_FOUND', 'Organization not found.', 404);
      const merged = mergeOrgSettings(existing.settings, { notifications: prefs });
      await tx.organization.update({
        where: { id: organizationId },
        data: { settings: merged as unknown as Prisma.InputJsonValue },
      });
    });
    return this.getNotificationPrefs(organizationId);
  }

  async updateNotificationTemplate(
    organizationId: string,
    templateId: string,
    input: { subject?: string; body: string; providerTemplateName?: string; isActive?: boolean },
  ): Promise<NotificationTemplateDto> {
    const updated = await this.db.withTenant(organizationId, async (tx) => {
      const existing = await tx.notificationTemplate.findFirst({ where: { id: templateId, organizationId } });
      if (!existing) throw new AppException('TEMPLATE_NOT_FOUND', 'Notification template not found.', 404);
      return tx.notificationTemplate.update({
        where: { id: templateId },
        data: {
          ...(input.subject !== undefined ? { subject: input.subject.trim() === '' ? null : input.subject.trim() } : {}),
          body: input.body,
          ...(input.providerTemplateName !== undefined
            ? { providerTemplateName: input.providerTemplateName.trim() === '' ? null : input.providerTemplateName.trim() }
            : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
      });
    });
    return {
      id: updated.id,
      key: updated.key,
      channel: updated.channel as NotificationTemplateDto['channel'],
      subject: updated.subject,
      body: updated.body,
      providerTemplateName: updated.providerTemplateName,
      isActive: updated.isActive,
    };
  }

  async listDeliveries(
    organizationId: string,
    query: { page: number; pageSize: number; status?: string },
  ): Promise<Paginated<import('@queueless/shared').NotificationDeliveryDto>> {
    return this.notifications.listDeliveries(organizationId, query);
  }

  // -------------------------------------------------------------------------
  // Audit logs
  // -------------------------------------------------------------------------

  async listAuditLogs(
    organizationId: string,
    query: { page: number; pageSize: number; action?: string; search?: string },
  ): Promise<Paginated<AuditLogDto>> {
    return this.db.withTenant(organizationId, async (tx) => {
      const where: Prisma.AuditLogWhereInput = {
        organizationId,
        ...(query.action ? { action: { contains: query.action, mode: 'insensitive' } } : {}),
        ...(query.search
          ? {
              OR: [
                { action: { contains: query.search, mode: 'insensitive' } },
                { actorName: { contains: query.search, mode: 'insensitive' } },
                { entityType: { contains: query.search, mode: 'insensitive' } },
              ],
            }
          : {}),
      };
      const [total, rows] = await Promise.all([
        tx.auditLog.count({ where }),
        tx.auditLog.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);
      return {
        items: rows.map((l) => ({
          id: l.id,
          organizationId: l.organizationId,
          actorUserId: l.actorUserId,
          actorName: l.actorName,
          actorType: l.actorType as AuditLogDto['actorType'],
          action: l.action,
          entityType: l.entityType,
          entityId: l.entityId,
          metadata: (l.metadata ?? {}) as Record<string, unknown>,
          ip: l.ip,
          createdAt: l.createdAt.toISOString(),
        })),
        total,
        page: query.page,
        pageSize: query.pageSize,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      };
    });
  }
}
