import type { z } from 'zod';

export function validatePageLimit(
  limit: number,
  recordCount: number,
  collection: string,
  ctx: z.RefinementCtx,
): void {
  if (recordCount > limit) {
    ctx.addIssue({
      code: 'custom',
      path: ['response', collection],
      message: 'Response record count must not exceed the requested limit',
    });
  }
}
