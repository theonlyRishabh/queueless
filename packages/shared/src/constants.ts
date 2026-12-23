export const PRODUCT_NAME = 'QueueLess';
export const PRODUCT_TAGLINE = 'Less Waiting. More Living.';
export const DEFAULT_TIMEZONE = 'Asia/Kolkata';
export const DEFAULT_CURRENCY = 'INR';
export const DEFAULT_COUNTRY = 'India';

export const PLAN_CODES = ['FREE', 'STARTER', 'PROFESSIONAL', 'ENTERPRISE'] as const;
export type PlanCode = (typeof PLAN_CODES)[number];

export const ORG_ROLES = ['OWNER', 'BRANCH_MANAGER', 'RECEPTIONIST', 'SERVICE_STAFF'] as const;
export type OrgRoleName = (typeof ORG_ROLES)[number];

export const ROLE_LABELS: Record<OrgRoleName, string> = {
  OWNER: 'Business Owner',
  BRANCH_MANAGER: 'Branch Manager',
  RECEPTIONIST: 'Receptionist',
  SERVICE_STAFF: 'Service Staff',
};

export const TOKEN_STATUS_VALUES = [
  'WAITING',
  'CALLED',
  'SERVING',
  'COMPLETED',
  'SKIPPED',
  'CANCELLED',
  'NO_SHOW',
  'EXPIRED',
] as const;
export type TokenStatusValue = (typeof TOKEN_STATUS_VALUES)[number];

export const TOKEN_STATUS_LABELS: Record<TokenStatusValue, string> = {
  WAITING: 'Waiting',
  CALLED: 'Called',
  SERVING: 'In service',
  COMPLETED: 'Completed',
  SKIPPED: 'Skipped',
  CANCELLED: 'Cancelled',
  NO_SHOW: 'No show',
  EXPIRED: 'Expired',
};

export const ACTIVE_TOKEN_STATUSES: readonly TokenStatusValue[] = ['WAITING', 'CALLED', 'SERVING'];
export const TERMINAL_TOKEN_STATUSES: readonly TokenStatusValue[] = ['COMPLETED', 'CANCELLED', 'NO_SHOW', 'EXPIRED'];

export const QUEUE_STATUS_VALUES = ['OPEN', 'PAUSED', 'CLOSED'] as const;
export type QueueStatusValue = (typeof QUEUE_STATUS_VALUES)[number];

export const STAFF_ROLE_DESCRIPTIONS: Record<OrgRoleName, string> = {
  OWNER: 'Full access to the organization, billing, branches and staff.',
  BRANCH_MANAGER: 'Runs assigned branches: queues, staff, counters, services and analytics.',
  RECEPTIONIST: 'Registers walk-ins, manages check-ins and operates queues.',
  SERVICE_STAFF: 'Calls and serves customers from assigned queues and counters.',
};

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

export const NOTIFICATION_EVENT_KEYS = [
  'TOKEN_CREATED',
  'TURN_APPROACHING',
  'TURN_CALLED',
  'QUEUE_PAUSED',
  'QUEUE_CLOSED',
  'TOKEN_CANCELLED',
] as const;
export type NotificationEventKey = (typeof NOTIFICATION_EVENT_KEYS)[number];

export const NOTIFICATION_EVENT_LABELS: Record<NotificationEventKey, string> = {
  TOKEN_CREATED: 'Token confirmation',
  TURN_APPROACHING: 'Turn approaching',
  TURN_CALLED: 'Turn called',
  QUEUE_PAUSED: 'Queue paused',
  QUEUE_CLOSED: 'Queue closed',
  TOKEN_CANCELLED: 'Token cancelled',
};

export const CUSTOMER_CHANNELS = ['WHATSAPP', 'SMS', 'EMAIL'] as const;
export type CustomerChannel = (typeof CUSTOMER_CHANNELS)[number];
export const CHANNEL_LABELS: Record<string, string> = {
  WHATSAPP: 'WhatsApp',
  SMS: 'SMS',
  EMAIL: 'Email',
  IN_APP: 'In-app',
};

export const BUSINESS_CATEGORIES = [
  'Clinic & Healthcare',
  'Dental Clinic',
  'Diagnostic Laboratory',
  'Salon & Barber',
  'Beauty & Wellness',
  'Bank & Financial Services',
  'Government & Public Services',
  'Repair & Maintenance',
  'Customer Service Centre',
  'Other',
] as const;

export const APPROACHING_THRESHOLD = 2;
