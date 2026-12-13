import { z } from 'zod';

export const APP_NAME = 'XIE Library Attendance System';

export const APP_VERSION = '0.1.0';

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.string().min(1),
  timestamp: z.iso.datetime(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export { STAFF_ROLES, StaffRoleSchema, TOTP_REQUIRED_ROLES, requiresTotp } from './auth/roles.js';

export type { StaffRole } from './auth/roles.js';

export * from './auth/contracts.js';

export * from './common/identifiers.js';
export * from './common/dates.js';
export * from './common/domain.js';

export * from './common/errors.js';
export * from './common/pagination.js';
export * from './common/filters.js';

export * from './people/contracts.js';
export * from './attendance/contracts.js';

export * from './analytics/common.js';
export * from './analytics/contracts.js';

export * from './settings/contracts.js';

export * from './kiosk/contracts.js';

export * from './kiosk/device-contracts.js';

export { compareUtcTimestamps } from './common/timestamp-comparison.js';
