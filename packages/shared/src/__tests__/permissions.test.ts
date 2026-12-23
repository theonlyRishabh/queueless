import { describe, expect, it } from 'vitest';
import {
  hasPermission,
  isBranchScopedRole,
  ORG_ROLES,
  PERMISSIONS,
  permissionsForRole,
  ROLE_PERMISSIONS,
} from '../index';

describe('role permissions', () => {
  it('gives OWNER every permission', () => {
    const all = Object.values(PERMISSIONS);
    for (const perm of all) expect(hasPermission('OWNER', perm)).toBe(true);
  });

  it('never lets staff roles manage billing or organization settings', () => {
    for (const role of ['BRANCH_MANAGER', 'RECEPTIONIST', 'SERVICE_STAFF'] as const) {
      expect(hasPermission(role, PERMISSIONS.ORG_BILLING)).toBe(false);
      expect(hasPermission(role, PERMISSIONS.ORG_SETTINGS)).toBe(false);
      expect(hasPermission(role, PERMISSIONS.ORG_UPDATE)).toBe(false);
    }
  });

  it('lets receptionists operate queues and create walk-in tokens but not manage staff or services', () => {
    expect(hasPermission('RECEPTIONIST', PERMISSIONS.QUEUE_OPERATE)).toBe(true);
    expect(hasPermission('RECEPTIONIST', PERMISSIONS.TOKEN_CREATE)).toBe(true);
    expect(hasPermission('RECEPTIONIST', PERMISSIONS.TOKEN_CANCEL)).toBe(true);
    expect(hasPermission('RECEPTIONIST', PERMISSIONS.STAFF_MANAGE)).toBe(false);
    expect(hasPermission('RECEPTIONIST', PERMISSIONS.SERVICE_MANAGE)).toBe(false);
    expect(hasPermission('RECEPTIONIST', PERMISSIONS.QUEUE_MANAGE)).toBe(false);
    expect(hasPermission('RECEPTIONIST', PERMISSIONS.ANALYTICS_READ)).toBe(false);
  });

  it('gives service staff operational access only', () => {
    expect(hasPermission('SERVICE_STAFF', PERMISSIONS.QUEUE_OPERATE)).toBe(true);
    expect(hasPermission('SERVICE_STAFF', PERMISSIONS.TOKEN_CREATE)).toBe(false);
    expect(hasPermission('SERVICE_STAFF', PERMISSIONS.CUSTOMER_READ)).toBe(false);
    expect(hasPermission('SERVICE_STAFF', PERMISSIONS.STAFF_MANAGE)).toBe(false);
  });

  it('lets branch managers run their branch but not billing', () => {
    expect(hasPermission('BRANCH_MANAGER', PERMISSIONS.BRANCH_MANAGE)).toBe(true);
    expect(hasPermission('BRANCH_MANAGER', PERMISSIONS.STAFF_MANAGE)).toBe(true);
    expect(hasPermission('BRANCH_MANAGER', PERMISSIONS.ANALYTICS_READ)).toBe(true);
    expect(hasPermission('BRANCH_MANAGER', PERMISSIONS.ORG_BILLING)).toBe(false);
  });

  it('defines permissions for every role and marks operational roles as branch-scoped', () => {
    for (const role of ORG_ROLES) {
      expect(ROLE_PERMISSIONS[role].length).toBeGreaterThan(0);
      expect(permissionsForRole(role)).toEqual(ROLE_PERMISSIONS[role]);
    }
    expect(isBranchScopedRole('OWNER')).toBe(false);
    expect(isBranchScopedRole('BRANCH_MANAGER')).toBe(true);
    expect(isBranchScopedRole('RECEPTIONIST')).toBe(true);
    expect(isBranchScopedRole('SERVICE_STAFF')).toBe(true);
  });
});
