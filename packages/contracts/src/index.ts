import { z } from 'zod';
export type { ZodType } from 'zod';
export * from './services.js';
export * from './incidents.js';
export * from './pagination.js';
export * from './dashboard.js';

export const API_BASE_PATH = '/api/v1';

export const environmentSchema = z.enum(['development', 'test', 'production']);
export const userRoleSchema = z.enum(['member', 'admin']);

export type Environment = z.infer<typeof environmentSchema>;
export type UserRole = z.infer<typeof userRoleSchema>;

export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());
export const loginBodySchema = z.strictObject({
  email: emailSchema,
  password: z
    .string()
    .min(1)
    .max(128)
    .refine((value) => new TextEncoder().encode(value).length <= 128),
});

export const authUserSchema = z.object({
  id: z.string().regex(/^[a-f0-9]{24}$/),
  displayName: z.string().min(1).max(80),
  email: emailSchema,
  role: userRoleSchema,
});

export const authContextSchema = z.object({
  user: authUserSchema,
  csrfToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  expiresAt: z.iso.datetime(),
});

export type AuthUser = z.infer<typeof authUserSchema>;
export type AuthContext = z.infer<typeof authContextSchema>;

export type ApiSuccess<T> = { data: T };

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
    fields: z.record(z.string(), z.array(z.string())).optional(),
  }),
});

export type ApiErrorResponse = z.infer<typeof apiErrorSchema>;

export function apiSuccessSchema<T>(data: z.ZodType<T>) {
  return z.object({ data });
}

export const healthSchema = z.object({ status: z.literal('ok') });
export type Health = z.infer<typeof healthSchema>;
