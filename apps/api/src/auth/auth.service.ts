import { Injectable } from '@nestjs/common';
import { Prisma } from '@queueless/database';
import type { User } from '@queueless/database';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  DEFAULT_NOTIFICATION_TEMPLATES,
  ROLE_LABELS,
  normalizePhone,
  permissionsForRole,
  slugify,
  type AuthSessionResponse,
  type AuthUser,
  type MembershipSummary,
  type OrgRoleName,
  type OrgSettingsDto,
} from '@queueless/shared';
import type {
  AcceptInviteInput,
  ChangePasswordInput,
  LoginInput,
  RegisterInput,
  UpdateProfileInput,
} from '@queueless/validation';
import { AppConfigService } from '../core/config.service';
import { AuditService } from '../core/audit.service';
import { CryptoService } from '../core/crypto.service';
import { DatabaseService } from '../core/database.service';
import { AppException } from '../common/app-exception';
import type { ClientMeta, RequestAuth } from '../common/request.types';
import { MailerService, emailLayout } from '../notifications/mailer.service';
import { parseRefreshToken } from './cookies';

const DEFAULT_BRAND_COLOR = '#635BFF';
const VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
const RESET_TTL_MS = 30 * 60 * 1000;
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface IssuedSession {
  response: AuthSessionResponse;
  refreshToken: string;
}

