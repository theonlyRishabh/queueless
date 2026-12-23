import { z } from 'zod';
import {
  emailSchema,
  hexColorSchema,
  optionalPhoneSchema,
  timeStringSchema,
  timezoneSchema,
  uuidSchema,
} from './common';

export const orgRoleSchema = z.enum(['OWNER', 'BRANCH_MANAGER', 'RECEPTIONIST', 'SERVICE_STAFF']);
export const invitableRoleSchema = z.enum(['BRANCH_MANAGER', 'RECEPTIONIST', 'SERVICE_STAFF']);

export const notificationPrefsSchema = z.record(
  z.enum(['TOKEN_CREATED', 'TURN_APPROACHING', 'TURN_CALLED', 'QUEUE_PAUSED', 'QUEUE_CLOSED', 'TOKEN_CANCELLED']),
  z.array(z.enum(['WHATSAPP', 'SMS', 'EMAIL'])).max(3),
);

export const orgSettingsSchema = z.object({
  brandColor: hexColorSchema.optional(),
  tagline: z.string().trim().max(120).optional(),
  allowGuestJoin: z.boolean().optional(),
  requirePhone: z.boolean().optional(),
  notifications: notificationPrefsSchema.optional(),
  display: z
    .object({
      showNextCount: z.number().int().min(1).max(15).optional(),
      audioEnabled: z.boolean().optional(),
      theme: z.enum(['dark', 'light']).optional(),
    })
    .optional(),
});

export const updateOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  category: z.string().trim().max(80).optional(),
  description: z.string().trim().max(600).optional(),
  logoUrl: z.union([z.string().trim().url('Enter a valid URL'), z.literal('')]).optional(),
  website: z.union([z.string().trim().url('Enter a valid URL'), z.literal('')]).optional(),
  email: z.union([emailSchema, z.literal('')]).optional(),
  phone: z.union([z.string().trim().max(24), z.literal('')]).optional(),
  addressLine: z.string().trim().max(200).optional(),
  city: z.string().trim().max(80).optional(),
  state: z.string().trim().max(80).optional(),
  country: z.string().trim().max(80).optional(),
  postalCode: z.string().trim().max(16).optional(),
  timezone: timezoneSchema.optional(),
  settings: orgSettingsSchema.optional(),
});
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;

export const updateOnboardingSchema = z.object({
  step: z.number().int().min(0).max(9),
  completed: z.boolean().optional(),
});

// ---------------------------------------------------------------------------
// Branches
// ---------------------------------------------------------------------------

export const operatingHourSchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  openTime: timeStringSchema,
  closeTime: timeStringSchema,
  isClosed: z.boolean().default(false),
});

export const createBranchSchema = z.object({
  name: z.string().trim().min(2, 'Branch name is required').max(100),
  code: z.string().trim().max(12).optional(),
  addressLine: z.string().trim().min(3, 'Address is required').max(200),
  city: z.string().trim().min(2, 'City is required').max(80),
  state: z.string().trim().min(2, 'State is required').max(80),
  country: z.string().trim().max(80).default('India'),
  postalCode: z.string().trim().max(16).optional(),
  phone: optionalPhoneSchema,
  email: z.union([emailSchema, z.literal('')]).optional(),
  timezone: timezoneSchema.optional(),
  operatingHours: z.array(operatingHourSchema).length(7).optional(),
});
export type CreateBranchInput = z.infer<typeof createBranchSchema>;

export const updateBranchSchema = createBranchSchema.partial().extend({
  isActive: z.boolean().optional(),
});
export type UpdateBranchInput = z.infer<typeof updateBranchSchema>;

export const setOperatingHoursSchema = z.object({
  hours: z.array(operatingHourSchema).length(7),
});

// ---------------------------------------------------------------------------
// Services
// ---------------------------------------------------------------------------

export const createServiceSchema = z.object({
  branchId: uuidSchema,
  name: z.string().trim().min(2, 'Service name is required').max(100),
  description: z.string().trim().max(500).optional(),
  prefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{1,3}$/, 'Prefix must be 1–3 letters or digits')
    .default('Q'),
  color: hexColorSchema.optional(),
  avgDurationMinutes: z.coerce.number().int().min(1, 'Minimum 1 minute').max(240, 'Maximum 240 minutes').default(10),
  priorityEnabled: z.boolean().optional(),
  maxDailyTokens: z.union([z.coerce.number().int().min(1).max(5000), z.null()]).optional(),
});
export type CreateServiceInput = z.infer<typeof createServiceSchema>;

export const updateServiceSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().max(500).optional(),
  prefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,3}$/).optional(),
  color: hexColorSchema.optional(),
  avgDurationMinutes: z.coerce.number().int().min(1).max(240).optional(),
  priorityEnabled: z.boolean().optional(),
  maxDailyTokens: z.union([z.coerce.number().int().min(1).max(5000), z.null()]).optional(),
  isActive: z.boolean().optional(),
});

// ---------------------------------------------------------------------------
// Counters
// ---------------------------------------------------------------------------

