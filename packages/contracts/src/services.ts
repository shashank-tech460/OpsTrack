import { z } from 'zod';
import { unicodeTextSchema } from './text.js';

export function normalizeKey(value: string): string {
  return value.normalize('NFKC').trim().toLowerCase();
}

export const objectIdSchema = z.string().regex(/^[a-f0-9]{24}$/);

const serviceNameSchema = unicodeTextSchema.trim().min(1).max(80);

export const serviceNameBodySchema = z.strictObject({
  name: serviceNameSchema.refine((value) => normalizeKey(value).length > 0),
});

export const serviceSchema = z.object({
  id: objectIdSchema,
  name: serviceNameSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const serviceListSchema = z.array(serviceSchema);
export type Service = z.infer<typeof serviceSchema>;