export interface InviteInfo {
  organizationName: string;
  organizationLogoUrl: string | null;
  email: string;
  name: string;
  role: OrgRoleName;
  roleLabel: string;
  title: string | null;
  branches: string[];
  hasAccount: boolean;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DatabaseService,
    private readonly config: AppConfigService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly mailer: MailerService,
  ) {}

  // -------------------------------------------------------------------------
  // Context
  // -------------------------------------------------------------------------

  private toAuthUser(user: User, isPlatformAdmin: boolean): AuthUser {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      avatarUrl: user.avatarUrl,
      emailVerified: Boolean(user.emailVerifiedAt),
      isPlatformAdmin,
    };
  }

  async buildMembershipSummaries(userId: string): Promise<MembershipSummary[]> {
    const memberships = await this.db.withSystem((tx) =>
      tx.organizationMembership.findMany({
        where: { userId, status: 'ACTIVE', organization: { deletedAt: null } },
        include: { organization: true, branchAssignments: { select: { branchId: true } } },
        orderBy: { createdAt: 'asc' },
      }),
    );
    return memberships.map((m) => {
      const role = m.role as OrgRoleName;
      return {
        id: m.id,
        organizationId: m.organizationId,
        organizationName: m.organization.name,
        organizationSlug: m.organization.slug,
        organizationStatus: m.organization.status,
        role,
        title: m.title,
        branchIds: m.branchAssignments.map((b) => b.branchId),
        permissions: [...permissionsForRole(role)],
        demoMode: m.organization.demoMode,
      };
    });
  }

  async buildAuthContext(userId: string): Promise<{ user: AuthUser; memberships: MembershipSummary[] } | null> {
    const user = await this.db.client.user.findFirst({
      where: { id: userId, deletedAt: null },
      include: { platformAdmin: true },
    });
    if (!user) return null;
    const memberships = await this.buildMembershipSummaries(userId);
    return { user: this.toAuthUser(user, Boolean(user.platformAdmin)), memberships };
  }

  /** Verify an access token and load the full request auth context. Returns null when invalid. */
  async authenticate(accessToken: string): Promise<RequestAuth | null> {
    const payload = this.crypto.verifyAccessToken(accessToken);
    if (!payload) return null;
    const session = await this.db.client.session.findFirst({
      where: {
        id: payload.sid,
        userId: payload.sub,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { deletedAt: null },
      },
      include: { user: { include: { platformAdmin: true } } },
    });
    if (!session) return null;
    const memberships = await this.buildMembershipSummaries(session.userId);
    return {
      user: this.toAuthUser(session.user, Boolean(session.user.platformAdmin)),
      sessionId: session.id,
      memberships,
      isPlatformAdmin: Boolean(session.user.platformAdmin),
    };
  }

  async me(userId: string): Promise<{ user: AuthUser; memberships: MembershipSummary[] }> {
    const ctx = await this.buildAuthContext(userId);
    if (!ctx) throw new AppException('UNAUTHENTICATED', 'Your account is no longer available.', 401);
    return ctx;
  }

  // -------------------------------------------------------------------------
  // Sessions
  // -------------------------------------------------------------------------

  private async createSession(userId: string, meta: ClientMeta): Promise<{ sessionId: string; accessToken: string; refreshToken: string }> {
    const sessionId = this.crypto.uuid();
    const secret = this.crypto.randomToken(32);
    const refreshToken = `${sessionId}.${secret}`;
    const expiresAt = new Date(Date.now() + this.config.refreshTokenTtlDays * 24 * 60 * 60 * 1000);
    await this.db.client.session.create({
      data: {
        id: sessionId,
        userId,
        refreshTokenHash: this.crypto.sha256(refreshToken),
        userAgent: meta.userAgent ?? null,
        ip: meta.ip ?? null,
        expiresAt,
      },
    });
    return { sessionId, accessToken: this.crypto.signAccessToken({ sub: userId, sid: sessionId }), refreshToken };
  }

  private async buildIssued(userId: string, session: { accessToken: string; refreshToken: string }): Promise<IssuedSession> {
    const ctx = await this.buildAuthContext(userId);
    if (!ctx) throw new AppException('UNAUTHENTICATED', 'Your account is no longer available.', 401);
    return {
      response: {
        user: ctx.user,
        memberships: ctx.memberships,
        accessToken: session.accessToken,
        expiresIn: this.config.accessTokenTtlSeconds,
      },
      refreshToken: session.refreshToken,
    };
  }

  // -------------------------------------------------------------------------
  // Registration / login / refresh / logout
  // -------------------------------------------------------------------------

  async register(input: RegisterInput, meta: ClientMeta): Promise<IssuedSession> {
    const existing = await this.db.client.user.findUnique({ where: { email: input.email } });
    if (existing) {
      throw new AppException('EMAIL_IN_USE', 'An account with this email already exists. Try signing in instead.', 409);
    }
    const passwordHash = await this.crypto.hashPassword(input.password);
    const phone = normalizePhone(input.phone) ?? null;

    if (input.accountType === 'customer') {
      let user: User;
      try {
        user = await this.db.client.user.create({
          data: { email: input.email, name: input.name, phone, passwordHash },
        });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw new AppException('EMAIL_IN_USE', 'An account with this email already exists. Try signing in instead.', 409);
        }
        throw err;
      }
      await this.sendVerificationEmail(user);
      await this.audit.log({
        actorUserId: user.id,
        actorName: user.name,
        action: 'auth.register',
        entityType: 'user',
        entityId: user.id,
        metadata: { accountType: 'customer' },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
      const session = await this.createSession(user.id, meta);
      return this.buildIssued(user.id, session);
    }

    const businessName = input.businessName!;
    let userId: string;
    let organizationId: string;
    try {
      const created = await this.db.withSystem(async (tx) => {
        const user = await tx.user.create({
          data: { email: input.email, name: input.name, phone, passwordHash },
        });
        const slug = await this.uniqueSlug(tx, businessName);
        const settings: OrgSettingsDto = {
          brandColor: DEFAULT_BRAND_COLOR,
          tagline: '',
          allowGuestJoin: true,
          requirePhone: true,
          notifications: { ...DEFAULT_NOTIFICATION_PREFERENCES },
          display: { showNextCount: 5, audioEnabled: true, theme: 'dark' },
        };
        const org = await tx.organization.create({
          data: {
            name: businessName,
            slug,
            category: input.businessCategory || null,
            email: input.email,
            phone,
            settings: settings as unknown as Prisma.InputJsonValue,
            onboardingStep: 1,
            createdById: user.id,
          },
        });
        const plan = await tx.subscriptionPlan.findUnique({ where: { code: 'FREE' } });
        if (plan) {
          const now = new Date();
          const end = new Date(now);
          end.setMonth(end.getMonth() + 1);
          await tx.subscription.create({
            data: {
              organizationId: org.id,
              planId: plan.id,
              status: 'ACTIVE',
              billingCycle: 'MONTHLY',
              currentPeriodStart: now,
              currentPeriodEnd: end,
            },
          });
        }
        await tx.organizationMembership.create({
          data: { organizationId: org.id, userId: user.id, role: 'OWNER', status: 'ACTIVE', title: 'Owner' },
        });
        await tx.notificationTemplate.createMany({
          data: DEFAULT_NOTIFICATION_TEMPLATES.filter((t) => t.channel !== 'IN_APP').map((t) => ({
            organizationId: org.id,
            key: t.key,
            channel: t.channel as 'WHATSAPP' | 'EMAIL' | 'SMS',
            subject: t.subject ?? null,
            body: t.body,
            providerTemplateName: t.providerTemplateName ?? null,
          })),
          skipDuplicates: true,
        });
        await tx.notification.create({
          data: {
            organizationId: org.id,
            userId: user.id,
            title: 'Welcome to QueueLess',
            body: 'Set up your first branch and queue from the onboarding checklist. You can go live in minutes.',
            type: 'WELCOME',
            link: '/dashboard',
          },
        });
        await tx.auditLog.create({
          data: {
            organizationId: org.id,
            actorUserId: user.id,
            actorType: 'USER',
            actorName: user.name,
            action: 'auth.register',
            entityType: 'organization',
            entityId: org.id,
            metadata: { accountType: 'business', organizationName: org.name },
            ip: meta.ip ?? null,
            userAgent: meta.userAgent ?? null,
          },
        });
        return { userId: user.id, organizationId: org.id };
      });
      userId = created.userId;
      organizationId = created.organizationId;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new AppException('EMAIL_IN_USE', 'An account with this email already exists. Try signing in instead.', 409);
      }
      throw err;
    }

    const user = await this.db.client.user.findUniqueOrThrow({ where: { id: userId } });
    await this.sendVerificationEmail(user);
    const session = await this.createSession(userId, meta);
    void organizationId;
    return this.buildIssued(userId, session);
  }

  private async uniqueSlug(tx: Prisma.TransactionClient, name: string): Promise<string> {
    const base = slugify(name) || 'workspace';
    const clipped = base.slice(0, 48);
    let candidate = clipped;
    let suffix = 2;
    // eslint-disable-next-line no-await-in-loop
    while (await tx.organization.findUnique({ where: { slug: candidate }, select: { id: true } })) {
      candidate = `${clipped}-${suffix}`;
      suffix += 1;
      if (suffix > 500) throw new Error('Unable to allocate a unique workspace slug');
    }
    return candidate;
  }

  async login(input: LoginInput, meta: ClientMeta): Promise<IssuedSession> {
    const user = await this.db.client.user.findUnique({ where: { email: input.email }, include: { platformAdmin: true } });
    const valid = Boolean(user && !user.deletedAt && (await this.crypto.verifyPassword(input.password, user.passwordHash)));
    if (!user || !valid) {
      await this.audit.log({
        action: 'auth.login_failed',
        actorType: 'USER',
        actorName: input.email,
        metadata: { email: input.email },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
      throw new AppException('INVALID_CREDENTIALS', 'Incorrect email or password.', 401);
    }
    await this.db.client.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    const session = await this.createSession(user.id, meta);
    await this.audit.log({
      actorUserId: user.id,
      actorName: user.name,
      action: 'auth.login',
      entityType: 'user',
      entityId: user.id,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    return this.buildIssued(user.id, session);
  }

  async refresh(refreshCookie: string | null, meta: ClientMeta): Promise<IssuedSession> {
    const parsed = parseRefreshToken(refreshCookie);
    if (!parsed) throw new AppException('SESSION_EXPIRED', 'Please sign in to continue.', 401);
    const session = await this.db.client.session.findUnique({
      where: { id: parsed.sessionId },
      include: { user: true },
    });
    if (!session || !session.user || session.user.deletedAt) {
      throw new AppException('SESSION_EXPIRED', 'Please sign in to continue.', 401);
    }
    if (session.revokedAt || session.expiresAt <= new Date()) {
      throw new AppException('SESSION_EXPIRED', 'Your session has expired. Please sign in again.', 401);
    }
    const expected = this.crypto.sha256(`${session.id}.${parsed.secret}`);
    if (!this.crypto.safeEqual(expected, session.refreshTokenHash)) {
      // Possible token reuse: revoke the session defensively.
      await this.db.client.session
        .update({ where: { id: session.id }, data: { revokedAt: new Date() } })
        .catch(() => undefined);
      throw new AppException('REFRESH_INVALID', 'Your session is no longer valid. Please sign in again.', 401);
    }
    const newSecret = this.crypto.randomToken(32);
    const newRefreshToken = `${session.id}.${newSecret}`;
    const expiresAt = new Date(Date.now() + this.config.refreshTokenTtlDays * 24 * 60 * 60 * 1000);
    await this.db.client.session.update({
      where: { id: session.id },
      data: {
        refreshTokenHash: this.crypto.sha256(newRefreshToken),
        expiresAt,
        lastUsedAt: new Date(),
        ip: meta.ip ?? session.ip,
        userAgent: meta.userAgent ?? session.userAgent,
      },
    });
    const accessToken = this.crypto.signAccessToken({ sub: session.userId, sid: session.id });
    return this.buildIssued(session.userId, { accessToken, refreshToken: newRefreshToken });
  }

  async logout(refreshCookie: string | null): Promise<void> {
    const parsed = parseRefreshToken(refreshCookie);
    if (!parsed) return;
    await this.db.client.session
      .updateMany({ where: { id: parsed.sessionId, revokedAt: null }, data: { revokedAt: new Date() } })
      .catch(() => undefined);
  }

  async updateProfile(userId: string, input: UpdateProfileInput): Promise<AuthUser> {
    const phone = input.phone === undefined ? undefined : normalizePhone(input.phone) ?? null;
    const user = await this.db.client.user.update({
      where: { id: userId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(phone !== undefined ? { phone } : {}),
      },
      include: { platformAdmin: true },
    });
    return this.toAuthUser(user, Boolean(user.platformAdmin));
  }

  async changePassword(userId: string, sessionId: string, input: ChangePasswordInput): Promise<{ ok: true }> {
    const user = await this.db.client.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppException('UNAUTHENTICATED', 'Your account is no longer available.', 401);
    const ok = await this.crypto.verifyPassword(input.currentPassword, user.passwordHash);
    if (!ok) throw new AppException('INVALID_PASSWORD', 'Your current password is incorrect.', 400);
    const passwordHash = await this.crypto.hashPassword(input.newPassword);
    await this.db.client.user.update({ where: { id: userId }, data: { passwordHash } });
    await this.db.client.session.updateMany({
      where: { userId, id: { not: sessionId }, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.audit.log({
      actorUserId: userId,
      actorName: user.name,
      action: 'auth.password_changed',
      entityType: 'user',
      entityId: userId,
    });
    return { ok: true };
  }

  // -------------------------------------------------------------------------
  // Password reset & email verification
  // -------------------------------------------------------------------------

  async forgotPassword(email: string, meta: ClientMeta): Promise<{ ok: true; devToken?: string }> {
    const user = await this.db.client.user.findFirst({ where: { email, deletedAt: null } });
    if (!user) return { ok: true };
    const token = this.crypto.randomToken(32);
    await this.db.client.passwordResetToken.create({
      data: { userId: user.id, tokenHash: this.crypto.sha256(token), expiresAt: new Date(Date.now() + RESET_TTL_MS) },
    });
    const link = `${this.config.webAppUrl}/reset-password?token=${encodeURIComponent(token)}`;
    const result = await this.mailer.send({
      to: user.email,
      subject: 'Reset your QueueLess password',
      text: `Hi ${user.name},\n\nWe received a request to reset your QueueLess password. Use this link within 30 minutes:\n${link}\n\nIf you did not request this, you can safely ignore this email.`,
      html: emailLayout({
        title: 'Reset your password',
        intro: `Hi ${user.name}, we received a request to reset your QueueLess password. This link is valid for 30 minutes.`,
        cta: { label: 'Reset password', url: link },
        footnote: 'If you did not request a password reset, you can safely ignore this email.',
      }),
      tag: 'password_reset',
    });
    await this.audit.log({
      actorUserId: user.id,
      actorName: user.name,
      action: 'auth.password_reset_requested',
      entityType: 'user',
      entityId: user.id,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    return { ok: true, ...(result.simulated && !this.config.isProduction ? { devToken: token } : {}) };
  }

  async resetPassword(token: string, password: string, meta: ClientMeta): Promise<{ ok: true }> {
    const record = await this.db.client.passwordResetToken.findUnique({
      where: { tokenHash: this.crypto.sha256(token) },
      include: { user: true },
    });
    if (!record || record.usedAt || record.expiresAt <= new Date() || !record.user || record.user.deletedAt) {
      throw new AppException('INVALID_TOKEN', 'This reset link is invalid or has expired. Please request a new one.', 400);
    }
    const passwordHash = await this.crypto.hashPassword(password);
    const now = new Date();
    await this.db.withSystem(async (tx) => {
      await tx.user.update({ where: { id: record.userId }, data: { passwordHash } });
      await tx.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: now } });
      await tx.passwordResetToken.updateMany({
        where: { userId: record.userId, usedAt: null, id: { not: record.id } },
        data: { usedAt: now },
      });
      await tx.session.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: now } });
      await tx.auditLog.create({
        data: {
          actorUserId: record.userId,
          actorType: 'USER',
          actorName: record.user.name,
          action: 'auth.password_reset_completed',
          entityType: 'user',
          entityId: record.userId,
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });
    });
    return { ok: true };
  }

  private async sendVerificationEmail(user: User): Promise<void> {
    try {
      const token = this.crypto.randomToken(32);
      await this.db.client.emailVerificationToken.create({
        data: { userId: user.id, tokenHash: this.crypto.sha256(token), expiresAt: new Date(Date.now() + VERIFICATION_TTL_MS) },
      });
      const link = `${this.config.webAppUrl}/verify-email?token=${encodeURIComponent(token)}`;
      await this.mailer.send({
        to: user.email,
        subject: 'Verify your QueueLess email',
        text: `Hi ${user.name},\n\nWelcome to QueueLess! Please verify your email address using this link:\n${link}\n\nThis link is valid for 24 hours.`,
        html: emailLayout({
          title: 'Verify your email',
          intro: `Hi ${user.name}, welcome to QueueLess! Please confirm your email address to secure your account.`,
          cta: { label: 'Verify email', url: link },
          footnote: 'This link is valid for 24 hours. If you did not create this account, you can ignore this email.',
        }),
        tag: 'email_verification',
      });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[auth] failed to send verification email', err);
    }
  }

  async verifyEmail(token: string): Promise<{ ok: true }> {
    const record = await this.db.client.emailVerificationToken.findUnique({
      where: { tokenHash: this.crypto.sha256(token) },
    });
    if (!record || record.usedAt || record.expiresAt <= new Date()) {
      throw new AppException('INVALID_TOKEN', 'This verification link is invalid or has expired.', 400);
    }
    const now = new Date();
    await this.db.withSystem(async (tx) => {
      await tx.user.update({ where: { id: record.userId }, data: { emailVerifiedAt: now } });
      await tx.emailVerificationToken.update({ where: { id: record.id }, data: { usedAt: now } });
    });
    return { ok: true };
  }

  async resendVerification(email: string): Promise<{ ok: true; devToken?: string }> {
    const user = await this.db.client.user.findFirst({ where: { email, deletedAt: null } });
    if (!user || user.emailVerifiedAt) return { ok: true };
    const token = this.crypto.randomToken(32);
    await this.db.client.emailVerificationToken.create({
      data: { userId: user.id, tokenHash: this.crypto.sha256(token), expiresAt: new Date(Date.now() + VERIFICATION_TTL_MS) },
    });
    const link = `${this.config.webAppUrl}/verify-email?token=${encodeURIComponent(token)}`;
    const result = await this.mailer.send({
      to: user.email,
      subject: 'Verify your QueueLess email',
      text: `Hi ${user.name},\n\nPlease verify your email address using this link:\n${link}\n\nThis link is valid for 24 hours.`,
      html: emailLayout({
        title: 'Verify your email',
        intro: `Hi ${user.name}, please confirm your email address to secure your account.`,
        cta: { label: 'Verify email', url: link },
      }),
      tag: 'email_verification',
    });
    return { ok: true, ...(result.simulated && !this.config.isProduction ? { devToken: token } : {}) };
  }

  // -------------------------------------------------------------------------
  // Staff invitations
  // -------------------------------------------------------------------------

  async inviteInfo(token: string): Promise<InviteInfo> {
    const membership = await this.db.withSystem((tx) =>
      tx.organizationMembership.findFirst({
        where: { inviteTokenHash: this.crypto.sha256(token), status: 'INVITED' },
        include: {
          organization: true,
          user: true,
          branchAssignments: { include: { branch: { select: { name: true } } } },
        },
      }),
    );
    if (
      !membership ||
      !membership.inviteExpiresAt ||
      membership.inviteExpiresAt <= new Date() ||
      membership.organization.deletedAt
    ) {
      throw new AppException('INVITE_INVALID', 'This invitation is invalid or has expired. Ask your manager to resend it.', 404);
    }
    const role = membership.role as OrgRoleName;
    return {
      organizationName: membership.organization.name,
      organizationLogoUrl: membership.organization.logoUrl,
      email: membership.user.email,
      name: membership.user.name,
      role,
      roleLabel: ROLE_LABELS[role],
      title: membership.title,
      branches: membership.branchAssignments.map((b) => b.branch.name),
      hasAccount: Boolean(membership.user.passwordHash),
    };
  }

  async acceptInvite(
    token: string,
    input: AcceptInviteInput,
    authenticatedUserId: string | null,
    meta: ClientMeta,
  ): Promise<IssuedSession> {
    const membership = await this.db.withSystem((tx) =>
      tx.organizationMembership.findFirst({
        where: { inviteTokenHash: this.crypto.sha256(token), status: 'INVITED' },
        include: { organization: true, user: true },
      }),
    );
    if (
      !membership ||
      !membership.inviteExpiresAt ||
      membership.inviteExpiresAt <= new Date() ||
      membership.organization.deletedAt
    ) {
      throw new AppException('INVITE_INVALID', 'This invitation is invalid or has expired. Ask your manager to resend it.', 404);
    }
    if (membership.organization.status === 'SUSPENDED') {
      throw new AppException('ORG_SUSPENDED', 'This organization is currently suspended. Please contact your manager.', 403);
    }
    const user = membership.user;
    if (user.passwordHash) {
      if (!authenticatedUserId || authenticatedUserId !== user.id) {
        throw new AppException(
          'ACCOUNT_EXISTS',
          'An account already exists for this email. Sign in with it to accept the invitation.',
          409,
        );
      }
      await this.db.withSystem(async (tx) => {
        await tx.organizationMembership.update({
          where: { id: membership.id },
          data: { status: 'ACTIVE', inviteTokenHash: null, inviteExpiresAt: null },
        });
        await tx.auditLog.create({
          data: {
            organizationId: membership.organizationId,
            actorUserId: user.id,
            actorType: 'USER',
            actorName: user.name,
            action: 'staff.invite_accepted',
            entityType: 'organization_membership',
            entityId: membership.id,
            metadata: { role: membership.role },
            ip: meta.ip ?? null,
            userAgent: meta.userAgent ?? null,
          },
        });
      });
      const session = await this.createSession(user.id, meta);
      return this.buildIssued(user.id, session);
    }

    const name = input.name?.trim() || user.name;
    const passwordHash = await this.crypto.hashPassword(input.password);
    const now = new Date();
    await this.db.withSystem(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { name, passwordHash, emailVerifiedAt: user.emailVerifiedAt ?? now },
      });
      await tx.organizationMembership.update({
        where: { id: membership.id },
        data: { status: 'ACTIVE', inviteTokenHash: null, inviteExpiresAt: null },
      });
      await tx.auditLog.create({
        data: {
          organizationId: membership.organizationId,
          actorUserId: user.id,
          actorType: 'USER',
          actorName: name,
          action: 'staff.invite_accepted',
          entityType: 'organization_membership',
          entityId: membership.id,
          metadata: { role: membership.role },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });
    });
    const session = await this.createSession(user.id, meta);
    return this.buildIssued(user.id, session);
  }
}