export const createCounterSchema = z.object({
  branchId: uuidSchema,
  name: z.string().trim().min(1, 'Counter name is required').max(60),
  description: z.string().trim().max(200).optional(),
  serviceIds: z.array(uuidSchema).max(50).optional(),
  staffIds: z.array(uuidSchema).max(50).optional(),
});
export type CreateCounterInput = z.infer<typeof createCounterSchema>;

export const updateCounterSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  description: z.string().trim().max(200).optional(),
  isActive: z.boolean().optional(),
  serviceIds: z.array(uuidSchema).max(50).optional(),
  staffIds: z.array(uuidSchema).max(50).optional(),
});

// ---------------------------------------------------------------------------
// Staff
// ---------------------------------------------------------------------------

export const inviteStaffSchema = z.object({
  name: z.string().trim().min(2, 'Name is required').max(80),
  email: emailSchema,
  phone: optionalPhoneSchema,
  role: invitableRoleSchema,
  title: z.string().trim().max(60).optional(),
  branchIds: z.array(uuidSchema).min(1, 'Assign at least one branch'),
  counterIds: z.array(uuidSchema).optional(),
});
export type InviteStaffInput = z.infer<typeof inviteStaffSchema>;

export const updateStaffSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  phone: optionalPhoneSchema,
  role: invitableRoleSchema.optional(),
  title: z.string().trim().max(60).optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  branchIds: z.array(uuidSchema).min(1).optional(),
  counterIds: z.array(uuidSchema).optional(),
});

export const resendInviteSchema = z.object({});

// ---------------------------------------------------------------------------
// Displays
// ---------------------------------------------------------------------------

export const createDisplaySchema = z.object({
  branchId: uuidSchema,
  queueId: uuidSchema,
  name: z.string().trim().min(2).max(80),
  layout: z.enum(['CLASSIC', 'GRID', 'COMPACT']).default('CLASSIC'),
  theme: z.enum(['dark', 'light']).default('dark'),
  showNextCount: z.coerce.number().int().min(1).max(15).default(5),
  audioEnabled: z.boolean().default(true),
});

export const updateDisplaySchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  queueId: uuidSchema.optional(),
  layout: z.enum(['CLASSIC', 'GRID', 'COMPACT']).optional(),
  theme: z.enum(['dark', 'light']).optional(),
  showNextCount: z.coerce.number().int().min(1).max(15).optional(),
  audioEnabled: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

// ---------------------------------------------------------------------------
// Notifications & templates
// ---------------------------------------------------------------------------

export const updateNotificationPrefsSchema = z.object({
  prefs: notificationPrefsSchema,
});

export const updateNotificationTemplateSchema = z.object({
  subject: z.string().trim().max(160).optional(),
  body: z.string().trim().min(5, 'Template body is too short').max(2000),
  providerTemplateName: z.string().trim().max(120).optional(),
  isActive: z.boolean().optional(),
});

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------

export const customerListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(80).optional(),
  branchId: uuidSchema.optional(),
});

// ---------------------------------------------------------------------------
// Appointments
// ---------------------------------------------------------------------------

export const createAppointmentSchema = z.object({
  branchId: uuidSchema,
  serviceId: uuidSchema,
  customerName: z.string().trim().min(2).max(80),
  customerPhone: z.string().trim().min(8).max(24),
  scheduledAt: z.string().datetime({ offset: true }),
  notes: z.string().trim().max(400).optional(),
});

export const updateAppointmentSchema = z.object({
  status: z.enum(['BOOKED', 'CANCELLED', 'NO_SHOW', 'COMPLETED']).optional(),
  scheduledAt: z.string().datetime({ offset: true }).optional(),
  notes: z.string().trim().max(400).optional(),
});

export const checkInAppointmentSchema = z.object({
  priority: z.boolean().optional(),
});

export const appointmentListQuerySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  branchId: uuidSchema.optional(),
  status: z.enum(['BOOKED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED', 'NO_SHOW']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type CreateAppointmentInput = z.infer<typeof createAppointmentSchema>;
export type UpdateAppointmentInput = z.infer<typeof updateAppointmentSchema>;
export type CheckInAppointmentInput = z.infer<typeof checkInAppointmentSchema>;
export type AppointmentListQueryInput = z.infer<typeof appointmentListQuerySchema>;
export type CreateDisplayInput = z.infer<typeof createDisplaySchema>;
export type UpdateDisplayInput = z.infer<typeof updateDisplaySchema>;
export type ResendInviteInput = z.infer<typeof resendInviteSchema>;
export type CustomerListQueryInput = z.infer<typeof customerListQuerySchema>;
export type UpdateStaffInput = z.infer<typeof updateStaffSchema>;
export type UpdateServiceInput = z.infer<typeof updateServiceSchema>;
export type UpdateCounterInput = z.infer<typeof updateCounterSchema>;
export type UpdateOnboardingInput = z.infer<typeof updateOnboardingSchema>;
export type UpdateNotificationPrefsInput = z.infer<typeof updateNotificationPrefsSchema>;
export type UpdateNotificationTemplateInput = z.infer<typeof updateNotificationTemplateSchema>;
