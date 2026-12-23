import type { Paginated } from '@queueless/shared';

export interface PlatformOverview {
  organizations: { total: number; active: number; suspended: number; newThisMonth: number };
  users: { total: number; newThisMonth: number };
  tokens: { total: number; thisMonth: number; today: number };
  mrrInPaise: number;
  arrInPaise: number;
  subscriptionDistribution: Array<{ planCode: string; planName: string; count: number; priceMonthlyInPaise: number }>;
  revenueByMonth: Array<{ month: string; revenueInPaise: number }>;
  recentActivity: Array<{
    id: string;
    organizationName?: string | null;
    actorName: string | null;
    actorType: string;
    action: string;
    entityType: string | null;
    createdAt: string;
  }>;
  recentOrganizations: Array<{
    id: string;
    name: string;
    slug: string;
    planName: string | null;
    status: 'ACTIVE' | 'SUSPENDED';
    branches: number;
    staff: number;
    createdAt: string;
  }>;
}

export interface PlatformAnalytics {
  days: number;
  range: { from: string; to: string };
  signupsByDay: Array<{ date: string; count: number }>;
  tokensByDay: Array<{ date: string; total: number; completed: number }>;
  revenueByMonth: Array<{ month: string; revenueInPaise: number }>;
  planDistribution: Array<{ planCode: string; planName: string; count: number; mrrInPaise: number }>;
  topOrganizations: Array<{ id: string; name: string; tokens: number }>;
}

export interface PlatformOrg {
  id: string;
  name: string;
  slug: string;
  category: string | null;
  city: string | null;
  country: string;
  status: 'ACTIVE' | 'SUSPENDED';
  demoMode: boolean;
  createdAt: string;
  ownerName: string | null;
  ownerEmail: string | null;
  planCode: string | null;
  planName: string | null;
  subscriptionStatus: string | null;
  branches: number;
  staff: number;
  counters: number;
  tokensTotal: number;
  tokensThisMonth: number;
  mrrInPaise: number;
}

export interface PlatformUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  avatarUrl: string | null;
  emailVerified: boolean;
  isPlatformAdmin: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  memberships: Array<{
    organizationId: string;
    organizationName: string;
    role: string;
    status: string;
  }>;
}

export interface PlatformAdmin {
  userId: string;
  name: string;
  email: string;
  createdAt: string;
}

export interface PlatformSubscription {
  id: string;
  organizationId: string;
  organizationName: string;
  planCode: string;
  planName: string;
  status: string;
  billingCycle: string;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  trialEndsAt: string | null;
  cancelAtPeriodEnd: boolean;
  createdAt: string;
}

export interface PlatformSetting {
  key: string;
  value: unknown;
  updatedAt: string;
}

export type PlatformPage<T> = Paginated<T>;
