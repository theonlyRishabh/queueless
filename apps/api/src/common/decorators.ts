import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Permission } from '@queueless/shared';
import { clientMetaFromRequest, type AuthenticatedRequest, type ClientMeta, type RequestAuth, type RequestOrg } from './request.types';

export const IS_PUBLIC_KEY = 'ql:isPublic';
export const REQUIRED_PERMISSIONS_KEY = 'ql:permissions';
export const REQUIRE_ORG_KEY = 'ql:requireOrg';
export const REQUIRE_PLATFORM_ADMIN_KEY = 'ql:platformAdmin';
export const ALLOW_SUSPENDED_KEY = 'ql:allowSuspended';

/** Route is accessible without authentication (an auth token, if sent, is still parsed). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Requires organization context (X-Organization-Id) and the given permissions. */
export const RequirePermissions = (...permissions: Permission[]) => SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions);

/** Requires organization context without any specific permission. */
export const RequireOrg = () => SetMetadata(REQUIRE_ORG_KEY, true);

/** Requires a platform administrator account. */
export const RequirePlatformAdmin = () => SetMetadata(REQUIRE_PLATFORM_ADMIN_KEY, true);

/** Allows access even when the organization is suspended (e.g. billing / support). */
export const AllowSuspended = () => SetMetadata(ALLOW_SUSPENDED_KEY, true);

export const CurrentAuth = createParamDecorator((_data: unknown, ctx: ExecutionContext): RequestAuth | undefined => {
  return ctx.switchToHttp().getRequest<AuthenticatedRequest>().auth;
});

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  return ctx.switchToHttp().getRequest<AuthenticatedRequest>().auth?.user;
});

export const CurrentOrg = createParamDecorator((_data: unknown, ctx: ExecutionContext): RequestOrg => {
  const org = ctx.switchToHttp().getRequest<AuthenticatedRequest>().org;
  if (!org) throw new Error('CurrentOrg used on a route without organization context');
  return org;
});

export const ClientMetaParam = createParamDecorator((_data: unknown, ctx: ExecutionContext): ClientMeta => {
  return clientMetaFromRequest(ctx.switchToHttp().getRequest());
});
