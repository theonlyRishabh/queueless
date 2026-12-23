import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppException } from '../app-exception';
import {
  ALLOW_SUSPENDED_KEY,
  IS_PUBLIC_KEY,
  REQUIRED_PERMISSIONS_KEY,
  REQUIRE_ORG_KEY,
  REQUIRE_PLATFORM_ADMIN_KEY,
} from '../decorators';
import type { AuthenticatedRequest } from '../request.types';

@Injectable()
export class AccessGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const auth = req.auth;
    if (!auth) {
      throw new AppException('UNAUTHENTICATED', 'Please sign in to continue.', 401);
    }

    const requirePlatformAdmin = this.reflector.getAllAndOverride<boolean>(REQUIRE_PLATFORM_ADMIN_KEY, targets);
    if (requirePlatformAdmin) {
      if (!auth.isPlatformAdmin) {
        throw new AppException('FORBIDDEN', 'Platform administrator access is required.', 403);
      }
      return true;
    }

    const requiredPerms = this.reflector.getAllAndOverride<string[]>(REQUIRED_PERMISSIONS_KEY, targets) ?? [];
    const requireOrg = this.reflector.getAllAndOverride<boolean>(REQUIRE_ORG_KEY, targets) ?? false;
    if (!requireOrg && requiredPerms.length === 0) return true;

    const rawHeader = req.headers['x-organization-id'] ?? req.headers['x-org-id'];
    const orgId = (Array.isArray(rawHeader) ? rawHeader[0] : rawHeader)?.trim();
    if (!orgId) {
      throw new AppException('ORG_CONTEXT_REQUIRED', 'Select an organization to continue.', 400);
    }

    const membership = auth.memberships.find((m) => m.organizationId === orgId);
    if (!membership) {
      throw new AppException('ORG_ACCESS_DENIED', 'You do not have access to this organization.', 403);
    }

    const allowSuspended = this.reflector.getAllAndOverride<boolean>(ALLOW_SUSPENDED_KEY, targets) ?? false;
    if (membership.organizationStatus === 'SUSPENDED' && !allowSuspended) {
      throw new AppException('ORG_SUSPENDED', 'This organization has been suspended. Please contact support for help.', 403);
    }

    if (requiredPerms.length > 0 && !requiredPerms.every((p) => membership.permissions.includes(p))) {
      throw new AppException('FORBIDDEN', 'You do not have permission to perform this action.', 403);
    }

    req.org = {
      organizationId: orgId,
      membership,
      role: membership.role,
      permissions: membership.permissions,
      branchIds: membership.branchIds,
      demoMode: membership.demoMode,
    };
    return true;
  }
}
