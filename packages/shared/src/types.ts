import type { OrgRoleName, PlanCode, QueueStatusValue, TokenStatusValue } from './constants';
import type { WaitEstimate, WaitConfidence } from './waiting-time';

// ---------------------------------------------------------------------------
// Auth & organization context
// ---------------------------------------------------------------------------

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  avatarUrl: string | null;
  emailVerified: boolean;
  isPlatformAdmin: boolean;
}

export interface MembershipSummary {
  id: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  organizationStatus: 'ACTIVE' | 'SUSPENDED';
  role: OrgRoleName;
  title: string | null;
  branchIds: string[];
  permissions: string[];
  demoMode: boolean;
}

export interface PlanDto {
  id: string;
  code: PlanCode | string;
  name: string;
  description: string | null;
  priceMonthlyInPaise: number;
  priceYearlyInPaise: number;
  currency: string;
  maxBranches: number;
  maxStaff: number;
  maxCounters: number;
  maxMonthlyTokens: number;
  features: string[];
  isActive: boolean;
  isPublic: boolean;
  sortOrder: number;
}

export interface PlanUsage {
  branches: number;
  staff: number;
  counters: number;
  tokensThisMonth: number;
}

export interface SubscriptionDto {
  id: string;
  status: 'TRIALING' | 'ACTIVE' | 'PAST_DUE' | 'CANCELED' | 'EXPIRED';
  billingCycle: 'MONTHLY' | 'YEARLY';
  currentPeriodStart: string;
  currentPeriodEnd: string;
  trialEndsAt: string | null;
  cancelAtPeriodEnd: boolean;
  plan: PlanDto;
  usage: PlanUsage;
}

export interface AuthSessionResponse {
  user: AuthUser;
  memberships: MembershipSummary[];
  accessToken: string;
  expiresIn: number;
}

// ---------------------------------------------------------------------------
// Business configuration
// ---------------------------------------------------------------------------

export interface OperatingHourDto {
  dayOfWeek: number;
  openTime: string;
  closeTime: string;
  isClosed: boolean;
}

export interface BranchDto {
  id: string;
  name: string;
  code: string | null;
  addressLine: string;
  city: string;
  state: string;
  country: string;
  postalCode: string | null;
  phone: string | null;
  email: string | null;
  timezone: string;
  publicId: string;
  isActive: boolean;
  operatingHours: OperatingHourDto[];
  serviceCount?: number;
  counterCount?: number;
  staffCount?: number;
  createdAt: string;
}

export interface ServiceDto {
  id: string;
  branchId: string;
  branchName: string;
  name: string;
  description: string | null;
  prefix: string;
  color: string | null;
  avgDurationMinutes: number;
  priorityEnabled: boolean;
  maxDailyTokens: number | null;
  isActive: boolean;
  queue: {
    id: string;
    name: string;
    publicId: string;
    status: QueueStatusValue;
    priorityPolicy: string;
  };
  createdAt: string;
}

export interface CounterDto {
  id: string;
  branchId: string;
  branchName: string;
  name: string;
  description: string | null;
  isActive: boolean;
  serviceIds: string[];
  services: Array<{ id: string; name: string }>;
  staffIds: string[];
  staff: Array<{ membershipId: string; name: string }>;
  createdAt: string;
}

export interface StaffMemberDto {
  id: string;
  userId: string;
  name: string;
  email: string;
  phone: string | null;
  role: OrgRoleName;
  status: 'ACTIVE' | 'INVITED' | 'SUSPENDED';
  title: string | null;
  branchIds: string[];
  counterIds: string[];
  lastLoginAt: string | null;
  createdAt: string;
}

export interface CustomerDto {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  totalVisits: number;
  lastVisitAt: string | null;
  createdAt: string;
}

export interface DisplayDeviceDto {
  id: string;
  branchId: string;
  branchName: string;
  queueId: string | null;
  queueName: string | null;
  name: string;
  publicDisplayId: string;
  layout: 'CLASSIC' | 'GRID' | 'COMPACT';
  theme: string;
  showNextCount: number;
  audioEnabled: boolean;
  isActive: boolean;
  lastSeenAt: string | null;
  createdAt: string;
}

