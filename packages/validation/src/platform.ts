import { z } from 'zod';
import { emailSchema, passwordSchema, uuidSchema } from './common';

// ---------------------------------------------------------------------------
// Public contact / sales
// ---------------------------------------------------------------------------

export const contactSchema = z.object({
  name: z.string().trim().min(2, 'Enter your name').max(80),
  email: emailSchema,
  phone: z.string().trim().max(24).optional().or(z.literal('')),
  businessName: z.string().trim().max(120).optional().or(z.literal('')),
  message: z.string().trim().min(10, 'Tell us a little more (10+ characters)').max(2000),
  source: z.enum(['CONTACT', 'SALES', 'DEMO']).default('CONTACT'),
});
export type ContactInput = z.infer<typeof contactSchema>;

// ---------------------------------------------------------------------------
// Billing
// ---------------------------------------------------------------------------

export const checkoutSchema = z.object({
  planCode: z.string().trim().min(2).max(32),
  billingCycle: z.enum(['MONTHLY', 'YEARLY']).default('MONTHLY'),
});

export const verifyPaymentSchema = z.object({
  razorpay_order_id: z.string().trim().min(4),
  razorpay_payment_id: z.string().trim().min(4),
  razorpay_signature: z.string().trim().min(8),
});

export const devActivateSchema = z.object({
  planCode: z.string().trim().min(2).max(32),
  billingCycle: z.enum(['MONTHLY', 'YEARLY']).default('MONTHLY'),
});

// ---------------------------------------------------------------------------
// Support tickets (organization side)
// ---------------------------------------------------------------------------

export const createSupportTicketSchema = z.object({
  subject: z.string().trim().min(4, 'Subject is too short').max(140),
  description: z.string().trim().min(10, 'Describe the issue (10+ characters)').max(3000),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
});
export type CreateSupportTicketInput = z.infer<typeof createSupportTicketSchema>;

export const replySupportTicketSchema = z.object({
  body: z.string().trim().min(1, 'Write a message').max(3000),
});

// ---------------------------------------------------------------------------
// Platform administration
// ---------------------------------------------------------------------------

export const createPlanSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z][A-Z0-9_]{1,31}$/, 'Use uppercase letters, digits and underscores'),
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(300).optional(),
  priceMonthlyInPaise: z.coerce.number().int().min(0).max(100_000_000),
  priceYearlyInPaise: z.coerce.number().int().min(0).max(1_000_000_000).default(0),
  currency: z.string().trim().length(3).default('INR'),
  maxBranches: z.coerce.number().int().min(1).max(10000),
  maxStaff: z.coerce.number().int().min(1).max(100000),
  maxCounters: z.coerce.number().int().min(1).max(10000),
  maxMonthlyTokens: z.coerce.number().int().min(0).max(100_000_000),
  features: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
  isActive: z.boolean().default(true),
  isPublic: z.boolean().default(true),
  sortOrder: z.coerce.number().int().min(0).max(999).default(0),
});
export type CreatePlanInput = z.infer<typeof createPlanSchema>;

export const updatePlanSchema = createPlanSchema.partial().omit({ code: true });

export const suspendOrgSchema = z.object({
  reason: z.string().trim().min(3).max(300),
});

export const updatePlatformOrgSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  planCode: z.string().trim().min(2).max(32).optional(),
  planStatus: z.enum(['TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELED', 'EXPIRED']).optional(),
});

export const updateSupportTicketSchema = z.object({
  status: z.enum(['OPEN', 'IN_PROGRESS', 'WAITING', 'RESOLVED', 'CLOSED']).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
  assignedToId: z.union([uuidSchema, z.null()]).optional(),
});

export const platformSupportReplySchema = z.object({
  body: z.string().trim().min(1).max(3000),
  status: z.enum(['OPEN', 'IN_PROGRESS', 'WAITING', 'RESOLVED', 'CLOSED']).optional(),
});

export const platformSettingSchema = z.object({
  key: z.string().trim().min(2).max(60).regex(/^[a-z0-9_]+$/),
  value: z.unknown(),
});

export const grantPlatformAdminSchema = z.object({
  email: emailSchema,
});

export const createPlatformAdminSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: emailSchema,
  password: passwordSchema,
});

export const platformOrgListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  planCode: z.string().trim().max(32).optional(),
});

export const platformUserListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
  role: z.enum(['OWNER', 'BRANCH_MANAGER', 'RECEPTIONIST', 'SERVICE_STAFF', 'SUPER_ADMIN', 'CUSTOMER']).optional(),
});

export const platformPaymentListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['CREATED', 'PAID', 'FAILED', 'REFUNDED']).optional(),
});

export const platformSubscriptionListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELED', 'EXPIRED']).optional(),
  search: z.string().trim().max(120).optional(),
});

export const platformSupportListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['OPEN', 'IN_PROGRESS', 'WAITING', 'RESOLVED', 'CLOSED']).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
  search: z.string().trim().max(120).optional(),
});

export const auditLogQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(30),
  action: z.string().trim().max(80).optional(),
  organizationId: uuidSchema.optional(),
  actorUserId: uuidSchema.optional(),
  search: z.string().trim().max(120).optional(),
});

export const platformAnalyticsQuerySchema = z.object({
  days: z.coerce.number().int().min(7).max(365).default(30),
});
