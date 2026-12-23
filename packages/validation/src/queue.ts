import { z } from 'zod';
import { dateStringSchema, emailSchema, optionalPhoneSchema, phoneSchema, uuidSchema } from './common';

// ---------------------------------------------------------------------------
// Public customer flow
// ---------------------------------------------------------------------------

export const publicJoinSchema = z
  .object({
    customerName: z.string().trim().min(2, 'Enter your name').max(80),
    customerPhone: z.union([phoneSchema, z.literal(''), z.null()]).optional(),
    customerEmail: z.union([emailSchema, z.literal(''), z.null()]).optional(),
    consent: z.boolean().optional().default(false),
    whatsappConsent: z.boolean().optional().default(false),
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
  })
  .superRefine((val, ctx) => {
    if (!val.consent) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['consent'], message: 'Please accept the privacy notice to join the queue' });
    }
  });
export type PublicJoinInput = z.infer<typeof publicJoinSchema>;

export const ticketLookupSchema = z.object({
  tickets: z
    .array(z.object({ publicId: z.string().min(8).max(64), key: z.string().min(8).max(128) }))
    .max(40),
});

export const publicTicketAuthSchema = z.object({
  key: z.string().min(8).max(128).optional(),
});
export type PublicTicketAuthInput = z.infer<typeof publicTicketAuthSchema>;

export const publicCancelSchema = z.object({
  key: z.string().min(8).max(128),
  reason: z.string().trim().max(200).optional(),
});
export type PublicCancelInput = z.infer<typeof publicCancelSchema>;

// ---------------------------------------------------------------------------
// Staff queue operations
// ---------------------------------------------------------------------------

export const walkInTokenSchema = z.object({
  customerName: z.string().trim().min(2, 'Customer name is required').max(80),
  customerPhone: z.union([phoneSchema, z.literal(''), z.null()]).optional(),
  customerEmail: z.union([emailSchema, z.literal(''), z.null()]).optional(),
  priority: z.boolean().optional().default(false),
  priorityReason: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(300).optional(),
  sendNotification: z.boolean().optional().default(false),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
  appointmentId: uuidSchema.optional(),
});
export type WalkInTokenInput = z.infer<typeof walkInTokenSchema>;

export const callTokenSchema = z.object({
  counterId: uuidSchema.optional(),
});
export type CallTokenInput = z.infer<typeof callTokenSchema>;

export const callNextSchema = z.object({
  counterId: uuidSchema.optional(),
});
export type CallNextInput = z.infer<typeof callNextSchema>;

export const recallTokenSchema = z.object({
  counterId: uuidSchema.optional(),
});
export type RecallTokenInput = z.infer<typeof recallTokenSchema>;

export const startServiceSchema = z.object({
  counterId: uuidSchema.optional(),
});
export type StartServiceInput = z.infer<typeof startServiceSchema>;

export const skipTokenSchema = z.object({
  reason: z.string().trim().max(200).optional(),
});

export const noShowTokenSchema = z.object({
  reason: z.string().trim().max(200).optional(),
});

export const cancelTokenSchema = z.object({
  reason: z.string().trim().max(200).optional(),
});
export type CancelTokenInput = z.infer<typeof cancelTokenSchema>;

export const reinsertTokenSchema = z.object({
  priority: z.boolean().optional(),
  priorityReason: z.string().trim().max(80).optional(),
});

export const transferTokenSchema = z.object({
  targetQueueId: uuidSchema,
  reason: z.string().trim().max(200).optional(),
});

export const queueActionSchema = z.object({
  reason: z.string().trim().max(200).optional(),
});

export const queueUpdateSchema = z.object({
  priorityPolicy: z.enum(['FCFS', 'PRIORITY']).optional(),
  name: z.string().trim().min(2).max(100).optional(),
});

export const queueListQuerySchema = z.object({
  branchId: uuidSchema.optional(),
  status: z.enum(['OPEN', 'PAUSED', 'CLOSED']).optional(),
});

export const queueTokenListQuerySchema = z.object({
  date: dateStringSchema.optional(),
  status: z
    .enum(['WAITING', 'CALLED', 'SERVING', 'COMPLETED', 'SKIPPED', 'CANCELLED', 'NO_SHOW', 'EXPIRED'])
    .optional(),
  search: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});

export const tokenListQuerySchema = z.object({
  date: dateStringSchema.optional(),
  branchId: uuidSchema.optional(),
  queueId: uuidSchema.optional(),
  status: z
    .enum(['WAITING', 'CALLED', 'SERVING', 'COMPLETED', 'SKIPPED', 'CANCELLED', 'NO_SHOW', 'EXPIRED'])
    .optional(),
  search: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});

export const analyticsQuerySchema = z.object({
  from: dateStringSchema.optional(),
  to: dateStringSchema.optional(),
  branchId: uuidSchema.optional(),
  serviceId: uuidSchema.optional(),
  counterId: uuidSchema.optional(),
});
export type AnalyticsQueryInput = z.infer<typeof analyticsQuerySchema>;

export const analyticsExportQuerySchema = analyticsQuerySchema.extend({
  report: z.enum(['daily', 'tokens', 'services', 'branches', 'staff', 'counters']).default('tokens'),
});
