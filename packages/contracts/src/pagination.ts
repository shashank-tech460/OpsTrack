import { z } from 'zod';

export const paginationLimits = {
  defaultPage: 1,
  defaultLimit: 20,
  maxPage: 1000,
  maxLimit: 50,
} as const;

export const pageMetaSchema = z.object({
  page: z.number().int().min(1).max(paginationLimits.maxPage),
  limit: z.number().int().min(1).max(paginationLimits.maxLimit),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().nonnegative(),
});

export type PageMeta = z.infer<typeof pageMetaSchema>;
export type ApiPage<T> = { data: T[]; meta: PageMeta };

export function apiPageSchema<T>(item: z.ZodType<T>) {
  return z.object({ data: z.array(item), meta: pageMetaSchema });
}
