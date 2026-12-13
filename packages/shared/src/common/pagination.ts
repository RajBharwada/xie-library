import { z } from 'zod';

export const DEFAULT_PAGE_SIZE = 50;

export const MAX_PAGE_SIZE = 100;

export const CursorSchema = z
  .string()
  .min(1)
  .max(2048)
  .regex(/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/);

export const PageSizeSchema = z.number().int().min(1).max(MAX_PAGE_SIZE);

export const PageSizeQuerySchema = z
  .union([
    z.number(),
    z
      .string()
      .regex(/^[1-9][0-9]{0,2}$/)
      .transform(Number),
  ])
  .pipe(PageSizeSchema)
  .default(DEFAULT_PAGE_SIZE);

export const PaginationQuerySchema = z.strictObject({
  limit: PageSizeQuerySchema,
  cursor: CursorSchema.optional(),
});

export const PaginationResponseSchema = z.strictObject({
  nextCursor: CursorSchema.nullable(),
});

export type Cursor = z.infer<typeof CursorSchema>;

export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

export type PaginationResponse = z.infer<typeof PaginationResponseSchema>;
