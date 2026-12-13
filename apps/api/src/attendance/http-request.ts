import { KioskScanRequestSchema, type KioskScanRequest } from '@xie-library/shared';

import { AppError } from '../lib/errors.js';

export function parseAttendanceHttpRequest(body: unknown): KioskScanRequest {
  const parsed = KioskScanRequestSchema.safeParse(body);

  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid request data');
  }

  return parsed.data;
}