export interface NotificationDto {
  id: string;
  title: string;
  body: string;
  type: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationDeliveryDto {
  id: string;
  tokenId: string | null;
  tokenNumber?: string | null;
  eventKey: string;
  channel: 'EMAIL' | 'SMS' | 'WHATSAPP' | 'IN_APP';
  recipient: string;
  subject: string | null;
  status: 'PENDING' | 'SENT' | 'SIMULATED' | 'FAILED' | 'SKIPPED';
  attempts: number;
  error: string | null;
  sentAt: string | null;
  createdAt: string;
}

export interface NotificationTemplateDto {
  id: string;
  key: string;
  channel: 'EMAIL' | 'SMS' | 'WHATSAPP' | 'IN_APP';
  subject: string | null;
  body: string;
  providerTemplateName: string | null;
  isActive: boolean;
}

export interface NotificationPrefsDto {
  prefs: Record<string, string[]>;
  templates: NotificationTemplateDto[];
  channels: Array<{ channel: string; configured: boolean; mode: 'live' | 'test' }>;
}

export interface OrgSettingsDto {
  brandColor: string;
  tagline: string;
  allowGuestJoin: boolean;
  requirePhone: boolean;
  notifications: Record<string, string[]>;
  display: { showNextCount: number; audioEnabled: boolean; theme: string };
}

export interface OrgDto {
  id: string;
  name: string;
  slug: string;
  category: string | null;
  description: string | null;
  logoUrl: string | null;
  website: string | null;
  email: string | null;
  phone: string | null;
  addressLine: string | null;
  city: string | null;
  state: string | null;
  country: string;
  postalCode: string | null;
  timezone: string;
  currency: string;
  status: 'ACTIVE' | 'SUSPENDED';
  settings: OrgSettingsDto;
  demoMode: boolean;
  onboardingStep: number;
  onboardingCompletedAt: string | null;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Queue engine — staff views
// ---------------------------------------------------------------------------

export interface StaffQueueToken {
  id: string;
  tokenNumber: string;
  publicId: string;
  status: TokenStatusValue;
  customerName: string;
  customerPhone: string | null;
  customerEmail: string | null;
  priority: number;
  priorityReason: string | null;
  source: 'QR' | 'WALK_IN' | 'APPOINTMENT';
  joinedAt: string;
  calledAt: string | null;
  servingStartedAt: string | null;
  completedAt: string | null;
  skippedAt: string | null;
  cancelledAt: string | null;
  noShowAt: string | null;
  counterId: string | null;
  counterName: string | null;
  position: number | null;
  eta: { minMinutes: number; maxMinutes: number } | null;
  waitMinutes: number | null;
  isDemo: boolean;
  notes: string | null;
  estimatedWaitAtJoin: number | null;
  actualServiceSeconds: number | null;
  appointmentId: string | null;
}

export interface QueueLiveStats {
  waiting: number;
  called: number;
  serving: number;
  completedToday: number;
  cancelledToday: number;
  noShowToday: number;
  skippedToday: number;
  totalToday: number;
  avgWaitMinutes: number | null;
  avgServiceMinutes: number | null;
}

export interface QueueCounterInfo {
  id: string;
  name: string;
  isActive: boolean;
  serviceIds: string[];
  staffNames: string[];
}

export interface StaffQueueSnapshot {
  queue: {
    id: string;
    name: string;
    publicId: string;
    prefix: string;
    status: QueueStatusValue;
    priorityPolicy: string;
    organizationId: string;
    organizationName: string;
    organizationLogoUrl: string | null;
    brandColor: string;
    branchId: string;
    branchName: string;
    branchCity: string;
    branchTimezone: string;
    serviceId: string;
    serviceName: string;
    avgDurationMinutes: number;
    priorityEnabled: boolean;
    serviceDate: string;
    lastCalledAt: string | null;
  };
  nowServing: StaffQueueToken[];
  waiting: StaffQueueToken[];
  skipped: StaffQueueToken[];
  stats: QueueLiveStats;
  counters: QueueCounterInfo[];
  /** Estimate for a new customer joining right now. */
  eta: WaitEstimate;
  serverTime: string;
}

export interface QueueListItem {
  id: string;
  name: string;
  publicId: string;
  status: QueueStatusValue;
  priorityPolicy: string;
  branchId: string;
  branchName: string;
  serviceId: string;
  serviceName: string;
  prefix: string;
  avgDurationMinutes: number;
  waiting: number;
  serving: number;
  completedToday: number;
  eta: { minMinutes: number; maxMinutes: number; confidence: WaitConfidence };
  counters: number;
}

// ---------------------------------------------------------------------------
// Queue engine — customer views
// ---------------------------------------------------------------------------

export interface PublicTicketView {
  publicId: string;
  tokenNumber: string;
  status: TokenStatusValue;
  customerName: string;
  serviceName: string;
  branchName: string;
  branchAddress: string;
  branchPhone: string | null;
  organizationName: string;
  organizationLogoUrl: string | null;
  brandColor: string;
  queueStatus: QueueStatusValue;
  queuePublicId: string;
  serviceDate: string;
  joinedAt: string;
  calledAt: string | null;
  servingStartedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  counterName: string | null;
  peopleAhead: number;
  position: number | null;
  nowServing: Array<{ tokenNumber: string; counterName: string | null; status: 'CALLED' | 'SERVING' }>;
  eta: {
    minMinutes: number;
    maxMinutes: number;
    confidence: WaitConfidence;
    updatedAt: string;
  } | null;
  canCancel: boolean;
  estimatedWaitAtJoin: number | null;
  isDemo: boolean;
  serverTime: string;
}

export interface PublicTicketSummary {
  publicId: string;
  tokenNumber: string;
  status: TokenStatusValue;
  customerName: string;
  serviceName: string;
  branchName: string;
  organizationName: string;
  brandColor: string;
  joinedAt: string;
  serviceDate: string;
  canCancel: boolean;
}

export interface PublicJoinService {
  serviceId: string;
  queuePublicId: string;
  name: string;
  description: string | null;
  color: string | null;
  avgDurationMinutes: number;
  queueStatus: QueueStatusValue;
  priorityEnabled: boolean;
  waitingCount: number;
  eta: { minMinutes: number; maxMinutes: number; confidence: WaitConfidence };
}

export interface PublicJoinInfo {
  organization: { name: string; logoUrl: string | null; brandColor: string; category: string | null };
  branch: {
    publicId: string;
    name: string;
    addressLine: string;
    city: string;
    state: string;
    postalCode: string | null;
    phone: string | null;
    timezone: string;
    isOpenNow: boolean;
    todayHours: { openTime: string; closeTime: string; isClosed: boolean } | null;
  };
  services: PublicJoinService[];
  requirePhone: boolean;
  allowGuestJoin: boolean;
}

// ---------------------------------------------------------------------------
// Digital display
// ---------------------------------------------------------------------------

export interface DisplayView {
  displayId: string;
  displayName: string;
  layout: 'CLASSIC' | 'GRID' | 'COMPACT';
  theme: string;
  audioEnabled: boolean;
  showNextCount: number;
  organizationName: string;
  organizationLogoUrl: string | null;
  brandColor: string;
  branchName: string;
  queueId: string;
  queueName: string;
  serviceName: string;
  queueStatus: QueueStatusValue;
  nowServing: Array<{ tokenNumber: string; counterName: string | null; status: 'CALLED' | 'SERVING' }>;
  nextTokens: string[];
  lastUpdatedAt: string;
  announcement: { tokenNumber: string; counterName: string | null; at: string } | null;
}

// ---------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------

export interface AnalyticsOverview {
  range: { from: string; to: string; days: number; branchId: string | null; timezone: string };
  kpis: {
    totalCustomersToday: number;
    waitingNow: number;
    servedToday: number;
    avgWaitMinutesToday: number | null;
    avgServiceMinutesToday: number | null;
    abandonmentRateToday: number;
    noShowRateToday: number;
    cancelledToday: number;
    totalTokens: number;
    completed: number;
    cancelled: number;
    noShow: number;
    skipped: number;
    avgWaitMinutes: number | null;
    avgServiceMinutes: number | null;
    noShowRate: number;
    abandonmentRate: number;
    peakHour: number | null;
  };
  branches: { active: number; total: number };
  staff: { active: number };
  tokensByDay: Array<{ date: string; total: number; completed: number; cancelled: number; noShow: number }>;
  peakHours: Array<{ hour: number; tokens: number }>;
  serviceBreakdown: Array<{
    serviceId: string;
    serviceName: string;
    branchName: string;
    total: number;
    completed: number;
    avgWaitMinutes: number | null;
    avgServiceMinutes: number | null;
  }>;
  branchComparison: Array<{
    branchId: string;
    branchName: string;
    total: number;
    completed: number;
    avgWaitMinutes: number | null;
    avgServiceMinutes: number | null;
    noShowRate: number;
    abandonmentRate: number;
  }>;
  queuePerformance: Array<{
    queueId: string;
    queueName: string;
    serviceName: string;
    branchName: string;
    waiting: number;
    completedToday: number;
    avgWaitMinutes: number | null;
  }>;
  staffWorkload: Array<{
    userId: string;
    name: string;
    role: string;
    called: number;
    completed: number;
    avgServiceMinutes: number | null;
  }>;
  counterUtilization: Array<{
    counterId: string;
    counterName: string;
    branchName: string;
    served: number;
    avgServiceMinutes: number | null;
  }>;
}

// ---------------------------------------------------------------------------
// Billing, support, platform admin
// ---------------------------------------------------------------------------

export interface PaymentDto {
  id: string;
  organizationId?: string;
  organizationName?: string;
  provider: string;
  providerOrderId: string | null;
  providerPaymentId: string | null;
  amountInPaise: number;
  currency: string;
  status: 'CREATED' | 'PAID' | 'FAILED' | 'REFUNDED';
  method: string | null;
  createdAt: string;
  paidAt: string | null;
}

export interface CheckoutResponse {
  mode: 'razorpay' | 'test';
  orderId: string;
  amountInPaise: number;
  currency: string;
  keyId?: string;
  planName: string;
  organizationName: string;
  prefill?: { name?: string; email?: string; contact?: string };
  testMode?: boolean;
}

export interface SupportMessageDto {
  id: string;
  authorName: string;
  authorId: string | null;
  isStaff: boolean;
  body: string;
  createdAt: string;
}

export interface SupportTicketDto {
  id: string;
  ticketNumber: string;
  organizationId?: string;
  organizationName?: string;
  subject: string;
  description: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  status: 'OPEN' | 'IN_PROGRESS' | 'WAITING' | 'RESOLVED' | 'CLOSED';
  assignedToId: string | null;
  createdAt: string;
  updatedAt: string;
  messages?: SupportMessageDto[];
}

export interface AuditLogDto {
  id: string;
  organizationId: string | null;
  organizationName?: string | null;
  actorUserId: string | null;
  actorName: string | null;
  actorType: 'USER' | 'CUSTOMER' | 'SYSTEM';
  action: string;
  entityType: string | null;
  entityId: string | null;
  metadata: Record<string, unknown>;
  ip: string | null;
  createdAt: string;
}

export interface PlatformOverview {
  organizations: { total: number; active: number; suspended: number; newThisMonth: number };
  users: { total: number; newThisMonth: number };
  tokens: { total: number; thisMonth: number; today: number };
  mrrInPaise: number;
  arrInPaise: number;
  subscriptionDistribution: Array<{ planCode: string; planName: string; count: number; priceMonthlyInPaise: number }>;
  revenueByMonth: Array<{ month: string; revenueInPaise: number }>;
  recentActivity: AuditLogDto[];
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

export interface PlatformOrgDto {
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

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ApiErrorBody {
  statusCode: number;
  code: string;
  message: string;
  details?: unknown;
  requestId?: string;
}
