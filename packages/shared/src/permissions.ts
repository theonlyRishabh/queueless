import type { OrgRoleName } from './constants';

export const PERMISSIONS = {
  ORG_READ: 'org:read',
  ORG_UPDATE: 'org:update',
  ORG_BILLING: 'org:billing',
  ORG_SETTINGS: 'org:settings',
  BRANCH_READ: 'branch:read',
  BRANCH_MANAGE: 'branch:manage',
  SERVICE_READ: 'service:read',
  SERVICE_MANAGE: 'service:manage',
  COUNTER_READ: 'counter:read',
  COUNTER_MANAGE: 'counter:manage',
  STAFF_READ: 'staff:read',
  STAFF_MANAGE: 'staff:manage',
  QUEUE_READ: 'queue:read',
  QUEUE_OPERATE: 'queue:operate',
  QUEUE_MANAGE: 'queue:manage',
  TOKEN_CREATE: 'token:create',
  TOKEN_CANCEL: 'token:cancel',
  CUSTOMER_READ: 'customer:read',
  CUSTOMER_MANAGE: 'customer:manage',
  ANALYTICS_READ: 'analytics:read',
  NOTIFICATIONS_MANAGE: 'notifications:manage',
  DISPLAY_MANAGE: 'display:manage',
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const OWNER_PERMISSIONS: Permission[] = Object.values(PERMISSIONS);

const BRANCH_MANAGER_PERMISSIONS: Permission[] = [
  PERMISSIONS.ORG_READ,
  PERMISSIONS.BRANCH_READ,
  PERMISSIONS.BRANCH_MANAGE,
  PERMISSIONS.SERVICE_READ,
  PERMISSIONS.SERVICE_MANAGE,
  PERMISSIONS.COUNTER_READ,
  PERMISSIONS.COUNTER_MANAGE,
  PERMISSIONS.STAFF_READ,
  PERMISSIONS.STAFF_MANAGE,
  PERMISSIONS.QUEUE_READ,
  PERMISSIONS.QUEUE_OPERATE,
  PERMISSIONS.QUEUE_MANAGE,
  PERMISSIONS.TOKEN_CREATE,
  PERMISSIONS.TOKEN_CANCEL,
  PERMISSIONS.CUSTOMER_READ,
  PERMISSIONS.CUSTOMER_MANAGE,
  PERMISSIONS.ANALYTICS_READ,
  PERMISSIONS.NOTIFICATIONS_MANAGE,
  PERMISSIONS.DISPLAY_MANAGE,
];

const RECEPTIONIST_PERMISSIONS: Permission[] = [
  PERMISSIONS.ORG_READ,
  PERMISSIONS.BRANCH_READ,
  PERMISSIONS.SERVICE_READ,
  PERMISSIONS.COUNTER_READ,
  PERMISSIONS.QUEUE_READ,
  PERMISSIONS.QUEUE_OPERATE,
  PERMISSIONS.TOKEN_CREATE,
  PERMISSIONS.TOKEN_CANCEL,
  PERMISSIONS.CUSTOMER_READ,
  PERMISSIONS.CUSTOMER_MANAGE,
];

const SERVICE_STAFF_PERMISSIONS: Permission[] = [
  PERMISSIONS.ORG_READ,
  PERMISSIONS.BRANCH_READ,
  PERMISSIONS.SERVICE_READ,
  PERMISSIONS.COUNTER_READ,
  PERMISSIONS.QUEUE_READ,
  PERMISSIONS.QUEUE_OPERATE,
];

export const ROLE_PERMISSIONS: Record<OrgRoleName, readonly Permission[]> = {
  OWNER: OWNER_PERMISSIONS,
  BRANCH_MANAGER: BRANCH_MANAGER_PERMISSIONS,
  RECEPTIONIST: RECEPTIONIST_PERMISSIONS,
  SERVICE_STAFF: SERVICE_STAFF_PERMISSIONS,
};

export function permissionsForRole(role: OrgRoleName): readonly Permission[] {
  return ROLE_PERMISSIONS[role] ?? [];
}

export function hasPermission(role: OrgRoleName, permission: Permission): boolean {
  return permissionsForRole(role).includes(permission);
}

export function hasAnyPermission(role: OrgRoleName, permissions: readonly Permission[]): boolean {
  return permissions.some((p) => hasPermission(role, p));
}

/** Roles that are operational (branch-scoped) rather than organization-wide. */
export function isBranchScopedRole(role: OrgRoleName): boolean {
  return role === 'BRANCH_MANAGER' || role === 'RECEPTIONIST' || role === 'SERVICE_STAFF';
}

/** Roles that can be granted through staff invitations. */
export const INVITABLE_ROLES: OrgRoleName[] = ['BRANCH_MANAGER', 'RECEPTIONIST', 'SERVICE_STAFF'];
