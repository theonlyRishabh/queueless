import type { Request } from 'express';
import type { AuthUser, MembershipSummary, OrgRoleName } from '@queueless/shared';
import { isBranchScopedRole } from '@queueless/shared';
import { AppException } from './app-exception';

export interface RequestAuth {
  user: AuthUser;
  sessionId: string;
  memberships: MembershipSummary[];
  isPlatformAdmin: boolean;
}

export interface RequestOrg {
  organizationId: string;
  membership: MembershipSummary;
  role: OrgRoleName;
  permissions: string[];
  branchIds: string[];
  demoMode: boolean;
}

export interface AuthenticatedRequest extends Request {
  auth?: RequestAuth;
  org?: RequestOrg;
  requestId?: string;
}

export interface ClientMeta {
  ip: string | null;
  userAgent: string | null;
}

export function clientMetaFromRequest(req: Request): ClientMeta {
  const forwarded = req.headers['x-forwarded-for'];
  const forwardedIp = typeof forwarded === 'string' ? forwarded.split(',')[0]?.trim() : Array.isArray(forwarded) ? forwarded[0] : undefined;
  const ip = forwardedIp || req.ip || req.socket?.remoteAddress || null;
  const ua = req.headers['user-agent'];
  return {
    ip: ip ? ip.replace(/^::ffff:/, '') : null,
    userAgent: typeof ua === 'string' ? ua.slice(0, 300) : null,
  };
}

/** Branch ids a staff member may access; null means all branches (OWNER). */
export function allowedBranchIds(org: RequestOrg): string[] | null {
  return isBranchScopedRole(org.role) ? org.branchIds : null;
}

export function assertBranchInScope(scope: string[] | null, branchId: string): void {
  if (scope !== null && !scope.includes(branchId)) {
    throw new AppException('BRANCH_ACCESS_DENIED', 'You do not have access to this branch.', 403);
  }
}
