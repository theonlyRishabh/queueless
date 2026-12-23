import { z } from 'zod';
import { emailSchema, optionalPhoneSchema, passwordSchema, phoneSchema } from './common';

export const registerSchema = z
  .object({
    accountType: z.enum(['business', 'customer']).default('business'),
    name: z.string().trim().min(2, 'Enter your full name').max(80),
    email: emailSchema,
    phone: optionalPhoneSchema,
    password: passwordSchema,
    businessName: z.string().trim().min(2).max(120).optional(),
    businessCategory: z.string().trim().max(80).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.accountType === 'business' && (!val.businessName || val.businessName.length < 2)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['businessName'], message: 'Business name is required' });
    }
    if (val.accountType === 'business' && !val.phone) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['phone'], message: 'Phone number is required for business accounts' });
    }
  });
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password').max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema });
export const resetPasswordSchema = z.object({
  token: z.string().min(16).max(256),
  password: passwordSchema,
});
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: passwordSchema,
});
export const verifyEmailSchema = z.object({ token: z.string().min(16).max(256) });
export const resendVerificationSchema = z.object({ email: emailSchema });

export const acceptInviteSchema = z.object({
  token: z.string().min(16).max(256),
  name: z.string().trim().min(2).max(80).optional(),
  password: passwordSchema,
});
export const inviteInfoSchema = z.object({ token: z.string().min(16).max(256) });

export const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  phone: z.union([phoneSchema, z.literal(''), z.null()]).optional(),
});

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type AcceptInviteInput = z.infer<typeof acceptInviteSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
